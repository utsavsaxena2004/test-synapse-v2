from __future__ import annotations

import uuid
from collections.abc import AsyncGenerator
from typing import Annotated, Any

import structlog
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.schemas import (
    ApproveSourcesRequest,
    ApproveSourcesResponse,
    CreateJobRequest,
    JobCreateResponse,
    JobDetailResponse,
    JobEventListResponse,
    JobListResponse,
    JobSummaryResponse,
    JobVisibilityResponse,
    QuotaResponse,
    SourceResponse,
    UpdateJobVisibilityRequest,
)
from app.config import get_settings
from app.db.models import JobStatus, ResearchJob, Source
from app.db.session import get_db
from app.services.event_bus import JobEventBus
from app.services.rate_limit import (
    check_and_increment_daily_quota,
    get_quota_status,
    sanitize_session_id,
    store_ephemeral_byok_key,
    validate_byok_headers,
)

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/api/v1/jobs", tags=["jobs"])
public_router = APIRouter(prefix="/api/v1/public", tags=["public"])
quota_router = APIRouter(prefix="/api/v1", tags=["quota"])


def get_event_bus(request: Request) -> JobEventBus:
    event_bus: JobEventBus | None = getattr(request.app.state, "event_bus", None)
    if event_bus is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Event bus is not initialized.",
        )
    return event_bus


def get_arq_pool(request: Request) -> Any:
    arq_pool = getattr(request.app.state, "arq_pool", None)
    if arq_pool is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Background job queue is not initialized.",
        )
    return arq_pool


def get_redis_client(request: Request) -> Any:
    return getattr(request.app.state, "redis", None)


def _caller_scope_id(request: Request, session_id: str | None) -> str:
    if session_id:
        return f"session:{session_id}"
    client_host = request.client.host if request.client else "unknown"
    return f"ip:{client_host}"


def _enforce_job_owner(job: ResearchJob, session_id: str | None) -> None:
    """Return 404 when a caller provides a session ID that does not own the job."""
    if session_id is not None and job.owner_id is not None and job.owner_id != session_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")


def _sanitize_config(config_json: dict[str, Any] | None) -> dict[str, Any]:
    """Strip internal worker checkpoint keys (e.g. _hitl_snapshot) from API responses."""
    return {k: v for k, v in (config_json or {}).items() if not k.startswith("_")}


def _to_job_summary(job: ResearchJob) -> JobSummaryResponse:
    return JobSummaryResponse(
        id=job.id,
        topic=job.topic,
        status=job.status,
        config=_sanitize_config(job.config_json),
        loop_count=job.loop_count,
        evidence_score=job.evidence_score,
        total_tokens=job.total_tokens,
        estimated_cost_usd=job.estimated_cost_usd,
        error_message=job.error_message,
        is_public=bool(job.is_public),
        created_at=job.created_at,
        updated_at=job.updated_at,
    )


def _to_job_detail(job: ResearchJob, sources: list[Source]) -> JobDetailResponse:
    return JobDetailResponse(
        **_to_job_summary(job).model_dump(),
        final_report=job.final_report_json,
        sources=[SourceResponse.model_validate(s) for s in sources],
    )


@quota_router.get("/quota", response_model=QuotaResponse)
async def read_daily_quota(
    request: Request,
    redis_client: Annotated[Any, Depends(get_redis_client)],
    x_session_id: Annotated[str | None, Header(alias="X-Synapse-Session-Id")] = None,
) -> QuotaResponse:
    """Return the caller's remaining free daily research runs."""
    settings = get_settings()
    session_id = sanitize_session_id(x_session_id)
    scope_id = _caller_scope_id(request, session_id)
    quota = await get_quota_status(redis_client, scope_id, settings.free_daily_job_limit)
    return QuotaResponse(
        used=quota.used,
        remaining=quota.remaining,
        limit=quota.limit,
        reset_in_seconds=quota.retry_after_seconds,
    )


