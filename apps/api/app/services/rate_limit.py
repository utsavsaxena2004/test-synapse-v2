from __future__ import annotations

import json
import re
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import redis.asyncio as redis
import structlog
from redis.exceptions import RedisError

logger = structlog.get_logger(__name__)

VALID_BYOK_PROVIDERS: frozenset[str] = frozenset({"google", "openai", "anthropic"})
SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,128}$")
BYOK_KEY_TTL_SECONDS = 1800
RATE_LIMIT_PREFIX = "synapse:ratelimit"
BYOK_PREFIX = "synapse:byok"

# Atomic INCR + conditional EXPIRE so keys can never lose their TTL on partial failure
_ATOMIC_INCR_WITH_TTL_LUA = """
local current = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if current == 1 or ttl == -1 then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return current
"""

_ATOMIC_SAFE_DECR_LUA = """
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current > 0 then
    return redis.call('DECR', KEYS[1])
end
return 0
"""


class RateLimitUnavailableError(RuntimeError):
    """Raised when the Redis rate limiter backend is unavailable."""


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


def validate_session_id_header(raw_header: str | None) -> str | None:
    """Return validated session ID, None if absent/blank, or raise ValueError if malformed."""
    if raw_header is None or not raw_header.strip():
        return None
    cleaned = raw_header.strip()
    if not SESSION_ID_RE.match(cleaned):
        raise ValueError(
            "Invalid X-Synapse-Session-Id format. Expected 8-128 alphanumeric, '-', or '_' chars."
        )
    return cleaned


def extract_client_ip(
    request: Any,
    *,
    trust_proxy_headers: bool = False,
    trusted_proxy_hops: int = 1,
) -> str:
    """Extract caller IP, trusting X-Forwarded-For from the right behind trusted proxies."""
    import ipaddress

    if trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            hops = [part.strip() for part in forwarded.split(",") if part.strip()]
            if hops:
                idx = max(0, len(hops) - max(1, trusted_proxy_hops))
                candidate = hops[idx]
                try:
                    return str(ipaddress.ip_address(candidate))
                except ValueError:
                    logger.warning("invalid_forwarded_for_ip", candidate=candidate[:64])
    client = getattr(request, "client", None)
    host = getattr(client, "host", None)
    return str(host)[:64] if host else "unknown"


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


def rate_limit_redis_key(scope_id: str, day_str: str, *, bucket: str = "jobs") -> str:
    if bucket == "jobs":
        return f"{RATE_LIMIT_PREFIX}:{scope_id}:{day_str}"
    return f"{RATE_LIMIT_PREFIX}:{bucket}:{scope_id}:{day_str}"


def byok_redis_key(job_id: uuid.UUID | str) -> str:
    return f"{BYOK_PREFIX}:{job_id}"


async def get_quota_status(
    redis_client: redis.Redis | None,
    scope_id: str,
    daily_limit: int,
    *,
    bucket: str = "jobs",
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

    key = rate_limit_redis_key(scope_id, day_str, bucket=bucket)
    try:
        raw_val = await redis_client.get(key)
        used = int(raw_val) if raw_val is not None else 0
    except RedisError as exc:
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
    *,
    bucket: str = "jobs",
) -> RateLimitResult:
    """Atomically check and consume one daily quota slot for scope_id via Redis Lua."""
    day_str, ttl_s = _utc_day_and_ttl()
    if redis_client is None:
        return RateLimitResult(
            allowed=True,
            used=1,
            remaining=max(0, daily_limit - 1),
            limit=daily_limit,
            retry_after_seconds=ttl_s,
        )

    key = rate_limit_redis_key(scope_id, day_str, bucket=bucket)
    try:
        new_count = int(await redis_client.eval(_ATOMIC_INCR_WITH_TTL_LUA, 1, key, ttl_s))
        if new_count > daily_limit:
            await redis_client.eval(_ATOMIC_SAFE_DECR_LUA, 1, key)
            ttl_raw = await redis_client.ttl(key)
            retry_after = int(ttl_raw) if ttl_raw and ttl_raw > 0 else ttl_s
            return RateLimitResult(
                allowed=False,
                used=daily_limit,
                remaining=0,
                limit=daily_limit,
                retry_after_seconds=retry_after,
            )
    except RedisError as exc:
        logger.error("rate_limit_redis_unavailable", bucket=bucket, error=str(exc))
        raise RateLimitUnavailableError("Rate limiter backend is temporarily unavailable.") from exc

    return RateLimitResult(
        allowed=True,
        used=new_count,
        remaining=max(0, daily_limit - new_count),
        limit=daily_limit,
        retry_after_seconds=ttl_s,
    )


async def refund_daily_quota(
    redis_client: redis.Redis | None,
    scope_id: str,
    *,
    bucket: str = "jobs",
) -> None:
    """Best-effort refund of one quota slot (e.g., when background job enqueue fails)."""
    if redis_client is None:
        return
    day_str, _ = _utc_day_and_ttl()
    key = rate_limit_redis_key(scope_id, day_str, bucket=bucket)
    try:
        await redis_client.eval(_ATOMIC_SAFE_DECR_LUA, 1, key)
    except RedisError as exc:
        logger.warning("rate_limit_refund_failed", bucket=bucket, error=str(exc))


async def enforce_dual_daily_quota(
    redis_client: redis.Redis | None,
    *,
    ip_scope_id: str,
    session_scope_id: str | None,
    daily_limit: int,
    bucket: str = "jobs",
) -> tuple[RateLimitResult, list[str]]:
    """Enforce daily quota on both client IP and session ID (prevents header-rotation bypass).

    Returns (result, charged_scope_ids) so callers can refund cleanly on enqueue errors.
    """
    ip_result = await check_and_increment_daily_quota(
        redis_client,
        ip_scope_id,
        daily_limit,
        bucket=bucket,
    )
    if not ip_result.allowed:
        return ip_result, []

    charged = [ip_scope_id]
    if session_scope_id and session_scope_id != ip_scope_id:
        sess_result = await check_and_increment_daily_quota(
            redis_client,
            session_scope_id,
            daily_limit,
            bucket=bucket,
        )
        if not sess_result.allowed:
            await refund_daily_quota(redis_client, ip_scope_id, bucket=bucket)
            return sess_result, []
        charged.append(session_scope_id)
        return sess_result, charged

    return ip_result, charged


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


async def delete_ephemeral_byok_key(
    redis_client: redis.Redis | None,
    job_id: uuid.UUID | str,
) -> None:
    """Best-effort immediate cleanup of an ephemeral BYOK key (e.g., on enqueue failure)."""
    if redis_client is None:
        return
    try:
        await redis_client.delete(byok_redis_key(job_id))
    except RedisError as exc:
        logger.warning("ephemeral_byok_delete_failed", job_id=str(job_id), error=str(exc))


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
