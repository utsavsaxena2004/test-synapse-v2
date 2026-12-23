from __future__ import annotations

import uuid
from collections.abc import AsyncGenerator
from typing import Any

import httpx
import pytest
import redis.asyncio as redis
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api.routes.jobs import get_arq_pool, get_event_bus, get_redis_client
from app.config import Settings
from app.db.models import JobStatus, ResearchJob, Source, SourceType
from app.db.session import get_db
from app.main import create_app
from app.services.event_bus import JobEventBus, stream_key_for_job


class _FakeArqPool:
    def __init__(self) -> None:
        self.enqueued: list[dict[str, Any]] = []

    async def enqueue_job(self, function: str, *args: Any, **kwargs: Any) -> dict[str, Any]:
        entry = {"function": function, "args": args, "kwargs": kwargs}
        self.enqueued.append(entry)
        return entry


@pytest.fixture
async def v21_env() -> AsyncGenerator[dict[str, Any], None]:
    settings = Settings(app_env="test")
    engine = create_async_engine(settings.database_url, poolclass=NullPool, echo=False)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    redis_client = redis.from_url(settings.redis_url, decode_responses=True)
    event_bus = JobEventBus(redis_client=redis_client, session_factory=session_factory)
    arq_pool = _FakeArqPool()

    app = create_app()

    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_event_bus] = lambda: event_bus
    app.dependency_overrides[get_arq_pool] = lambda: arq_pool
    app.dependency_overrides[get_redis_client] = lambda: redis_client

    tracked_jobs: list[uuid.UUID] = []

    def track(job_id: uuid.UUID | str) -> uuid.UUID:
        parsed = uuid.UUID(str(job_id))
        tracked_jobs.append(parsed)
        return parsed

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        try:
            yield {
                "app": app,
                "client": client,
                "session_factory": session_factory,
                "redis": redis_client,
                "arq_pool": arq_pool,
                "track": track,
            }
        finally:
            for jid in tracked_jobs:
                await redis_client.delete(stream_key_for_job(jid))
                async with session_factory() as session:
                    job = await session.get(ResearchJob, jid)
                    if job is not None:
                        await session.delete(job)
                        await session.commit()
            stale_rl = [
                k async for k in redis_client.scan_iter(match="synapse:ratelimit:*ip:127.0.0.1*")
            ]
            if stale_rl:
                await redis_client.delete(*stale_rl)
            await redis_client.aclose()
            await engine.dispose()


async def test_public_report_visibility_toggle_and_privacy_guards(
    v21_env: dict[str, Any],
) -> None:
    client: httpx.AsyncClient = v21_env["client"]
    session_factory: async_sessionmaker[AsyncSession] = v21_env["session_factory"]

    completed_id = v21_env["track"](uuid.uuid4())
    running_id = v21_env["track"](uuid.uuid4())

    async with session_factory() as session:
        session.add_all(
            [
                ResearchJob(
                    id=completed_id,
                    topic="Public Share Test Dossier",
                    status=JobStatus.COMPLETED,
                    is_public=False,
                    evidence_score=8.9,
                    config_json={"max_loops": 1},
                    final_report_json={
                        "topic": "Public Share Test Dossier",
                        "executive_summary": "Verified executive summary for sharing.",
                        "findings": [],
                        "hypotheses": [],
                        "open_research_questions": [],
                        "contradictions_or_gaps": [],
                        "citation_verification": {
                            "total_citations_checked": 0,
                            "valid_citations": 0,
                            "invalid_chunk_ids": [],
                            "mismatched_external_ids": [],
                            "uncited_findings_count": 0,
                            "invalid_hypothesis_external_ids": [],
                            "integrity_ratio": 1.0,
                            "passed": True,
                        },
                        "critic_verdict": {
                            "evidence_score": 8.9,
                            "citation_accuracy_score": 9.5,
                            "passed": True,
                            "issues": [],
                            "follow_up_queries": [],
                            "rationale": "Strong synthesis.",
                        },
                        "loop_count": 1,
                        "evidence_score": 8.9,
                    },
                ),
                ResearchJob(
                    id=running_id,
                    topic="Incomplete Public Attempt",
                    status=JobStatus.RUNNING,
                    is_public=True,
                    config_json={},
                ),
                Source(
                    job_id=completed_id,
                    external_id="arxiv:2601.55555",
                    source_type=SourceType.ARXIV,
                    title="Shareable Research Paper",
                    authors=["Ada Lovelace"],
                    published_year=2026,
                    url="https://arxiv.org/abs/2601.55555",
                    approved_by_user=True,
                ),
            ]
        )
        await session.commit()

    # Private job must return 404 (no existence leak)
    assert (await client.get(f"/api/v1/public/reports/{completed_id}")).status_code == 404
    # Public but incomplete job must return 404
    assert (await client.get(f"/api/v1/public/reports/{running_id}")).status_code == 404
    # Missing job must return 404
    assert (await client.get(f"/api/v1/public/reports/{uuid.uuid4()}")).status_code == 404

    # Toggle visibility ON
    patch_on = await client.patch(
        f"/api/v1/jobs/{completed_id}/visibility",
        json={"is_public": True},
    )
    assert patch_on.status_code == 200
    assert patch_on.json() == {
        "job_id": str(completed_id),
        "is_public": True,
        "public_url": f"/report/{completed_id}",
    }

    # Public endpoint now returns full dossier and sources
    pub_resp = await client.get(f"/api/v1/public/reports/{completed_id}")
    assert pub_resp.status_code == 200
    pub_data = pub_resp.json()
    assert pub_data["id"] == str(completed_id)
    assert pub_data["is_public"] is True
    assert pub_data["final_report"]["executive_summary"].startswith("Verified")
    assert len(pub_data["sources"]) == 1

    # Toggle visibility OFF -> returns 404 again
    patch_off = await client.patch(
        f"/api/v1/jobs/{completed_id}/visibility",
        json={"is_public": False},
    )
    assert patch_off.status_code == 200
    assert patch_off.json()["public_url"] is None
    assert (await client.get(f"/api/v1/public/reports/{completed_id}")).status_code == 404