@router.post(
    "",
    response_model=JobCreateResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def create_job(
    payload: CreateJobRequest,
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    event_bus: Annotated[JobEventBus, Depends(get_event_bus)],
    arq_pool: Annotated[Any, Depends(get_arq_pool)],
    redis_client: Annotated[Any, Depends(get_redis_client)],
    x_session_id: Annotated[str | None, Header(alias="X-Synapse-Session-Id")] = None,
    x_llm_key: Annotated[str | None, Header(alias="X-Synapse-LLM-Key")] = None,
    x_llm_provider: Annotated[str | None, Header(alias="X-Synapse-LLM-Provider")] = None,
) -> JobCreateResponse:
    """Create a research job and enqueue it asynchronously on the ARQ worker."""
    settings = get_settings()
    session_id = sanitize_session_id(x_session_id)

    try:
        byok_creds = validate_byok_headers(x_llm_key, x_llm_provider)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    # Free-tier daily quota applies only when user is NOT supplying a BYOK key
    if byok_creds is None:
        scope_id = _caller_scope_id(request, session_id)
        quota = await check_and_increment_daily_quota(
            redis_client,
            scope_id,
            settings.free_daily_job_limit,
        )
        if not quota.allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=(
                    f"Daily free limit reached ({quota.limit} runs/day). "
                    "Add your own API key in Settings to run unlimited research."
                ),
                headers={"Retry-After": str(quota.retry_after_seconds)},
            )

    config_json = {
        "max_loops": (
            payload.max_loops
            if payload.max_loops is not None
            else settings.max_research_loops
        ),
        "max_papers_per_run": (
            payload.max_papers_per_run
            if payload.max_papers_per_run is not None
            else settings.max_papers_per_run
        ),
        "critic_pass_threshold": (
            payload.critic_pass_threshold
            if payload.critic_pass_threshold is not None
            else settings.critic_pass_threshold
        ),
        "enable_hitl_review": payload.enable_hitl_review,
        "allow_pdf_ingestion": payload.allow_pdf_ingestion,
    }

    job = ResearchJob(
        topic=payload.topic,
        status=JobStatus.QUEUED,
        config_json=config_json,
        owner_id=session_id,
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)

    # Pass BYOK credential strictly through ephemeral short-TTL Redis (NEVER Postgres/logs)
    if byok_creds is not None:
        byok_provider, byok_key = byok_creds
        try:
            await store_ephemeral_byok_key(redis_client, job.id, byok_provider, byok_key)
        except Exception as exc:
            logger.error("ephemeral_byok_store_failed", job_id=str(job.id), error=str(exc))
            job.status = JobStatus.FAILED
            job.error_message = "Could not securely stage BYOK credentials for worker."
            await db.commit()
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Could not securely stage BYOK credentials.",
            ) from exc

    await event_bus.publish(
        job.id,
        "job_queued",
        {
            "job_id": str(job.id),
            "topic": job.topic,
            "enable_hitl_review": config_json["enable_hitl_review"],
            "byok": byok_creds is not None,
        },
    )

    try:
        await arq_pool.enqueue_job(
            "run_research_job",
            str(job.id),
            _job_id=f"run:{job.id}",
        )
    except Exception as exc:
        logger.exception("enqueue_research_job_failed", job_id=str(job.id))
        job.status = JobStatus.FAILED
        job.error_message = f"Failed to enqueue job: {exc}"[:2000]
        await db.commit()
        await event_bus.publish(
            job.id,
            "job_failed",
            {"job_id": str(job.id), "error": "Failed to enqueue job on worker queue."},
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not enqueue research job on background queue.",
        ) from exc

    logger.info(
        "research_job_enqueued",
        job_id=str(job.id),
        topic=job.topic,
        byok=byok_creds is not None,
    )
    return JobCreateResponse(
        id=job.id,
        topic=job.topic,
        status=job.status,
        stream_url=f"/api/v1/jobs/{job.id}/stream",
        created_at=job.created_at,
    )


