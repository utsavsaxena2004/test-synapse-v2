from __future__ import annotations

import uuid
from typing import Annotated, Any, Protocol

import structlog
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.factory import PydanticAIAgentBundle
from app.agents.schemas import CitationRef, DossierChatAnswer
from app.api.routes.jobs import _enforce_job_owner, _parse_session_id, get_redis_client
from app.api.schemas import (
    ChatHistoryResponse,
    ChatMessageRequest,
    ChatMessageResponse,
    ChatTurnResponse,
)
from app.config import get_settings
from app.db.models import JobChatMessage, JobStatus, ResearchJob
from app.db.session import get_db
from app.rag.embeddings import resolve_optional_embedder
from app.rag.retriever import HybridRetriever
from app.rag.schemas import HybridSearchQuery, HybridSearchResponse, RetrievedChunk
from app.services.rate_limit import (
    RateLimitUnavailableError,
    check_and_increment_daily_quota,
    enforce_dual_daily_quota,
    extract_client_ip,
    validate_byok_headers,
)
from app.worker import estimate_cost_usd

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/api/v1/jobs", tags=["chat"])


class ChatRetrieverLike(Protocol):
    async def search(
        self,
        session: AsyncSession,
        params: HybridSearchQuery,
    ) -> HybridSearchResponse: ...


class ChatAgentLike(Protocol):
    async def answer_followup(
        self,
        *,
        topic: str,
        question: str,
        chunks: list[RetrievedChunk],
        history: list[dict[str, str]] | None = None,
    ) -> tuple[DossierChatAnswer, int]: ...


def get_optional_byok_creds(
    x_llm_key: Annotated[str | None, Header(alias="X-Synapse-LLM-Key")] = None,
    x_llm_provider: Annotated[str | None, Header(alias="X-Synapse-LLM-Provider")] = None,
) -> tuple[str, str] | None:
    try:
        return validate_byok_headers(x_llm_key, x_llm_provider)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc


def get_chat_retriever(
    byok_creds: Annotated[tuple[str, str] | None, Depends(get_optional_byok_creds)],
) -> ChatRetrieverLike:
    embedder = resolve_optional_embedder(get_settings(), byok_override=byok_creds)
    return HybridRetriever(embedder=embedder, disable_embeddings=(embedder is None))


def get_chat_agent(
    byok_creds: Annotated[tuple[str, str] | None, Depends(get_optional_byok_creds)],
) -> ChatAgentLike:
    return PydanticAIAgentBundle(settings=get_settings(), byok_override=byok_creds)


def filter_verified_citations(
    citations: list[CitationRef],
    retrieved_chunks: list[RetrievedChunk],
) -> list[CitationRef]:
    """Deterministically keep only citations matching retrieved chunk_id and external_id."""
    chunk_map: dict[str, RetrievedChunk] = {
        str(chunk.chunk_id): chunk for chunk in retrieved_chunks
    }
    verified: list[CitationRef] = []
    seen_keys: set[tuple[str, str]] = set()

    for cit in citations:
        matched = chunk_map.get(cit.chunk_id)
        if matched is None:
            continue
        if matched.external_id != cit.external_id:
            continue
        dedupe_key = (cit.chunk_id, cit.external_id)
        if dedupe_key in seen_keys:
            continue
        seen_keys.add(dedupe_key)
        verified.append(
            cit.model_copy(
                update={
                    "source_title": matched.source_title,
                    "section_title": cit.section_title or matched.section_title,
                    "page_number": cit.page_number or matched.page_number,
                }
            )
        )
    return verified


def _to_chat_response(msg: JobChatMessage) -> ChatMessageResponse:
    raw_citations: list[dict[str, Any]] = list(msg.citations_json or [])
    return ChatMessageResponse(
        id=msg.id,
        job_id=msg.job_id,
        role=msg.role,
        content=msg.content,
        citations=raw_citations,
        grounded=bool(msg.grounded),
        created_at=msg.created_at,
    )