def test_comparison_matrix_schema_and_backwards_compatibility() -> None:
    from app.agents.schemas import FinalResearchReport, PaperComparisonRow

    legacy_payload: dict[str, Any] = {
        "topic": "Legacy Dossier Without Matrix",
        "executive_summary": "Older persisted report format before v2.1.",
        "findings": [],
        "hypotheses": [],
        "citation_verification": {
            "total_citations_checked": 0,
            "valid_citations": 0,
            "invalid_chunk_ids": [],
            "mismatched_external_ids": [],
            "uncited_findings_count": 0,
            "invalid_hypothesis_external_ids": [],
            "integrity_ratio": 1.0,
            "passed": True,
        },
        "critic_verdict": {
            "evidence_score": 8.0,
            "citation_accuracy_score": 9.0,
            "passed": True,
            "rationale": "Legacy report validated cleanly.",
        },
        "loop_count": 0,
        "evidence_score": 8.0,
    }
    legacy = FinalResearchReport.model_validate(legacy_payload)
    assert legacy.comparison_matrix == []

    row = PaperComparisonRow(
        external_id="arxiv:2502.11402",
        paper_title="Rank-Fusion Mechanics",
        methodology="HNSW + GIN with RRF k=60",
        datasets_or_benchmarks="SciFact, BioASQ",
        key_results="+9.4% Recall@10 over dense-only",
        limitations="Corpora below 2M chunks",
    )
    modern = FinalResearchReport.model_validate({**legacy_payload, "comparison_matrix": [row]})
    assert len(modern.comparison_matrix) == 1
    assert modern.comparison_matrix[0].external_id == "arxiv:2502.11402"