@router.get("", response_model=JobListResponse)
async def list_jobs(
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: Annotated[JobStatus | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    x_session_id: Annotated[str | None, Header(alias="X-Synapse-Session-Id")] = None,
) -> JobListResponse:
    """List research jobs ordered newest-first, scoped by X-Synapse-Session-Id when supplied."""
    settings = get_settings()
    session_id = sanitize_session_id(x_session_id)

    if session_id is None and settings.app_env == "production":
        return JobListResponse(items=[], total=0, limit=limit, offset=offset)

    count_stmt = select(func.count(ResearchJob.id))
    list_stmt = (
        select(ResearchJob)
        .order_by(ResearchJob.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    if session_id is not None:
        count_stmt = count_stmt.where(ResearchJob.owner_id == session_id)
        list_stmt = list_stmt.where(ResearchJob.owner_id == session_id)
    if status_filter is not None:
        count_stmt = count_stmt.where(ResearchJob.status == status_filter)
        list_stmt = list_stmt.where(ResearchJob.status == status_filter)

    total = int((await db.execute(count_stmt)).scalar_one())
    jobs = list((await db.execute(list_stmt)).scalars().all())
    return JobListResponse(
        items=[_to_job_summary(job) for job in jobs],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{job_id}", response_model=JobDetailResponse)
async def get_job(
    job_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    x_session_id: Annotated[str | None, Header(alias="X-Synapse-Session-Id")] = None,
) -> JobDetailResponse:
    """Fetch full research job status, discovered sources, metrics, and final report."""
    session_id = sanitize_session_id(x_session_id)
    job = await db.get(ResearchJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    _enforce_job_owner(job, session_id)

    sources = list(
        (
            await db.execute(
                select(Source)
                .where(Source.job_id == job_id)
                .order_by(Source.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return _to_job_detail(job, sources)


@router.get("/{job_id}/events", response_model=JobEventListResponse)
async def list_job_events(
    job_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    event_bus: Annotated[JobEventBus, Depends(get_event_bus)],
    last_event_id: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 200,
    x_session_id: Annotated[str | None, Header(alias="X-Synapse-Session-Id")] = None,
) -> JobEventListResponse:
    """Return persisted job events as JSON, optionally resuming after last_event_id."""
    session_id = sanitize_session_id(x_session_id)
    job = await db.get(ResearchJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    _enforce_job_owner(job, session_id)

    events = await event_bus.list_events(
        job_id,
        last_event_id=last_event_id,
        limit=limit,
    )
    return JobEventListResponse(job_id=job_id, events=events)


@router.post(
    "/{job_id}/approve-sources",
    response_model=ApproveSourcesResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def approve_sources(
    job_id: uuid.UUID,
    payload: ApproveSourcesRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    event_bus: Annotated[JobEventBus, Depends(get_event_bus)],
    arq_pool: Annotated[Any, Depends(get_arq_pool)],
    redis_client: Annotated[Any, Depends(get_redis_client)],
    x_session_id: Annotated[str | None, Header(alias="X-Synapse-Session-Id")] = None,
    x_llm_key: Annotated[str | None, Header(alias="X-Synapse-LLM-Key")] = None,
    x_llm_provider: Annotated[str | None, Header(alias="X-Synapse-LLM-Provider")] = None,
) -> ApproveSourcesResponse:
    """Approve human-selected sources for an AWAITING_REVIEW job and enqueue resume."""
    session_id = sanitize_session_id(x_session_id)
    job = await db.get(ResearchJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    _enforce_job_owner(job, session_id)

    if job.status != JobStatus.AWAITING_REVIEW:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Job is in '{job.status.value}' status; "
                "source approval is only allowed while 'awaiting_review'."
            ),
        )

    try:
        byok_creds = validate_byok_headers(x_llm_key, x_llm_provider)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    db_sources = list(
        (await db.execute(select(Source).where(Source.job_id == job_id))).scalars().all()
    )
    known_ids = {s.external_id for s in db_sources}
    unknown_ids = [
        ext_id for ext_id in payload.approved_external_ids if ext_id not in known_ids
    ]
    if unknown_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Unknown source external_ids for this job: {unknown_ids}",
        )

    approved_set = set(payload.approved_external_ids)
    rejected_count = 0
    for src in db_sources:
        is_approved = src.external_id in approved_set
        src.approved_by_user = is_approved
        if not is_approved:
            rejected_count += 1

    job.status = JobStatus.QUEUED
    await db.commit()

    if byok_creds is not None:
        await store_ephemeral_byok_key(redis_client, job.id, byok_creds[0], byok_creds[1])

    await event_bus.publish(
        job_id,
        "sources_approved",
        {
            "job_id": str(job_id),
            "approved_external_ids": payload.approved_external_ids,
            "rejected_count": rejected_count,
        },
    )

    try:
        await arq_pool.enqueue_job(
            "resume_research_job",
            str(job_id),
            payload.approved_external_ids,
            _job_id=f"resume:{job_id}",
        )
    except Exception as exc:
        logger.exception("enqueue_resume_job_failed", job_id=str(job_id))
        job.status = JobStatus.AWAITING_REVIEW
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not enqueue resume task on background queue.",
        ) from exc

    return ApproveSourcesResponse(
        job_id=job_id,
        status=job.status,
        approved_external_ids=payload.approved_external_ids,
        rejected_count=rejected_count,
        stream_url=f"/api/v1/jobs/{job_id}/stream",
    )


@router.get("/{job_id}/stream")
async def stream_job_events(
    job_id: uuid.UUID,
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    event_bus: Annotated[JobEventBus, Depends(get_event_bus)],
    last_event_id_header: Annotated[str | None, Header(alias="Last-Event-ID")] = None,
    last_event_id_query: Annotated[str | None, Query(alias="last_event_id")] = None,
    stop_on_pause: Annotated[bool, Query()] = True,
    x_session_id: Annotated[str | None, Header(alias="X-Synapse-Session-Id")] = None,
) -> StreamingResponse:
    """Stream real-time job progress over SSE with durable Last-Event-ID replay."""
    session_id = sanitize_session_id(x_session_id)
    job = await db.get(ResearchJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    _enforce_job_owner(job, session_id)

    cursor = last_event_id_query or last_event_id_header

    async def _event_stream() -> AsyncGenerator[str, None]:
        async for item in event_bus.subscribe(
            job_id,
            last_event_id=cursor,
            stop_on_pause=stop_on_pause,
        ):
            if await request.is_disconnected():
                break
            if item is None:
                yield ": heartbeat\n\n"
            else:
                yield item.to_sse()

    return StreamingResponse(
        _event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.patch("/{job_id}/visibility", response_model=JobVisibilityResponse)
async def update_job_visibility(
    job_id: uuid.UUID,
    payload: UpdateJobVisibilityRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    x_session_id: Annotated[str | None, Header(alias="X-Synapse-Session-Id")] = None,
) -> JobVisibilityResponse:
    """Toggle whether a research job dossier is publicly shareable at /report/{job_id}."""
    session_id = sanitize_session_id(x_session_id)
    job = await db.get(ResearchJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    _enforce_job_owner(job, session_id)

    job.is_public = payload.is_public
    await db.commit()
    await db.refresh(job)

    return JobVisibilityResponse(
        job_id=job.id,
        is_public=bool(job.is_public),
        public_url=f"/report/{job.id}" if job.is_public else None,
    )


@public_router.get("/reports/{job_id}", response_model=JobDetailResponse)
async def get_public_report(
    job_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> JobDetailResponse:
    """Return a read-only dossier ONLY when explicitly public and completed."""
    job = await db.get(ResearchJob, job_id)
    if job is None or not job.is_public or job.status != JobStatus.COMPLETED:
        # Return uniform 404 so private or incomplete job existence is never leaked
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")

    sources = list(
        (
            await db.execute(
                select(Source)
                .where(Source.job_id == job_id)
                .order_by(Source.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return _to_job_detail(job, sources)
