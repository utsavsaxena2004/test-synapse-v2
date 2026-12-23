from __future__ import annotations

import re
import time
from typing import Any

from neo4j import AsyncGraphDatabase, Query, RoutingControl

from mcp_research_tools.config import MCPSettings, get_settings
from mcp_research_tools.schemas import CypherQueryInput, CypherQueryResponse

# Strips /* block comments */, // line comments, 'single', and "double" string literals,
# preserving backtick-quoted identifiers so procedure allowlist checks cannot be bypassed.
_COMMENT_OR_STRING_RE = re.compile(
    r"/\*.*?\*/|//[^\r\n]*|'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\"",
    re.DOTALL,
)

# Strips backtick-quoted identifiers as well (used after procedure scanning for keyword checks).
_BACKTICK_IDENT_RE = re.compile(r"`(?:``|[^`])*`")

# Mutating / admin / file-loading Cypher keywords (checked on stripped query)
_FORBIDDEN_KEYWORDS_RE = re.compile(
    r"\b("
    r"CREATE|MERGE|DELETE|DETACH|SET|REMOVE|DROP|FOREACH|"
    r"ALTER|GRANT|DENY|REVOKE|STOP|TERMINATE|RENAME|IMPORT"
    r")\b|\bLOAD\s+CSV\b",
    re.IGNORECASE,
)

# Procedure calls: CALL proc, CALL ns.proc(...), or CALL `apoc`.`cypher`.`doIt`(...)
# (ignores CALL { ... } subqueries)
_PROCEDURE_CALL_RE = re.compile(
    r"\bCALL\s+(?!\{)((?:`(?:``|[^`])*`|[A-Za-z_][A-Za-z0-9_]*)"
    r"(?:\s*\.\s*(?:`(?:``|[^`])*`|[A-Za-z_][A-Za-z0-9_]*))*)",
    re.IGNORECASE,
)

# Guard against trivial memory/CPU exhaustion like UNWIND range(1, 1000000000)
_LARGE_RANGE_RE = re.compile(
    r"\brange\s*\(\s*-?\d+\s*,\s*(-?\d+)",
    re.IGNORECASE,
)
MAX_RANGE_UPPER_BOUND = 10_000

ALLOWED_READONLY_PROCEDURES = frozenset(
    {
        "db.labels",
        "db.relationshiptypes",
        "db.propertykeys",
        "db.schema.visualization",
        "db.index.fulltext.querynodes",
        "db.index.fulltext.queryrelationships",
        "db.index.vector.querynodes",
        "db.index.vector.queryrelationships",
    }
)


class CypherReadOnlyViolation(ValueError):
    """Raised when a Cypher query attempts a write, admin, or disallowed procedure call."""


class Neo4jConfigError(RuntimeError):
    """Raised when Neo4j credentials are missing."""


def _normalize_procedure_name(raw_name: str) -> str:
    parts = [part.strip() for part in raw_name.split(".")]
    cleaned: list[str] = []
    for part in parts:
        if part.startswith("`") and part.endswith("`") and len(part) >= 2:
            part = part[1:-1].replace("``", "`")
        cleaned.append(part.strip().lower())
    return ".".join(cleaned)


