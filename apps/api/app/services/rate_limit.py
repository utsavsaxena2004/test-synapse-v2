from __future__ import annotations

import json
import re
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import redis.asyncio as redis
import structlog

logger = structlog.get_logger(__name__)

VALID_BYOK_PROVIDERS: frozenset[str] = frozenset({"google", "openai", "anthropic"})
SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,128}$")
BYOK_KEY_TTL_SECONDS = 1800
RATE_LIMIT_PREFIX = "synapse:ratelimit"
BYOK_PREFIX = "synapse:byok"


@dataclass(slots=True)
class RateLimitResult:
    allowed: bool
    used: int
    remaining: int
    limit: int
    retry_after_seconds: int


def sanitize_session_id(raw_header: str | None) -> str | None:
    """Validate client session UUID/identifier to prevent cache-key or DB abuse."""
    if not raw_header:
        return None
    cleaned = raw_header.strip()
    if not SESSION_ID_RE.match(cleaned):
        return None
    return cleaned


def validate_byok_headers(
    api_key: str | None,
    provider: str | None,
) -> tuple[str, str] | None:
    """Validate optional BYOK headers without ever logging the raw API key."""
    if api_key is None or not api_key.strip():
        return None
    cleaned_key = api_key.strip()
    if len(cleaned_key) < 8 or len(cleaned_key) > 512:
        raise ValueError("BYOK API key length must be between 8 and 512 characters.")
    cleaned_provider = (provider or "google").strip().lower()
    if cleaned_provider not in VALID_BYOK_PROVIDERS:
        raise ValueError(
            f"Unsupported BYOK provider '{cleaned_provider}'. "
            "Must be one of: google, openai, anthropic."
        )
    return cleaned_provider, cleaned_key


def _utc_day_and_ttl(now: datetime | None = None) -> tuple[str, int]:
    current = now or datetime.now(UTC)
    day_str = current.strftime("%Y-%m-%d")
    tomorrow = (current + timedelta(days=1)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    seconds_remaining = max(60, int((tomorrow - current).total_seconds()))
    return day_str, seconds_remaining


def rate_limit_redis_key(scope_id: str, day_str: str) -> str:
    return f"{RATE_LIMIT_PREFIX}:{scope_id}:{day_str}"


def byok_redis_key(job_id: uuid.UUID | str) -> str:
    return f"{BYOK_PREFIX}:{job_id}"


async def get_quota_status(
    redis_client: redis.Redis | None,
    scope_id: str,
    daily_limit: int,
) -> RateLimitResult:
    """Read current daily quota usage without incrementing."""
    day_str, ttl_s = _utc_day_and_ttl()
    if redis_client is None:
        return RateLimitResult(
            allowed=True,
            used=0,
            remaining=daily_limit,
            limit=daily_limit,
            retry_after_seconds=ttl_s,
        )

    key = rate_limit_redis_key(scope_id, day_str)
    try:
        raw_val = await redis_client.get(key)
        used = int(raw_val) if raw_val is not None else 0
    except Exception as exc:
        logger.warning("quota_status_redis_read_failed", error=str(exc))
        used = 0

    remaining = max(0, daily_limit - used)
    return RateLimitResult(
        allowed=used < daily_limit,
        used=used,
        remaining=remaining,
        limit=daily_limit,
        retry_after_seconds=ttl_s,
    )


async def check_and_increment_daily_quota(
    redis_client: redis.Redis | None,
    scope_id: str,
    daily_limit: int,
) -> RateLimitResult:
    """Atomically check and consume one daily research run slot for scope_id."""
    day_str, ttl_s = _utc_day_and_ttl()
    if redis_client is None:
        return RateLimitResult(
            allowed=True,
            used=1,
            remaining=max(0, daily_limit - 1),
            limit=daily_limit,
            retry_after_seconds=ttl_s,
        )

    key = rate_limit_redis_key(scope_id, day_str)
    new_count = int(await redis_client.incr(key))
    if new_count == 1:
        await redis_client.expire(key, ttl_s)

    if new_count > daily_limit:
        # Roll back rejected increment so counter stays accurate
        await redis_client.decr(key)
        ttl_raw = await redis_client.ttl(key)
        retry_after = int(ttl_raw) if ttl_raw and ttl_raw > 0 else ttl_s
        return RateLimitResult(
            allowed=False,
            used=daily_limit,
            remaining=0,
            limit=daily_limit,
            retry_after_seconds=retry_after,
        )

    return RateLimitResult(
        allowed=True,
        used=new_count,
        remaining=max(0, daily_limit - new_count),
        limit=daily_limit,
        retry_after_seconds=ttl_s,
    )


async def store_ephemeral_byok_key(
    redis_client: redis.Redis | None,
    job_id: uuid.UUID | str,
    provider: str,
    api_key: str,
    *,
    ttl_seconds: int = BYOK_KEY_TTL_SECONDS,
) -> None:
    """Store a user BYOK credential briefly in Redis so the worker can read & delete it."""
    if redis_client is None:
        raise RuntimeError("Redis client is required to pass ephemeral BYOK credentials.")
    payload = json.dumps({"provider": provider, "api_key": api_key})
    await redis_client.set(byok_redis_key(job_id), payload, ex=ttl_seconds)


async def consume_ephemeral_byok_key(
    redis_client: redis.Redis | None,
    job_id: uuid.UUID | str,
) -> tuple[str, str] | None:
    """Read and immediately delete a job's ephemeral BYOK credential from Redis."""
    if redis_client is None:
        return None
    key = byok_redis_key(job_id)
    raw: Any = None
    if hasattr(redis_client, "getdel"):
        raw = await redis_client.getdel(key)
    else:
        raw = await redis_client.get(key)
        if raw is not None:
            await redis_client.delete(key)

    if not raw:
        return None

    try:
        text = raw.decode("utf-8") if isinstance(raw, bytes) else str(raw)
        data = json.loads(text)
        provider = str(data.get("provider", "")).strip().lower()
        api_key = str(data.get("api_key", "")).strip()
        if provider in VALID_BYOK_PROVIDERS and api_key:
            return provider, api_key
    except Exception:
        logger.warning("ephemeral_byok_decode_failed", job_id=str(job_id))
    return None