async def test_dossier_chat_filters_hallucinated_citations_and_persists_history(
    v21_env: dict[str, Any],
) -> None:
    from app.agents.schemas import CitationRef, DossierChatAnswer
    from app.api.routes.chat import get_chat_agent, get_chat_retriever
    from app.rag.schemas import HybridSearchQuery, HybridSearchResponse, RetrievedChunk

    app = v21_env["app"]
    client: httpx.AsyncClient = v21_env["client"]
    session_factory: async_sessionmaker[AsyncSession] = v21_env["session_factory"]

    completed_id = v21_env["track"](uuid.uuid4())
    queued_id = v21_env["track"](uuid.uuid4())
    valid_chunk_id = uuid.uuid4()
    fake_chunk_id = str(uuid.uuid4())

    async with session_factory() as session:
        session.add_all(
            [
                ResearchJob(
                    id=completed_id,
                    topic="Hybrid RAG Chat Verification",
                    status=JobStatus.COMPLETED,
                    config_json={},
                ),
                ResearchJob(
                    id=queued_id,
                    topic="Not Ready Job",
                    status=JobStatus.QUEUED,
                    config_json={},
                ),
            ]
        )
        await session.commit()

    chunk = RetrievedChunk(
        chunk_id=valid_chunk_id,
        source_id=uuid.uuid4(),
        external_id="arxiv:2601.77777",
        source_title="Hybrid RAG Chat Paper",
        source_url="https://arxiv.org/abs/2601.77777",
        published_year=2026,
        section_title="4. Results",
        page_number=5,
        content="RRF raised Recall@10 from 0.74 to 0.81 across SciFact.",
        rrf_score=0.031,
        vector_rank=1,
        lexical_rank=1,
    )

    class _FakeRetriever:
        async def search(
            self,
            _session: AsyncSession,
            params: HybridSearchQuery,
        ) -> HybridSearchResponse:
            assert params.approved_only is True
            assert params.top_k == 6
            return HybridSearchResponse(
                job_id=params.job_id,
                query=params.query,
                total_returned=1,
                latency_ms=4.2,
                chunks=[chunk],
            )

    class _FakeChatAgent:
        async def answer_followup(
            self,
            *,
            topic: str,
            question: str,
            chunks: list[RetrievedChunk],
            history: list[dict[str, str]] | None = None,
        ) -> tuple[DossierChatAnswer, int]:
            return (
                DossierChatAnswer(
                    answer="RRF boosted Recall@10 from 0.74 to 0.81 on SciFact.",
                    citations=[
                        CitationRef(
                            chunk_id=str(valid_chunk_id),
                            external_id="arxiv:2601.77777",
                            source_title="Hybrid RAG Chat Paper",
                            section_title="4. Results",
                            page_number=5,
                            supporting_quote="RRF raised Recall@10 from 0.74 to 0.81.",
                        ),
                        CitationRef(
                            chunk_id=fake_chunk_id,
                            external_id="arxiv:9999.99999",
                            source_title="Hallucinated Paper",
                            section_title="Fake",
                            page_number=1,
                            supporting_quote="Fabricated quote.",
                        ),
                        CitationRef(
                            chunk_id=str(valid_chunk_id),
                            external_id="arxiv:wrong-id",
                            source_title="Mismatched ID",
                            section_title="Wrong",
                            page_number=2,
                            supporting_quote="Wrong external ID.",
                        ),
                    ],
                    grounded=True,
                ),
                180,
            )

    app.dependency_overrides[get_chat_retriever] = _FakeRetriever
    app.dependency_overrides[get_chat_agent] = _FakeChatAgent

    # Incomplete job returns 409; missing returns 404
    assert (
        await client.post(
            f"/api/v1/jobs/{queued_id}/chat",
            json={"question": "What happened?"},
        )
    ).status_code == 409
    assert (
        await client.post(
            f"/api/v1/jobs/{uuid.uuid4()}/chat",
            json={"question": "What happened?"},
        )
    ).status_code == 404

    resp = await client.post(
        f"/api/v1/jobs/{completed_id}/chat",
        json={"question": "How much did RRF improve Recall@10?"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["grounded"] is True
    assert body["user_message"]["role"] == "user"
    assistant = body["assistant_message"]
    assert assistant["role"] == "assistant"
    # Only the 1 valid chunk+external_id pair survives deterministic verification
    assert len(assistant["citations"]) == 1
    assert assistant["citations"][0]["chunk_id"] == str(valid_chunk_id)
    assert assistant["citations"][0]["external_id"] == "arxiv:2601.77777"

    hist_resp = await client.get(f"/api/v1/jobs/{completed_id}/chat")
    assert hist_resp.status_code == 200
    messages = hist_resp.json()["messages"]
    assert [m["role"] for m in messages] == ["user", "assistant"]


async def test_session_scoping_rate_limiting_and_ephemeral_byok(
    v21_env: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from datetime import UTC, datetime

    from app.services.rate_limit import (
        byok_redis_key,
        consume_ephemeral_byok_key,
        rate_limit_redis_key,
    )

    client: httpx.AsyncClient = v21_env["client"]
    redis_client: redis.Redis = v21_env["redis"]
    session_factory: async_sessionmaker[AsyncSession] = v21_env["session_factory"]

    monkeypatch.setenv("FREE_DAILY_JOB_LIMIT", "2")
    from app.config import get_settings

    get_settings.cache_clear()

    session_a = f"sess-a-{uuid.uuid4().hex[:12]}"
    session_b = f"sess-b-{uuid.uuid4().hex[:12]}"
    day_str = datetime.now(UTC).strftime("%Y-%m-%d")
    rl_key_a = rate_limit_redis_key(f"session:{session_a}", day_str)

    try:
        # Initial quota for session A
        q0 = await client.get("/api/v1/quota", headers={"X-Synapse-Session-Id": session_a})
        assert q0.status_code == 200
        assert q0.json()["limit"] == 2
        assert q0.json()["remaining"] == 2

        # Run 1 & 2 succeed and consume quota
        r1 = await client.post(
            "/api/v1/jobs",
            headers={"X-Synapse-Session-Id": session_a},
            json={"topic": "First quota run"},
        )
        assert r1.status_code == 202
        j1 = v21_env["track"](r1.json()["id"])

        r2 = await client.post(
            "/api/v1/jobs",
            headers={"X-Synapse-Session-Id": session_a},
            json={"topic": "Second quota run"},
        )
        assert r2.status_code == 202
        v21_env["track"](r2.json()["id"])

        # Run 3 blocked with 429 + Retry-After
        r3 = await client.post(
            "/api/v1/jobs",
            headers={"X-Synapse-Session-Id": session_a},
            json={"topic": "Third run should hit rate limit"},
        )
        assert r3.status_code == 429
        assert int(r3.headers["retry-after"]) > 0

        # Invalid BYOK provider rejected cleanly with 422
        bad_byok = await client.post(
            "/api/v1/jobs",
            headers={
                "X-Synapse-Session-Id": session_a,
                "X-Synapse-LLM-Provider": "invalid-vendor",
                "X-Synapse-LLM-Key": "sk-test-1234567890",
            },
            json={"topic": "Invalid BYOK vendor test"},
        )
        assert bad_byok.status_code == 422

        # Valid BYOK bypasses daily quota, stores key ONLY in Redis, never in Postgres
        secret_key = "sk-ephemeral-byok-secret-value"
        r_byok = await client.post(
            "/api/v1/jobs",
            headers={
                "X-Synapse-Session-Id": session_a,
                "X-Synapse-LLM-Provider": "openai",
                "X-Synapse-LLM-Key": secret_key,
            },
            json={"topic": "BYOK bypass run"},
        )
        assert r_byok.status_code == 202
        j_byok = v21_env["track"](r_byok.json()["id"])

        async with session_factory() as session:
            db_job = await session.get(ResearchJob, j_byok)
            assert db_job is not None
            assert secret_key not in str(db_job.config_json)
            assert db_job.owner_id == session_a

        # Key exists ephemerally in Redis and is deleted immediately on consume
        raw_exists = await redis_client.exists(byok_redis_key(j_byok))
        assert raw_exists == 1
        consumed = await consume_ephemeral_byok_key(redis_client, j_byok)
        assert consumed == ("openai", secret_key)
        assert await redis_client.exists(byok_redis_key(j_byok)) == 0

        # Session B cannot see or fetch Session A's jobs
        list_a = (
            await client.get("/api/v1/jobs", headers={"X-Synapse-Session-Id": session_a})
        ).json()
        list_b = (
            await client.get("/api/v1/jobs", headers={"X-Synapse-Session-Id": session_b})
        ).json()
        assert len(list_a["items"]) == 3
        assert len(list_b["items"]) == 0
        assert (
            await client.get(
                f"/api/v1/jobs/{j1}",
                headers={"X-Synapse-Session-Id": session_b},
            )
        ).status_code == 404
    finally:
        await redis_client.delete(
            rl_key_a,
            rate_limit_redis_key("ip:127.0.0.1", day_str, bucket="jobs"),
            rate_limit_redis_key("ip:127.0.0.1", day_str, bucket="byok_jobs"),
        )
        get_settings.cache_clear()


def test_build_model_with_api_key_does_not_mutate_env(monkeypatch: pytest.MonkeyPatch) -> None:
    import os

    from app.agents.factory import build_model_with_api_key

    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)

    google_model = build_model_with_api_key(
        "gemini-4-hydrogen",
        provider="google",
        api_key="AIzaSyIsolatedTestKey1234567890",
        tier="fast",
    )
    assert "gemini" in str(google_model.model_name).lower()
    assert "GOOGLE_API_KEY" not in os.environ
    assert "GEMINI_API_KEY" not in os.environ

    openai_model = build_model_with_api_key(
        "gemini-4-hydrogen",
        provider="openai",
        api_key="sk-isolated-test-key",
        tier="fast",
    )
    assert "gpt-4.1-mini" in str(openai_model.model_name)
    assert "OPENAI_API_KEY" not in os.environ

    anthropic_model = build_model_with_api_key(
        "gemini-4-carbon",
        provider="anthropic",
        api_key="sk-ant-isolated-test-key",
        tier="reasoning",
    )
    assert "claude-sonnet-4-5" in str(anthropic_model.model_name)
    assert "ANTHROPIC_API_KEY" not in os.environ


def test_redact_secrets_strips_provider_and_custom_tokens() -> None:
    from app.logging_config import redact_secrets

    sample = (
        "auth failed key=AIzaSySecretGoogleKey123456789 "
        "openai=sk-proj1234567890abcdef "
        "hdr='Bearer my-super-secret-token-xyz' "
        "raw=custom-user-secret-99"
    )
    redacted = redact_secrets(sample, extra_secrets=("custom-user-secret-99",))
    assert "AIzaSySecretGoogleKey123456789" not in redacted
    assert "sk-proj1234567890abcdef" not in redacted
    assert "my-super-secret-token-xyz" not in redacted
    assert "custom-user-secret-99" not in redacted


async def test_fail_closed_owner_auth_and_non_test_listing(
    v21_env: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.config import get_settings

    client: httpx.AsyncClient = v21_env["client"]
    session_factory: async_sessionmaker[AsyncSession] = v21_env["session_factory"]

    owner = f"owner-{uuid.uuid4().hex[:12]}"
    other = f"other-{uuid.uuid4().hex[:12]}"
    owned_id = v21_env["track"](uuid.uuid4())
    unowned_id = v21_env["track"](uuid.uuid4())

    async with session_factory() as session:
        session.add_all(
            [
                ResearchJob(
                    id=owned_id,
                    topic="Private Owned Job",
                    status=JobStatus.COMPLETED,
                    owner_id=owner,
                    config_json={},
                ),
                ResearchJob(
                    id=unowned_id,
                    topic="Legacy Unowned Job",
                    status=JobStatus.RUNNING,
                    owner_id=None,
                    config_json={},
                ),
            ]
        )
        await session.commit()

    # Malformed session header rejected with 422
    assert (
        await client.get(f"/api/v1/jobs/{owned_id}", headers={"X-Synapse-Session-Id": "x"})
    ).status_code == 422

    # Missing header AND wrong session must both receive 404 across all 7 job-scoped endpoints
    endpoints = [
        ("GET", f"/api/v1/jobs/{owned_id}", None),
        ("GET", f"/api/v1/jobs/{owned_id}/events", None),
        ("GET", f"/api/v1/jobs/{owned_id}/stream", None),
        (
            "POST",
            f"/api/v1/jobs/{owned_id}/approve-sources",
            {"approved_external_ids": ["arxiv:1"]},
        ),
        ("PATCH", f"/api/v1/jobs/{owned_id}/visibility", {"is_public": True}),
        ("GET", f"/api/v1/jobs/{owned_id}/chat", None),
        ("POST", f"/api/v1/jobs/{owned_id}/chat", {"question": "Leak test?"}),
    ]
    for headers in ({}, {"X-Synapse-Session-Id": other}):
        for method, path, body in endpoints:
            resp = await client.request(method, path, headers=headers, json=body)
            assert resp.status_code == 404, (
                f"{method} {path} headers={headers} -> {resp.status_code}"
            )

    # Incomplete job visibility toggle rejected with 409
    assert (
        await client.patch(
            f"/api/v1/jobs/{unowned_id}/visibility",
            json={"is_public": True},
        )
    ).status_code == 409

    # Staging & production hide unowned jobs and return empty list when header is omitted
    for env_name in ("staging", "production"):
        monkeypatch.setenv("APP_ENV", env_name)
        monkeypatch.setenv("GEMINI_API_KEY", "test-key-for-env-validation")
        get_settings.cache_clear()
        try:
            list_resp = await client.get("/api/v1/jobs")
            assert list_resp.status_code == 200
            assert list_resp.json()["items"] == []
            assert (await client.get(f"/api/v1/jobs/{unowned_id}")).status_code == 404
        finally:
            get_settings.cache_clear()


async def test_quota_rotation_blocked_hitl_byok_enforced_and_enqueue_cleanup(
    v21_env: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from datetime import UTC, datetime

    from app.config import get_settings
    from app.services.rate_limit import byok_redis_key, rate_limit_redis_key

    client: httpx.AsyncClient = v21_env["client"]
    redis_client: redis.Redis = v21_env["redis"]
    session_factory: async_sessionmaker[AsyncSession] = v21_env["session_factory"]
    arq_pool = v21_env["arq_pool"]

    monkeypatch.setenv("FREE_DAILY_JOB_LIMIT", "2")
    get_settings.cache_clear()

    day_str = datetime.now(UTC).strftime("%Y-%m-%d")
    s1 = f"rot-1-{uuid.uuid4().hex[:10]}"
    s2 = f"rot-2-{uuid.uuid4().hex[:10]}"
    s3 = f"rot-3-{uuid.uuid4().hex[:10]}"

    try:
        # Rotating session IDs from the same client IP must still hit IP quota limit
        r1 = await client.post(
            "/api/v1/jobs",
            headers={"X-Synapse-Session-Id": s1},
            json={"topic": "Rotation test one"},
        )
        r2 = await client.post(
            "/api/v1/jobs",
            headers={"X-Synapse-Session-Id": s2},
            json={"topic": "Rotation test two"},
        )
        assert r1.status_code == 202
        assert r2.status_code == 202
        v21_env["track"](r1.json()["id"])
        v21_env["track"](r2.json()["id"])

        r3 = await client.post(
            "/api/v1/jobs",
            headers={"X-Synapse-Session-Id": s3},
            json={"topic": "Rotation bypass attempt"},
        )
        assert r3.status_code == 429
        assert int(r3.headers["retry-after"]) > 0

        # HITL job created with BYOK must reject free resume without BYOK key (402)
        hitl_id = v21_env["track"](uuid.uuid4())
        async with session_factory() as session:
            session.add(
                ResearchJob(
                    id=hitl_id,
                    topic="BYOK HITL Job",
                    status=JobStatus.AWAITING_REVIEW,
                    owner_id=s1,
                    config_json={"enable_hitl_review": True, "requires_byok": True},
                )
            )
            session.add(
                Source(
                    job_id=hitl_id,
                    external_id="arxiv:2601.10000",
                    source_type=SourceType.ARXIV,
                    title="Test Paper",
                    authors=["A. Author"],
                    published_year=2026,
                    url="https://arxiv.org/abs/2601.10000",
                    approved_by_user=True,
                )
            )
            await session.commit()

        free_resume = await client.post(
            f"/api/v1/jobs/{hitl_id}/approve-sources",
            headers={"X-Synapse-Session-Id": s1},
            json={"approved_external_ids": ["arxiv:2601.10000"]},
        )
        assert free_resume.status_code == 402

        # Enqueue failure deletes staged BYOK key and does not leak it
        orig_enqueue = arq_pool.enqueue_job

        async def _boom(*_args: Any, **_kwargs: Any) -> Any:
            raise RuntimeError("ARQ queue down")

        arq_pool.enqueue_job = _boom
        try:
            fail_resp = await client.post(
                "/api/v1/jobs",
                headers={
                    "X-Synapse-Session-Id": s1,
                    "X-Synapse-LLM-Provider": "openai",
                    "X-Synapse-LLM-Key": "sk-cleanup-check-secret-1234",
                },
                json={"topic": "Enqueue failure cleanup test"},
            )
            assert fail_resp.status_code == 503
            # Verify no lingering synapse:byok:* keys exist in Redis
            byok_keys = [k async for k in redis_client.scan_iter(match="synapse:byok:*")]
            for k in byok_keys:
                assert await redis_client.exists(byok_redis_key(k.split(":")[-1])) == 0
        finally:
            arq_pool.enqueue_job = orig_enqueue
    finally:
        await redis_client.delete(
            rate_limit_redis_key("ip:127.0.0.1", day_str, bucket="jobs"),
            rate_limit_redis_key("ip:127.0.0.1", day_str, bucket="byok_jobs"),
            rate_limit_redis_key(f"session:{s1}", day_str, bucket="jobs"),
            rate_limit_redis_key(f"session:{s2}", day_str, bucket="jobs"),
            rate_limit_redis_key(f"session:{s3}", day_str, bucket="jobs"),
        )
        get_settings.cache_clear()


async def test_chat_rate_limit_unverified_warning_and_cost_update(
    v21_env: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from datetime import UTC, datetime
    from decimal import Decimal

    from app.agents.schemas import CitationRef, DossierChatAnswer
    from app.api.routes.chat import get_chat_agent, get_chat_retriever
    from app.config import get_settings
    from app.rag.schemas import HybridSearchQuery, HybridSearchResponse
    from app.services.rate_limit import rate_limit_redis_key

    app = v21_env["app"]
    client: httpx.AsyncClient = v21_env["client"]
    redis_client: redis.Redis = v21_env["redis"]
    session_factory: async_sessionmaker[AsyncSession] = v21_env["session_factory"]

    monkeypatch.setenv("FREE_DAILY_CHAT_LIMIT", "1")
    get_settings.cache_clear()

    day_str = datetime.now(UTC).strftime("%Y-%m-%d")
    sess = f"chat-{uuid.uuid4().hex[:12]}"
    job_id = v21_env["track"](uuid.uuid4())

    async with session_factory() as session:
        session.add(
            ResearchJob(
                id=job_id,
                topic="Chat Limit Test",
                status=JobStatus.COMPLETED,
                owner_id=sess,
                total_tokens=0,
                estimated_cost_usd=Decimal("0"),
                config_json={},
            )
        )
        await session.commit()

    class _EmptyRetriever:
        async def search(
            self,
            _session: AsyncSession,
            params: HybridSearchQuery,
        ) -> HybridSearchResponse:
            return HybridSearchResponse(
                job_id=params.job_id,
                query=params.query,
                total_returned=0,
                latency_ms=1.0,
                chunks=[],
            )

    class _HallucinatingAgent:
        async def answer_followup(
            self,
            *,
            topic: str,
            question: str,
            chunks: list[Any],
            history: list[dict[str, str]] | None = None,
        ) -> tuple[DossierChatAnswer, int]:
            return (
                DossierChatAnswer(
                    answer="Claimed answer with bogus citation.",
                    citations=[
                        CitationRef(
                            chunk_id=str(uuid.uuid4()),
                            external_id="arxiv:fake",
                            source_title="Ghost",
                            supporting_quote="Fake quote.",
                        )
                    ],
                    grounded=True,
                ),
                2000,
            )

    app.dependency_overrides[get_chat_retriever] = _EmptyRetriever
    app.dependency_overrides[get_chat_agent] = _HallucinatingAgent

    try:
        r1 = await client.post(
            f"/api/v1/jobs/{job_id}/chat",
            headers={"X-Synapse-Session-Id": sess},
            json={"question": "First chat turn"},
        )
        assert r1.status_code == 200
        body = r1.json()
        assert body["grounded"] is False
        assert body["assistant_message"]["grounded"] is False
        assert body["assistant_message"]["content"].startswith("Warning:")

        async with session_factory() as session:
            db_job = await session.get(ResearchJob, job_id)
            assert db_job is not None
            assert db_job.total_tokens == 2000
            assert db_job.estimated_cost_usd > Decimal("0")

        # Second chat turn exceeds FREE_DAILY_CHAT_LIMIT=1
        r2 = await client.post(
            f"/api/v1/jobs/{job_id}/chat",
            headers={"X-Synapse-Session-Id": sess},
            json={"question": "Second chat turn"},
        )
        assert r2.status_code == 429
        assert int(r2.headers["retry-after"]) > 0
    finally:
        await redis_client.delete(
            rate_limit_redis_key("ip:127.0.0.1", day_str, bucket="chat"),
            rate_limit_redis_key(f"session:{sess}", day_str, bucket="chat"),
        )
        get_settings.cache_clear()


def test_extract_client_ip_right_to_left_blocks_xff_spoofing() -> None:
    from types import SimpleNamespace

    from app.services.rate_limit import extract_client_ip

    req = SimpleNamespace(
        headers={"x-forwarded-for": "1.2.3.4, 203.0.113.5"},
        client=SimpleNamespace(host="10.0.0.2"),
    )
    assert extract_client_ip(req, trust_proxy_headers=False) == "10.0.0.2"
    assert extract_client_ip(req, trust_proxy_headers=True, trusted_proxy_hops=1) == "203.0.113.5"
    assert extract_client_ip(req, trust_proxy_headers=True, trusted_proxy_hops=2) == "1.2.3.4"

    bad_req = SimpleNamespace(
        headers={"x-forwarded-for": "not-an-ip"},
        client=SimpleNamespace(host="10.0.0.3"),
    )
    assert extract_client_ip(bad_req, trust_proxy_headers=True, trusted_proxy_hops=1) == "10.0.0.3"


def test_production_rejects_wildcard_cors_origins() -> None:
    from pydantic import ValidationError

    with pytest.raises(ValidationError, match="CORS_ORIGINS"):
        Settings(app_env="production", gemini_api_key="test-key", cors_origins="*")


async def test_security_headers_sse_cursor_validation_and_prod_session_requirement(
    v21_env: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from datetime import UTC, datetime

    from app.api.routes.chat import get_chat_agent, get_chat_retriever
    from app.config import get_settings
    from app.services.mcp_client import _papers_from_payload
    from app.services.rate_limit import rate_limit_redis_key

    app = v21_env["app"]
    client: httpx.AsyncClient = v21_env["client"]
    redis_client: redis.Redis = v21_env["redis"]
    session_factory: async_sessionmaker[AsyncSession] = v21_env["session_factory"]

    root_resp = await client.get("/")
    assert root_resp.status_code == 200
    assert root_resp.headers["x-content-type-options"] == "nosniff"
    assert root_resp.headers["x-frame-options"] == "DENY"
    assert root_resp.headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert "camera=()" in root_resp.headers["permissions-policy"]

    sess = f"sse-{uuid.uuid4().hex[:12]}"
    job_id = v21_env["track"](uuid.uuid4())
    async with session_factory() as session:
        session.add(
            ResearchJob(
                id=job_id,
                topic="Cursor Validation Test",
                status=JobStatus.RUNNING,
                owner_id=sess,
                config_json={},
            )
        )
        await session.commit()

    bad_stream = await client.get(
        f"/api/v1/jobs/{job_id}/stream",
        params={"last_event_id": "garbage"},
        headers={"X-Synapse-Session-Id": sess},
    )
    assert bad_stream.status_code == 422

    bad_events = await client.get(
        f"/api/v1/jobs/{job_id}/events",
        params={"last_event_id": "garbage"},
        headers={"X-Synapse-Session-Id": sess},
    )
    assert bad_events.status_code == 422

    # Missing X-Synapse-Session-Id in production must return 422 BEFORE charging quota
    day_str = datetime.now(UTC).strftime("%Y-%m-%d")
    ip_rl_key = rate_limit_redis_key("ip:127.0.0.1", day_str, bucket="jobs")
    await redis_client.delete(ip_rl_key)
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key-for-env-validation")
    monkeypatch.setenv("CORS_ORIGINS", "https://synapse.example.com")
    get_settings.cache_clear()
    try:
        prod_resp = await client.post("/api/v1/jobs", json={"topic": "No session header test"})
        assert prod_resp.status_code == 422
        assert await redis_client.get(ip_rl_key) is None
    finally:
        get_settings.cache_clear()

    # Chat route must not instantiate retriever/agent when job is missing (404)
    called = False

    def _should_not_run() -> Any:
        nonlocal called
        called = True
        raise AssertionError("Dependency should not be instantiated for missing job")

    app.dependency_overrides[get_chat_retriever] = _should_not_run
    app.dependency_overrides[get_chat_agent] = _should_not_run
    missing_chat = await client.post(
        f"/api/v1/jobs/{uuid.uuid4()}/chat",
        headers={"X-Synapse-Session-Id": sess},
        json={"question": "Missing job check"},
    )
    assert missing_chat.status_code == 404
    assert called is False

    # _papers_from_payload skips papers lacking valid URLs instead of creating synapse.local links
    assert (
        _papers_from_payload(
            {
                "source": "arxiv",
                "papers": [{"source_id": "2601.00001", "title": "No URL Paper"}],
            }
        )
        == []
    )