def validate_readonly_cypher(cypher: str) -> str:
    """Validate that a Cypher query is strictly read-only. Returns stripped query."""
    cleaned = cypher.strip()
    if not cleaned:
        raise CypherReadOnlyViolation("Cypher query cannot be empty.")

    # Preserve backticks during procedure scanning so CALL `apoc.cypher.doIt` is caught
    no_comments_or_strings = _COMMENT_OR_STRING_RE.sub(" ", cleaned)
    for proc_match in _PROCEDURE_CALL_RE.finditer(no_comments_or_strings):
        raw_proc = proc_match.group(1)
        proc_name = _normalize_procedure_name(raw_proc)
        if "`" in raw_proc or proc_name not in ALLOWED_READONLY_PROCEDURES:
            raise CypherReadOnlyViolation(
                f"Procedure call '{raw_proc}' is not in the read-only allowlist."
            )

    # Also reject any unexpected backtick-quoted token immediately after CALL
    if re.search(r"\bCALL\s+`", no_comments_or_strings, re.IGNORECASE):
        raise CypherReadOnlyViolation("Backtick-quoted procedure calls are forbidden.")

    for range_match in _LARGE_RANGE_RE.finditer(no_comments_or_strings):
        upper = abs(int(range_match.group(1)))
        if upper > MAX_RANGE_UPPER_BOUND:
            raise CypherReadOnlyViolation(
                f"range() upper bound {upper} exceeds read-only safety limit "
                f"({MAX_RANGE_UPPER_BOUND})."
            )

    # Strip backtick identifiers before keyword scanning so property names like `set` work
    sanitized = _BACKTICK_IDENT_RE.sub(" ", no_comments_or_strings)

    # Disallow chained statements (allow a single optional trailing semicolon)
    without_trailing_semi = sanitized.rstrip()
    if without_trailing_semi.endswith(";"):
        without_trailing_semi = without_trailing_semi[:-1]
    if ";" in without_trailing_semi:
        raise CypherReadOnlyViolation("Multiple Cypher statements separated by ';' are forbidden.")

    if match := _FORBIDDEN_KEYWORDS_RE.search(without_trailing_semi):
        raise CypherReadOnlyViolation(
            f"Write or administrative Cypher clause '{match.group(0).upper()}' is forbidden."
        )

    if not re.search(r"\bRETURN\b", without_trailing_semi, re.IGNORECASE):
        raise CypherReadOnlyViolation("Read-only Cypher queries must contain a RETURN clause.")

    return cleaned.rstrip(";").strip()


def _serialize_neo4j_value(value: Any) -> Any:
    """Convert Neo4j Node/Relationship/Path or temporal values into JSON-safe Python types."""
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, dict):
        return {str(k): _serialize_neo4j_value(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [_serialize_neo4j_value(v) for v in value]
    # Neo4j Node / Relationship duck-typing (works without hard coupling to internal classes)
    if hasattr(value, "labels") and hasattr(value, "items"):
        return {
            "labels": sorted(value.labels),
            "properties": {k: _serialize_neo4j_value(v) for k, v in value.items()},
        }
    if hasattr(value, "type") and hasattr(value, "items"):
        return {
            "type": value.type,
            "properties": {k: _serialize_neo4j_value(v) for k, v in value.items()},
        }
    return str(value)


async def run_readonly_cypher(
    params: CypherQueryInput,
    *,
    settings: MCPSettings | None = None,
    driver: Any | None = None,
) -> CypherQueryResponse:
    cfg = settings or get_settings()
    safe_query = validate_readonly_cypher(params.cypher)
    row_cap = min(params.max_rows, cfg.neo4j_max_rows)
    started = time.perf_counter()

    owns_driver = driver is None
    if owns_driver:
        if not cfg.neo4j_password:
            raise Neo4jConfigError("NEO4J_PASSWORD is not configured in .env")
        driver = AsyncGraphDatabase.driver(
            cfg.neo4j_uri,
            auth=(cfg.neo4j_user, cfg.neo4j_password),
        )

    try:
        query_obj = Query(safe_query, timeout=cfg.neo4j_query_timeout_seconds)
        records, _, _ = await driver.execute_query(
            query_obj,
            parameters_=params.parameters,
            routing_=RoutingControl.READ,
        )
        truncated = len(records) > row_cap
        rows = [
            {k: _serialize_neo4j_value(v) for k, v in dict(record).items()}
            for record in records[:row_cap]
        ]
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        return CypherQueryResponse(
            row_count=len(rows),
            truncated=truncated,
            latency_ms=elapsed_ms,
            rows=rows,
        )
    finally:
        if owns_driver and driver is not None:
            await driver.close()