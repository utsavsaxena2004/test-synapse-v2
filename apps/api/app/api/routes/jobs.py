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
from app.logging_config import redact_secrets
from app.services.event_bus import JobEventBus, is_valid_stream_cursor
from app.services.rate_limit import (
    RateLimitUnavailableError,
    check_and_increment_daily_quota,
    delete_ephemeral_byok_key,
    enforce_dual_daily_quota,
    extract_client_ip,
    get_quota_status,
    refund_daily_quota,
    store_ephemeral_byok_key,
    validate_byok_headers,
    validate_session_id_header,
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


def _parse_session_id(raw_header: str | None) -> str | None:
    try:
        return validate_session_id_header(raw_header)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc


def _enforce_job_owner(job: ResearchJob, session_id: str | None) -> None:
    """Fail-closed owner guard returning 404 to prevent job existence leakage.

    Note: X-Synapse-Session-Id is a lightweight anonymous isolation token; for strong
    multi-tenant confidentiality, replace it with server-signed HttpOnly cookies or auth tokens.
    """
    if job.owner_id is not None and session_id != job.owner_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    if job.owner_id is None and get_settings().app_env != "test":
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


async def _refund_scopes(
    redis_client: Any,
    scopes: list[str],
    *,
    bucket: str,
) -> None:
    for scope_id in scopes:
        await refund_daily_quota(redis_client, scope_id, bucket=bucket)


@quota_router.get("/quota", response_model=QuotaResponse)
async def read_daily_quota(
    request: Request,
    redis_client: Annotated[Any, Depends(get_redis_client)],
    x_session_id: Annotated[str | None, Header(alias="X-Synapse-Session-Id")] = None,
) -> QuotaResponse:
    """Return the caller's remaining free daily research runs (stricter of IP and session)."""
    settings = get_settings()
    session_id = _parse_session_id(x_session_id)
    client_ip = extract_client_ip(
        request,
        trust_proxy_headers=settings.trust_proxy_headers,
        trusted_proxy_hops=settings.trusted_proxy_hops,
    )
    ip_quota = await get_quota_status(
        redis_client,
        f"ip:{client_ip}",
        settings.free_daily_job_limit,
        bucket="jobs",
    )
    effective = ip_quota
    if session_id is not None:
        sess_quota = await get_quota_status(
            redis_client,
            f"session:{session_id}",
            settings.free_daily_job_limit,
            bucket="jobs",
        )
        if sess_quota.remaining < effective.remaining:
            effective = sess_quota

    return QuotaResponse(
        used=effective.used,
        remaining=effective.remaining,
        limit=effective.limit,
        reset_in_seconds=effective.retry_after_seconds,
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
    session_id = _parse_session_id(x_session_id)
    if session_id is None and settings.app_env != "test":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="X-Synapse-Session-Id header is required.",
        )

    try:
        byok_creds = validate_byok_headers(x_llm_key, x_llm_provider)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    client_ip = extract_client_ip(
        request,
        trust_proxy_headers=settings.trust_proxy_headers,
        trusted_proxy_hops=settings.trusted_proxy_hops,
    )
    ip_scope = f"ip:{client_ip}"
    session_scope = f"session:{session_id}" if session_id is not None else None
    charged_scopes: list[str] = []
    quota_bucket = "jobs"
    extra_secrets: tuple[str, ...] = (byok_creds[1],) if byok_creds is not None else ()

    try:
        if byok_creds is None:
            quota, charged_scopes = await enforce_dual_daily_quota(
                redis_client,
                ip_scope_id=ip_scope,
                session_scope_id=session_scope,
                daily_limit=settings.free_daily_job_limit,
                bucket="jobs",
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
        else:
            quota_bucket = "byok_jobs"
            byok_quota = await check_and_increment_daily_quota(
                redis_client,
                ip_scope,
                settings.byok_daily_job_limit,
                bucket="byok_jobs",
            )
            if not byok_quota.allowed:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=(
                        f"BYOK job rate limit reached ({byok_quota.limit} runs/day per IP). "
                        "Please try again later."
                    ),
                    headers={"Retry-After": str(byok_quota.retry_after_seconds)},
                )
            charged_scopes = [ip_scope]
    except RateLimitUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Rate limiter is temporarily unavailable. Please retry shortly.",
        ) from exc

    config_json: dict[str, Any] = {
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
        "requires_byok": byok_creds is not None,
    }

    job = ResearchJob(
        topic=payload.topic,
        status=JobStatus.QUEUED,
        config_json=config_json,
        owner_id=session_id,
    )
    db.add(job)
    try:
        await db.commit()
        await db.refresh(job)
    except Exception:
        await _refund_scopes(redis_client, charged_scopes, bucket=quota_bucket)
        raise

    # Pass BYOK credential strictly through ephemeral short-TTL Redis (NEVER Postgres/logs)
    if byok_creds is not None:
        byok_provider, byok_key = byok_creds
        try:
            await store_ephemeral_byok_key(redis_client, job.id, byok_provider, byok_key)
        except Exception as exc:
            await _refund_scopes(redis_client, charged_scopes, bucket=quota_bucket)
            logger.error(
                "ephemeral_byok_store_failed",
                job_id=str(job.id),
                error=redact_secrets(str(exc), extra_secrets=extra_secrets),
            )
            job.status = JobStatus.FAILED
            job.error_message = "Could not securely stage BYOK credentials for worker."
            await db.commit()
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Could not securely stage BYOK credentials.",
            ) from exc

    try:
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
        await arq_pool.enqueue_job(
            "run_research_job",
            str(job.id),
            _job_id=f"run:{job.id}",
        )
    except Exception as exc:
        if byok_creds is not None:
            await delete_ephemeral_byok_key(redis_client, job.id)
        await _refund_scopes(redis_client, charged_scopes, bucket=quota_bucket)
        logger.error(
            "enqueue_research_job_failed",
            job_id=str(job.id),
            error_type=type(exc).__name__,
            error=redact_secrets(str(exc), extra_secrets=extra_secrets)[:500],
        )
        job.status = JobStatus.FAILED
        job.error_message = redact_secrets(
            f"Failed to enqueue job: {exc}",
            extra_secrets=extra_secrets,
        )[:2000]
        await db.commit()
        try:
            await event_bus.publish(
                job.id,
                "job_failed",
                {"job_id": str(job.id), "error": "Failed to enqueue job on worker queue."},
            )
        except Exception:
            logger.warning("enqueue_failure_event_publish_failed", job_id=str(job.id))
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
    """List research jobs ordered newest-first, scoped by X-Synapse-Session-Id."""
    settings = get_settings()
    session_id = _parse_session_id(x_session_id)

    if session_id is None and settings.app_env != "test":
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
    session_id = _parse_session_id(x_session_id)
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
    session_id = _parse_session_id(x_session_id)
    if not is_valid_stream_cursor(last_event_id):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invalid last_event_id cursor format. Expected Redis stream ID '<ms>-<seq>'.",
        )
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
    session_id = _parse_session_id(x_session_id)
    job = (
        await db.execute(
            select(ResearchJob)
            .where(ResearchJob.id == job_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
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

    if bool((job.config_json or {}).get("requires_byok")) and byok_creds is None:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=(
                "This job was started with Bring Your Own Key (BYOK). "
                "Supply X-Synapse-LLM-Key to resume synthesis."
            ),
        )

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

    extra_secrets: tuple[str, ...] = (byok_creds[1],) if byok_creds is not None else ()
    if byok_creds is not None:
        try:
            await store_ephemeral_byok_key(redis_client, job.id, byok_creds[0], byok_creds[1])
        except Exception as exc:
            logger.error(
                "ephemeral_byok_store_on_resume_failed",
                job_id=str(job_id),
                error=redact_secrets(str(exc), extra_secrets=extra_secrets),
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Could not securely stage BYOK credentials for resume.",
            ) from exc

    job.status = JobStatus.QUEUED
    try:
        await db.commit()
    except Exception:
        if byok_creds is not None:
            await delete_ephemeral_byok_key(redis_client, job.id)
        raise

    try:
        await event_bus.publish(
            job_id,
            "sources_approved",
            {
                "job_id": str(job_id),
                "approved_external_ids": payload.approved_external_ids,
                "rejected_count": rejected_count,
            },
        )
        await arq_pool.enqueue_job(
            "resume_research_job",
            str(job_id),
            payload.approved_external_ids,
            _job_id=f"resume:{job_id}",
        )
    except Exception as exc:
        if byok_creds is not None:
            await delete_ephemeral_byok_key(redis_client, job.id)
        logger.error(
            "enqueue_resume_job_failed",
            job_id=str(job_id),
            error_type=type(exc).__name__,
            error=redact_secrets(str(exc), extra_secrets=extra_secrets)[:500],
        )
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
    settings = get_settings()
    session_id = _parse_session_id(x_session_id)
    cursor = last_event_id_query or last_event_id_header
    if not is_valid_stream_cursor(cursor):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invalid Last-Event-ID cursor format. Expected Redis stream ID '<ms>-<seq>'.",
        )

    job = await db.get(ResearchJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    _enforce_job_owner(job, session_id)

    client_ip = extract_client_ip(
        request,
        trust_proxy_headers=settings.trust_proxy_headers,
        trusted_proxy_hops=settings.trusted_proxy_hops,
    )
    caller_key = f"session:{session_id}" if session_id is not None else f"ip:{client_ip}"
    active_counts: dict[str, int] | None = getattr(request.app.state, "active_sse_counts", None)
    if active_counts is None:
        active_counts = {}
        request.app.state.active_sse_counts = active_counts

    current_streams = active_counts.get(caller_key, 0)
    if current_streams >= settings.max_concurrent_sse_streams:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many concurrent event streams open for this client.",
            headers={"Retry-After": "10"},
        )
    active_counts[caller_key] = current_streams + 1

    async def _event_stream() -> AsyncGenerator[str, None]:
        try:
            async for item in event_bus.subscribe(
                job_id,
                last_event_id=cursor,
                max_duration_s=settings.sse_max_duration_seconds,
                stop_on_pause=stop_on_pause,
            ):
                if await request.is_disconnected():
                    break
                if item is None:
                    yield ": heartbeat\n\n"
                else:
                    yield item.to_sse()
        finally:
            remaining = active_counts.get(caller_key, 1) - 1
            if remaining <= 0:
                active_counts.pop(caller_key, None)
            else:
                active_counts[caller_key] = remaining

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
    """Toggle whether a completed research job dossier is publicly shareable."""
    session_id = _parse_session_id(x_session_id)
    job = await db.get(ResearchJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    _enforce_job_owner(job, session_id)

    if payload.is_public and job.status != JobStatus.COMPLETED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only completed research jobs can be shared publicly.",
        )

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
