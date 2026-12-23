from __future__ import annotations

import asyncio
import hashlib
import json
import re
from typing import Any, Protocol
from urllib.parse import urlparse

import httpx2
import structlog
from mcp.client import streamable_http
from mcp.client.session import ClientSession

from app.agents.schemas import CandidateSource
from app.config import Settings, get_settings

logger = structlog.get_logger(__name__)

_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")


def _safe_http_url(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = raw.strip()
    parsed = urlparse(cleaned)
    if parsed.scheme in {"http", "https"} and parsed.netloc:
        return cleaned
    return None


def make_web_external_id(url: str) -> str:
    """Build a collision-resistant external_id fitting within String(255)."""
    if len(url) <= 240:
        return f"web:{url}"
    digest = hashlib.sha256(url.encode("utf-8")).hexdigest()[:12]
    return f"web:{url[:220]}#{digest}"


class MCPToolCaller(Protocol):
    """Minimal protocol for invoking MCP research tools (HTTP or test double)."""

    async def call_tool(self, tool_name: str, arguments: dict[str, Any]) -> dict[str, Any]: ...


def _normalize_title_key(title: str) -> str:
    return _NON_ALNUM_RE.sub("", title.lower()).strip()


def _extract_payload(call_result: Any) -> dict[str, Any]:
    """Normalize an MCP CallToolResult into a Python dict."""
    if getattr(call_result, "is_error", False) or getattr(call_result, "isError", False):
        content = getattr(call_result, "content", None) or []
        msg = getattr(content[0], "text", "Unknown MCP tool error") if content else "MCP tool error"
        raise RuntimeError(str(msg))

    structured = getattr(call_result, "structured_content", None) or getattr(
        call_result, "structuredContent", None
    )
    if isinstance(structured, dict):
        return structured

    for item in getattr(call_result, "content", None) or []:
        text = getattr(item, "text", None)
        if isinstance(text, str) and text.strip():
            parsed = json.loads(text)
            if isinstance(parsed, dict):
                return parsed
    return {}


class StreamableHTTPMCPCaller:
    """Connects to the standalone Synapse MCP server over Streamable HTTP."""

    def __init__(self, server_url: str, *, auth_token: str | None = None) -> None:
        self._server_url = server_url
        self._auth_token = (auth_token or "").strip() or None

    async def call_tool(self, tool_name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        headers = (
            {"Authorization": f"Bearer {self._auth_token}"}
            if self._auth_token
            else None
        )
        if headers:
            async with (
                httpx2.AsyncClient(headers=headers, timeout=60.0) as http_client,
                streamable_http.streamable_http_client(
                    self._server_url,
                    http_client=http_client,
                ) as streams,
            ):
                read_stream, write_stream = streams[0], streams[1]
                async with ClientSession(read_stream, write_stream) as session:
                    await session.initialize()
                    result = await session.call_tool(tool_name, arguments=arguments)
                    return _extract_payload(result)

        async with streamable_http.streamable_http_client(self._server_url) as streams:
            read_stream, write_stream = streams[0], streams[1]
            async with ClientSession(read_stream, write_stream) as session:
                await session.initialize()
                result = await session.call_tool(tool_name, arguments=arguments)
                return _extract_payload(result)


def _papers_from_payload(payload: dict[str, Any]) -> list[CandidateSource]:
    source_type = payload.get("source")
    if source_type not in {"arxiv", "semantic_scholar", "openalex"}:
        return []

    candidates: list[CandidateSource] = []
    for paper in payload.get("papers") or []:
        if not isinstance(paper, dict):
            continue
        source_id = str(paper.get("source_id") or "").strip()
        title = str(paper.get("title") or "").strip()
        raw_url = str(paper.get("url") or paper.get("pdf_url") or "").strip()
        safe_url = _safe_http_url(raw_url)
        safe_pdf_url = _safe_http_url(paper.get("pdf_url"))
        if not source_id or not title:
            continue
        if not safe_url:
            safe_url = f"https://synapse.local/{source_type}/{source_id}"

        candidates.append(
            CandidateSource(
                external_id=f"{source_type}:{source_id}",
                source_type=source_type,
                title=title,
                authors=[str(a) for a in (paper.get("authors") or []) if a],
                published_year=paper.get("published_year"),
                citation_count=paper.get("citation_count"),
                url=safe_url,
                pdf_url=safe_pdf_url,
                abstract=paper.get("abstract"),
            )
        )
    return candidates


def _web_results_from_payload(payload: dict[str, Any]) -> list[CandidateSource]:
    candidates: list[CandidateSource] = []
    for item in payload.get("results") or []:
        if not isinstance(item, dict):
            continue
        safe_url = _safe_http_url(str(item.get("url") or ""))
        if not safe_url:
            continue
        title = str(item.get("title") or safe_url).strip()
        candidates.append(
            CandidateSource(
                external_id=make_web_external_id(safe_url),
                source_type="web",
                title=title,
                authors=[],
                published_year=None,
                citation_count=None,
                url=safe_url,
                pdf_url=None,
                abstract=str(item.get("snippet") or "") or None,
            )
        )
    return candidates


def deduplicate_and_rank_sources(
    sources: list[CandidateSource],
    *,
    max_sources: int = 12,
) -> list[CandidateSource]:
    """Deduplicate sources across providers and prioritize PDF-bearing / high-citation papers."""
    seen_external: set[str] = set()
    seen_titles: set[str] = set()
    unique: list[CandidateSource] = []

    for src in sources:
        title_key = _normalize_title_key(src.title)
        if src.external_id in seen_external or (title_key and title_key in seen_titles):
            continue
        seen_external.add(src.external_id)
        if title_key:
            seen_titles.add(title_key)
        unique.append(src)

    def _rank_key(item: CandidateSource) -> tuple[int, int, int, int]:
        is_academic = 1 if item.source_type != "web" else 0
        has_pdf = 1 if item.pdf_url else 0
        citations = item.citation_count or 0
        year = item.published_year or 0
        return (is_academic, has_pdf, citations, year)

    unique.sort(key=_rank_key, reverse=True)
    return unique[:max_sources]


class MCPResearchClient:
    """Parallel fan-out client over Synapse's standalone MCP research tool server."""

    def __init__(
        self,
        *,
        settings: Settings | None = None,
        caller: MCPToolCaller | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._caller = caller or StreamableHTTPMCPCaller(
            self._settings.mcp_server_url,
            auth_token=self._settings.mcp_auth_token,
        )

    async def _safe_call(self, tool_name: str, arguments: dict[str, Any]) -> dict[str, Any] | None:
        try:
            return await self._caller.call_tool(tool_name, arguments)
        except Exception as exc:
            logger.warning(
                "mcp_tool_call_failed",
                tool_name=tool_name,
                query=arguments.get("query"),
                error=str(exc),
            )
            return None

    async def fan_out_search(
        self,
        *,
        academic_queries: list[str],
        web_queries: list[str] | None = None,
        year_from: int | None = None,
        per_tool_limit: int = 5,
        max_total_sources: int | None = None,
    ) -> list[CandidateSource]:
        """Execute ArXiv, Semantic Scholar, OpenAlex, and Web Search concurrently."""
        tasks: list[tuple[str, Any]] = []
        academic_tools = ("arxiv_search", "semantic_scholar_search", "openalex_search")

        for query in academic_queries:
            args: dict[str, Any] = {"query": query, "max_results": per_tool_limit}
            if year_from is not None:
                args["year_from"] = year_from
            for tool_name in academic_tools:
                tasks.append((tool_name, self._safe_call(tool_name, args)))

        for query in web_queries or []:
            tasks.append(
                (
                    "web_search",
                    self._safe_call("web_search", {"query": query, "max_results": per_tool_limit}),
                )
            )

        if not tasks:
            return []

        raw_results = await asyncio.gather(*(coro for _, coro in tasks))

        collected: list[CandidateSource] = []
        for (tool_name, _), payload in zip(tasks, raw_results, strict=True):
            if not payload:
                continue
            if tool_name == "web_search":
                collected.extend(_web_results_from_payload(payload))
            else:
                collected.extend(_papers_from_payload(payload))

        cap = max_total_sources or self._settings.max_papers_per_run
        return deduplicate_and_rank_sources(collected, max_sources=cap)