@router.get("/{job_id}/chat", response_model=ChatHistoryResponse)
async def get_job_chat_history(
    job_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    x_session_id: Annotated[str | None, Header(alias="X-Synapse-Session-Id")] = None,
) -> ChatHistoryResponse:
    """Return persisted follow-up Q&A history for a research job."""
    session_id = _parse_session_id(x_session_id)
    job = await db.get(ResearchJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    _enforce_job_owner(job, session_id)

    rows = list(
        (
            await db.execute(
                select(JobChatMessage)
                .where(JobChatMessage.job_id == job_id)
                .order_by(JobChatMessage.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return ChatHistoryResponse(
        job_id=job_id,
        messages=[_to_chat_response(row) for row in rows],
    )


@router.post("/{job_id}/chat", response_model=ChatTurnResponse)
async def post_job_chat_message(
    job_id: uuid.UUID,
    payload: ChatMessageRequest,
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    redis_client: Annotated[Any, Depends(get_redis_client)],
    byok_creds: Annotated[tuple[str, str] | None, Depends(get_optional_byok_creds)],
    x_session_id: Annotated[str | None, Header(alias="X-Synapse-Session-Id")] = None,
) -> ChatTurnResponse:
    """Answer a follow-up question strictly grounded in the job's approved pgvector chunks."""
    settings = get_settings()
    session_id = _parse_session_id(x_session_id)
    job = await db.get(ResearchJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    _enforce_job_owner(job, session_id)

    if job.status != JobStatus.COMPLETED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Dossier chat is only available after the research job completes.",
        )

    client_ip = extract_client_ip(
        request,
        trust_proxy_headers=settings.trust_proxy_headers,
        trusted_proxy_hops=settings.trusted_proxy_hops,
    )
    ip_scope = f"ip:{client_ip}"
    session_scope = f"session:{session_id}" if session_id is not None else None
    try:
        if byok_creds is None:
            chat_quota, _ = await enforce_dual_daily_quota(
                redis_client,
                ip_scope_id=ip_scope,
                session_scope_id=session_scope,
                daily_limit=settings.free_daily_chat_limit,
                bucket="chat",
            )
            if not chat_quota.allowed:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=(
                        f"Daily free dossier chat limit reached ({chat_quota.limit}/day). "
                        "Add your own API key in Settings to continue asking questions."
                    ),
                    headers={"Retry-After": str(chat_quota.retry_after_seconds)},
                )
        else:
            byok_chat_quota = await check_and_increment_daily_quota(
                redis_client,
                ip_scope,
                settings.byok_daily_chat_limit,
                bucket="byok_chat",
            )
            if not byok_chat_quota.allowed:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=(
                        f"BYOK chat rate limit reached ({byok_chat_quota.limit}/day per IP). "
                        "Please try again later."
                    ),
                    headers={"Retry-After": str(byok_chat_quota.retry_after_seconds)},
                )
    except RateLimitUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Rate limiter is temporarily unavailable. Please retry shortly.",
        ) from exc

    overrides = getattr(request.app, "dependency_overrides", {})
    retriever_factory = overrides.get(get_chat_retriever)
    retriever: ChatRetrieverLike = (
        retriever_factory()
        if retriever_factory is not None
        else get_chat_retriever(byok_creds)
    )
    agent_factory = overrides.get(get_chat_agent)
    chat_agent: ChatAgentLike = (
        agent_factory()
        if agent_factory is not None
        else get_chat_agent(byok_creds)
    )

    history_rows = list(
        (
            await db.execute(
                select(JobChatMessage)
                .where(JobChatMessage.job_id == job_id)
                .order_by(JobChatMessage.created_at.desc())
                .limit(6)
            )
        )
        .scalars()
        .all()
    )
    history_rows.reverse()
    history_ctx = [{"role": row.role, "content": row.content} for row in history_rows]

    search_resp = await retriever.search(
        db,
        HybridSearchQuery(
            job_id=job_id,
            query=payload.question,
            top_k=6,
            approved_only=True,
        ),
    )

    answer_obj, tokens_used = await chat_agent.answer_followup(
        topic=job.topic,
        question=payload.question,
        chunks=search_resp.chunks,
        history=history_ctx,
    )

    verified_citations = filter_verified_citations(
        answer_obj.citations,
        search_resp.chunks,
    )
    is_grounded = bool(answer_obj.grounded and verified_citations)
    answer_text = answer_obj.answer
    if answer_obj.citations and not verified_citations:
        answer_text = (
            "Warning: The cited passages in this answer could not be verified against "
            "this dossier's approved sources, so this response is marked unverified.\n\n"
            f"{answer_obj.answer}"
        )

    user_msg = JobChatMessage(
        job_id=job_id,
        role="user",
        content=payload.question,
        citations_json=[],
        grounded=True,
    )
    assistant_msg = JobChatMessage(
        job_id=job_id,
        role="assistant",
        content=answer_text,
        citations_json=[c.model_dump(mode="json") for c in verified_citations],
        grounded=is_grounded,
    )
    db.add(user_msg)
    db.add(assistant_msg)

    if tokens_used > 0:
        job.total_tokens = int(job.total_tokens or 0) + tokens_used
        job.estimated_cost_usd = estimate_cost_usd(job.total_tokens)

    await db.commit()
    await db.refresh(user_msg)
    await db.refresh(assistant_msg)

    logger.info(
        "dossier_chat_answered",
        job_id=str(job_id),
        chunks_retrieved=len(search_resp.chunks),
        citations_kept=len(verified_citations),
        citations_dropped=len(answer_obj.citations) - len(verified_citations),
        grounded=is_grounded,
    )

    return ChatTurnResponse(
        user_message=_to_chat_response(user_msg),
        assistant_message=_to_chat_response(assistant_msg),
        grounded=is_grounded,
    )
