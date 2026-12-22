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
        await redis_client.delete(rl_key_a)
        get_settings.cache_clear()


def test_build_model_with_api_key_does_not_mutate_env(monkeypatch: pytest.MonkeyPatch) -> None:
    import os

    from app.agents.factory import build_model_with_api_key

    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)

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
