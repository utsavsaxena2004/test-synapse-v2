# Synapse v2.1 — Autonomous Multi-Agent Scientific Research Engine

![Version](https://img.shields.io/badge/version-2.1.0-blue)
![Python](https://img.shields.io/badge/Python-3.12%2B-3776AB?logo=python&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

**AI & Agents**

![Gemini](https://img.shields.io/badge/Gemini_4-Hydrogen_%26_Carbon-8E75B2?logo=googlegemini&logoColor=white)
![PydanticAI](https://img.shields.io/badge/PydanticAI-2.x-E92063?logo=pydantic&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-StateGraph-1C3C3C?logo=langchain&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-Model_Context_Protocol-000000?logo=modelcontextprotocol&logoColor=white)
![IBM Docling](https://img.shields.io/badge/IBM_Docling-PDF_Parsing-052FAD?logo=ibm&logoColor=white)
![Hybrid RAG](https://img.shields.io/badge/Hybrid_RAG-Dense_%2B_Lexical_%2B_RRF-336791)

**Backend & Data**

![FastAPI](https://img.shields.io/badge/FastAPI-Async_API-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![pgvector](https://img.shields.io/badge/pgvector-HNSW-336791?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
![ARQ](https://img.shields.io/badge/ARQ-Background_Worker-5A4FCF)
![SSE](https://img.shields.io/badge/SSE-Live_Streaming-FF6F00)
![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy-ORM-D71F00?logo=sqlalchemy&logoColor=white)
![Alembic](https://img.shields.io/badge/Alembic-Migrations-6BA81E)

**Frontend**

![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)

**Data Sources**

![arXiv](https://img.shields.io/badge/arXiv-B31B1B?logo=arxiv&logoColor=white)
![Semantic Scholar](https://img.shields.io/badge/Semantic_Scholar-1857B6?logo=semanticscholar&logoColor=white)
![OpenAlex](https://img.shields.io/badge/OpenAlex-F36D24)

**Tooling & Testing**

![uv](https://img.shields.io/badge/uv-package_manager-DE5FE9?logo=uv&logoColor=white)
![Ruff](https://img.shields.io/badge/Ruff-linter-D7FF64?logo=ruff&logoColor=black)
![Pytest](https://img.shields.io/badge/Pytest-verified-0A9EDC?logo=pytest&logoColor=white)
![Node Test](https://img.shields.io/badge/tsx_--test-verified-339933?logo=nodedotjs&logoColor=white)

---

## Table of Contents

- [Overview](#overview)
- [Synapse v2.1 Features](#synapse-v21-features)
- [Architecture & Core Pipeline](#architecture--core-pipeline)
- [Tech Stack & Architecture Matrix](#tech-stack--architecture-matrix)
- [Repository Structure](#repository-structure)
- [Quick Start & Local Setup](#quick-start--local-setup)
- [Cloud Deployment Guide](#cloud-deployment-guide)
- [Running Tests & Quality Checks](#running-tests--quality-checks)
- [Security & Git Hygiene Notes](#security--git-hygiene-notes)

---

## Overview

**Synapse v2.1** is a full-stack autonomous multi-agent scientific research and synthesis workbench. It orchestrates academic literature discovery, optional full-text PDF parsing, hybrid vector + lexical retrieval, hypothesis formulation, deterministic citation auditing, and adversarial self-correction.

### Moving Beyond Single-Shot Prompting

Traditional LLM search wrappers run single-shot prompts over truncated snippets, leading to fabricated citations and weak technical depth. Synapse structures academic synthesis around:

1. **Targeted Query Planning:** Decomposes research questions into non-overlapping academic and web queries.
2. **Optional Human-in-the-Loop (HITL) Curation:** Pauses at `awaiting_review` so users inspect abstracts/metadata and exclude noisy sources before indexing.
3. **Opt-In Full-Text PDF Parsing:** Uses **IBM Docling** when `allow_pdf_ingestion=true` (defaults to `false` with abstract fallback for low-RAM safety).
4. **Hybrid Dense + Lexical RAG:** Stores chunks in PostgreSQL with `pgvector` HNSW cosine search and `tsvector` GIN full-text search fused via **Reciprocal Rank Fusion (RRF)**. Falls back cleanly to lexical-only retrieval if no Google embedding key is configured.
5. **Deterministic Citation Verification:** Pure-Python checks verify every cited `chunk_id`, `external_id` pairing, uncited finding count, and hypothesis `supporting_external_ids` against retrieved PostgreSQL chunks.
6. **Adversarial Critique & Self-Correction:** A reasoning-tier Critic scores evidence quality, is deterministically overridden if citations fail, and schedules targeted follow-up searches up to `max_loops`.

---

## Synapse v2.1 Features

- **Citation Provenance & Interactive Drawer:** Frontend schemas align with `CitationVerificationReport` (`valid_citations / total_citations_checked`), surfacing finding confidence scores, limitations callouts, and a slide-over `CitationDrawer` with verbatim supporting quotes, section/page metadata, copyable chunk IDs, and validated `http`/`https` Paper/PDF links.
- **Tailwind CSS v4 Scientific Workbench:** Obsidian UI (`Inter` + `JetBrains Mono`), 6-stage horizontal pipeline stepper, collapsible **Engine Telemetry** (collapsed by default across all statuses), collapsible **Advanced Settings**, searchable **HITL Source Triage Board**, and 3 pre-loaded verified sample dossiers.
- **One-Click Exports:** Export dossiers as **Markdown (`.md`)**, Overleaf-ready **BibTeX (`.bib`)** (full escaping of `\ { } & % _ # $ ^ ~`, URL escaping, base-26 collision suffixes), formula-injection-safe **Comparison Matrix CSV**, or print-ready **PDF** via `@media print` stylesheets.
- **Public Shareable Report Links (`/report/[id]`):** Toggle completed reports public via `PATCH /api/v1/jobs/{job_id}/visibility` (`409` on incomplete jobs); `GET /api/v1/public/reports/{job_id}` uniformly returns `404` for private, incomplete, or missing IDs.
- **Structured Paper Comparison Matrix:** Summarizer outputs cross-paper rows (`methodology`, `datasets_or_benchmarks`, `key_results`, `limitations`) shown in a dedicated **Comparison Matrix** tab with CSV export.
- **Chat with This Dossier:** Grounded follow-up Q&A (`GET`/`POST /api/v1/jobs/{job_id}/chat`) powered by `HybridRetriever` over approved chunks, deterministic citation filtering, persisted `grounded` flags, unverified-citation warnings, token cost accounting, and daily rate limits.
- **Fail-Closed Session Scoping, Rate Limiting & BYOK:** `X-Synapse-Session-Id` is strictly validated (`422` when malformed) and enforced fail-closed (`404` on missing/mismatched owner). Atomic Redis Lua rate limiters enforce dual IP + session daily quotas on jobs and chat (`429` + exposed `Retry-After`, `503` on Redis outage). Users can bring their own **Gemini / OpenAI / Anthropic** key (`sessionStorage` by default, optional `localStorage` opt-in); HITL resumes enforce `requires_byok` (`402` if omitted).
- **Hardened MCP & PDF Ingestion:** Production Compose keeps `mcp-research-tools` strictly internal; external deployments require `MCP_AUTH_TOKEN` bearer authentication. PDF downloads validate `http`/`https` schemes, block private/loopback/link-local IPs, and re-validate every redirect hop.

---

## Architecture & Core Pipeline

### Tiered Multi-Agent Reasoning (PydanticAI 2.x)

- **Fast Tier** (`gemini-4-hydrogen` default): Research Planner, Evidence Synthesizer, and Dossier Chat assistant.
- **Reasoning Tier** (`gemini-4-carbon` default): Scientific Theorist and Adversarial Critic.
- **Resilience:** Calls are wrapped in `tenacity` exponential-backoff retries (`429`, `500`, `502`, `503`, `504`, `TimeoutError`) with a 60-second `asyncio.wait_for()` timeout and structlog/error secret redaction.

### Orchestration (LangGraph + Restart-Safe HITL)

The workflow runs as a cyclic LangGraph `StateGraph`:
`START -> plan_research -> fetch_sources -> [optional HITL interrupt] -> ingest_and_retrieve -> synthesize_evidence -> generate_hypotheses -> verify_and_critique -> (prepare_refinement -> fetch_sources | finalize_report -> END)`.

LangGraph executes with an in-memory `MemorySaver` checkpointer (`worker.py`), paired with restart-safe PostgreSQL rehydration (`_hitl_snapshot` stored in `research_jobs.config_json` plus persisted `sources` rows) so paused HITL jobs survive worker restarts cleanly.

### Standalone MCP Research Tool Server

`packages/mcp-research-tools` exposes Streamable HTTP tools (`arxiv_search`, `semantic_scholar_search`, `openalex_search`, `web_search`, and optional `neo4j_readonly_query`) on port `8003` with Redis caching and optional `Bearer` token authentication (`MCP_AUTH_TOKEN`).

### Hybrid RAG & Optional PDF Parsing

- **Default Safe Mode:** `allow_pdf_ingestion` defaults to `false` across UI, API, workflow, and worker, indexing source abstracts cleanly without heavy Docling memory usage.
- **Opt-In Docling PDF Mode:** When enabled, SSRF-hardened downloads feed IBM Docling for structured section/page chunking with automatic abstract fallback on error.
- **Embeddings:** Per-job `GeminiEmbeddingService` wraps each chunk in its own `types.Content` object for `gemini-embedding-2` (768 dims). Google BYOK keys are passed directly to embeddings; when neither a host `GEMINI_API_KEY` nor a Google BYOK key is set, ingestion and retrieval automatically fall back to PostgreSQL lexical `tsvector` search.

### Deterministic Citation Verification

`app/agents/verification.py` audits generated synthesis and hypotheses directly against retrieved `RetrievedChunk` rows from PostgreSQL:

- Verifies every cited `chunk_id` exists in the retrieved chunk set.
- Verifies each citation's `external_id` matches the owning chunk's `external_id`.
- Counts uncited findings and checks hypothesis `supporting_external_ids` against valid retrieved source IDs.
- Overrides the LLM Critic to `passed=False` whenever citation integrity fails or `evidence_score < threshold`.

### System Architecture Diagram

```text
+----------------------------------------------------------------------+
|                          NEXT.JS 15 WORKBENCH                        |
|      (Sample Dossiers, HITL Board, Matrix, Dossier Chat, Exports)    |
+-----------------------------------+----------------------------------+
                                    |  HTTP / SSE (Port 3000 -> 8000)
                                    v
+----------------------------------------------------------------------+
|                            FASTAPI GATEWAY                           |
|   (Session Guard, Dual Redis Quotas, BYOK Staging, SSE Streaming)    |
+-----------------------------------+----------------------------------+
                                    |
                                    v
+----------------------------------------------------------------------+
|                          ARQ BACKGROUND WORKER                       |
|  LangGraph StateGraph (MemorySaver + Postgres HITL Rehydration)      |
|  Plan -> MCP Search -> [HITL Pause] -> RAG -> Synthesize ->          |
|  Theorize -> Verify & Critic -> (Refine Loop | Finalize Report)      |
+-----------+-----------------------+-----------------------+----------+
            |                       |                       |
            v                       v                       v
+-----------------------+ +-------------------+ +----------------------+
| REDIS 7               | | POSTGRESQL 16     | | MCP RESEARCH TOOLS   |
| (ARQ Queue, Streams,  | | (pgvector HNSW,   | | (Internal Port 8003, |
|  Lua Quotas, BYOK TTL)| |  tsvector GIN)    | |  ArXiv/S2/OA/Web)    |
+-----------------------+ +-------------------+ +----------------------+
```

---

## Tech Stack & Architecture Matrix

| Layer | Technology | Role / Notes |
| --- | --- | --- |
| **Orchestration** | LangGraph | Cyclic `StateGraph` with `MemorySaver` + Postgres `_hitl_snapshot` rehydration. |
| **Agent Framework** | PydanticAI 2.x | Structured outputs with isolated per-job BYOK provider instances. |
| **Tool Protocol** | MCP Python SDK (v2) | Standalone Streamable HTTP server with optional `MCP_AUTH_TOKEN` bearer guard. |
| **LLM & Embeddings** | Gemini 4 + `gemini-embedding-2` | Supports OpenAI/Anthropic for LLMs; Google key required for dense embeddings (lexical fallback otherwise). |
| **Document Processing** | IBM Docling | Opt-in (`allow_pdf_ingestion=true`) layout-aware PDF parser with SSRF guards and abstract fallback. |
| **Database & Search** | PostgreSQL 16 + `pgvector` + `tsvector` | Hybrid HNSW cosine + GIN lexical search fused with RRF. |
| **Async & Streaming** | Redis 7 + ARQ + Redis Streams | Job queue, atomic Lua rate limiters, ephemeral BYOK handoff, durable SSE replay. |
| **Backend API** | FastAPI | Non-blocking API, fail-closed owner checks, CORS exposing `Retry-After`. |
| **Frontend UI** | Next.js 15 + React 19 + Tailwind v4 | Standalone Docker build, interactive `CitationDrawer`, exports, `/report/[id]`. |
| **Tooling & Test** | uv + Ruff + Pytest + `tsx --test` | Python & TypeScript lint, typecheck, unit, and live-infra integration tests. |

---

## Repository Structure

```text
Synapse/
├── apps/
│   ├── api/                        # FastAPI gateway, ARQ worker & LangGraph engine
│   │   ├── alembic/
│   │   │   └── versions/           # 0001_initial_schema.py, 0002_v21_product_features.py
│   │   ├── app/
│   │   │   ├── agents/             # factory.py, schemas.py, verification.py
│   │   │   ├── api/
│   │   │   │   ├── routes/         # jobs.py, chat.py
│   │   │   │   └── schemas.py      # Request/response Pydantic models
│   │   │   ├── db/                 # models.py, session.py
│   │   │   ├── graph/              # state.py, workflow.py
│   │   │   ├── rag/                # embeddings.py, ingestion.py, retriever.py, schemas.py, store.py
│   │   │   ├── services/           # event_bus.py, mcp_client.py, rate_limit.py
│   │   │   ├── config.py
│   │   │   ├── logging_config.py   # structlog setup + secret redactor
│   │   │   ├── main.py             # FastAPI entrypoint
│   │   │   └── worker.py           # ARQ worker + HITL rehydration
│   │   ├── tests/                  # Pytest unit & live Postgres/Redis integration tests
│   │   ├── Dockerfile
│   │   └── pyproject.toml
│   └── web/                        # Next.js 15 + React 19 + Tailwind v4 workbench
│       ├── src/
│       │   ├── app/                # layout.tsx, globals.css, page.tsx, report/[id]/page.tsx
│       │   ├── components/         # SynapseWorkbench, JobLauncher, HitlApprovalPanel,
│       │   │                       # LiveEventTimeline, ReportViewer, CitationDrawer,
│       │   │                       # ComparisonMatrixTable, DossierChatPanel,
│       │   │                       # ByokSettingsModal, PublicReportView, StatusBadge
│       │   ├── hooks/              # useJobStream.ts (+ tests)
│       │   ├── lib/                # api.ts, cn.ts, exampleReports.ts, exporters.ts,
│       │   │                       # formatters.ts, session.ts (+ tests)
│       │   └── types/              # synapse.ts
│       ├── Dockerfile              # Multi-stage Next.js standalone build
│       ├── next.config.ts
│       └── package.json
├── packages/
│   └── mcp-research-tools/         # Standalone MCP research server
│       ├── src/mcp_research_tools/ # server.py, config.py, cache.py, schemas.py, tools/
│       ├── tests/                  # Pytest unit & live-Redis cache tests
│       ├── Dockerfile
│       └── pyproject.toml
├── infra/
│   ├── docker-compose.yml          # Local dev Postgres (pgvector) + Redis
│   └── docker-compose.prod.yml     # Self-hosted full stack (internal-only MCP + migrate service)
├── .env.example
├── .env.production.example
├── .gitignore
└── README.md
```

---

## Quick Start & Local Setup

### Prerequisites

- **Python:** 3.12+
- **Package Manager:** [`uv`](https://docs.astral.sh/uv/)
- **Node.js:** 20+
- **Docker:** Docker Desktop / Engine (for local Postgres + `pgvector` and Redis)
- **LLM API Key:** `GEMINI_API_KEY` recommended (required for dense `pgvector` embeddings; `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` also work with lexical-only RAG fallback)

### Step 1: Environment & Local Infrastructure

```bash
git clone https://github.com/utsavsaxena2004/Synapse.git
cd Synapse
cp .env.example .env
```

Edit `.env` with your local configuration (matching `infra/docker-compose.yml`):

```env
GEMINI_API_KEY=your_actual_gemini_api_key_here
DATABASE_URL=postgresql+asyncpg://synapse:synapse_dev_password@localhost:5432/synapse
REDIS_URL=redis://localhost:6379/0
MCP_SERVER_URL=http://localhost:8003/mcp
```

Start PostgreSQL (`pgvector`) and Redis:

```bash
docker compose -f infra/docker-compose.yml up -d
```

### Step 2: Install Dependencies & Run Migrations

```bash
cd apps/api
uv sync
uv run alembic upgrade head
```

*(Optional)* Pre-cache IBM Docling models if you plan to toggle full-text PDF parsing on:

```bash
uv run docling-tools models download
```

### Step 3: Launch Services

Run each service in a separate terminal from the repository root:

**Terminal 1 — MCP Tool Server (Port 8003)**

```bash
cd packages/mcp-research-tools
uv run synapse-mcp --transport streamable-http --host 127.0.0.1 --port 8003
```

**Terminal 2 — ARQ Background Worker**

```bash
cd apps/api
uv run arq app.worker.WorkerSettings
```

**Terminal 3 — FastAPI Gateway (Port 8000)**

```bash
cd apps/api
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

**Terminal 4 — Next.js Workbench (Port 3000)**

```bash
cd apps/web
npm install
npm run dev
```

### Step 4: Run a Research Mission

1. Open <http://localhost:3000>.
2. Explore a pre-loaded sample dossier immediately, or enter a research question.
3. Optionally toggle **Pause for HITL source review**, or expand **Advanced Settings** to adjust loops, paper count, Critic gate, or **Docling full-text PDF parsing (high RAM)**.
4. Click **Launch Research**.

---

## Cloud Deployment Guide

### Option A: Managed Cloud Stack (Vercel + Neon + Upstash + Railway/Render)

1. **PostgreSQL + `pgvector` (Neon or Supabase):**
   - Create a Postgres 16 database and enable `pgvector`: `CREATE EXTENSION IF NOT EXISTS vector;`
   - Copy the async SQLAlchemy DSN: `postgresql+asyncpg://USER:PASS@HOST/DB?ssl=require`
2. **Redis 7 (Upstash Redis):**
   - Provision Redis and copy the TLS URL (`rediss://...`).
3. **Standalone MCP Tool Server (Railway or Render):**
   - Root directory: `packages/mcp-research-tools` (`packages/mcp-research-tools/Dockerfile`)
   - **Security:** If exposed over a public URL across cloud hosts, set a strong random `MCP_AUTH_TOKEN` on the MCP server, API, and worker (otherwise keep it strictly on a private network).
   - If Neo4j is enabled, use a dedicated read-only Neo4j database user.
   - Env vars: `REDIS_URL`, `MCP_AUTH_TOKEN`, optional `SERPER_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY`.
   - Public URL (if cross-host): `https://mcp.synapse.example.com/mcp`.
4. **FastAPI Gateway Service (Railway or Render):**
   - Root directory: `apps/api` (`apps/api/Dockerfile`)
   - Release / migration command (run once per release, not inside horizontally scaled web replicas): `alembic upgrade head`
   - Env vars: see `.env.production.example` (`APP_ENV=production`, `DATABASE_URL`, `REDIS_URL`, `MCP_SERVER_URL`, `MCP_AUTH_TOKEN`, `CORS_ORIGINS`, `TRUST_PROXY_HEADERS=true` when behind a trusted proxy, `FREE_DAILY_JOB_LIMIT`, `FREE_DAILY_CHAT_LIMIT`, and LLM keys — set `GEMINI_API_KEY` for dense `pgvector` embeddings; without it, Synapse falls back to lexical-only retrieval).
   - Healthcheck path: `/health`.
5. **ARQ Background Worker Service (Railway or Render):**
   - Same image/env vars as API; override start command to `arq app.worker.WorkerSettings`.
6. **Next.js Workbench (Vercel):**
   - Root directory: `apps/web`
   - Set `NEXT_PUBLIC_API_BASE_URL=https://<your-api-host>` at build time so SSE connects directly to FastAPI without serverless proxy buffering.

### Option B: Self-Hosted Docker Compose

`infra/docker-compose.prod.yml` keeps `mcp-research-tools` strictly on the internal Docker network (not published to host ports) and runs Alembic via a dedicated one-shot `migrate` service before `api` and `worker` start:

```bash
cp .env.production.example .env.production
# Set a URL-safe POSTGRES_PASSWORD (avoid raw @ : / # %), NEXT_PUBLIC_API_BASE_URL, and LLM keys.
docker compose -f infra/docker-compose.prod.yml --env-file .env.production up -d --build
```

---

## Running Tests & Quality Checks

### Backend Verification (Python Suite)

```bash
# FastAPI + Worker + RAG + v2.1 security & API tests (Postgres + Redis for live integration tests)
cd apps/api
APP_ENV=test uv run alembic upgrade head
APP_ENV=test uv run pytest -v
uv run ruff check .

# Standalone MCP server tests
cd ../../packages/mcp-research-tools
uv run pytest -v
```

### Frontend Verification (TypeScript Suite)

```bash
cd apps/web
npm run typecheck
npm test
npm run build
```

---

## Security & Git Hygiene Notes

- **Secrets & Environment Files:** Never commit `.env` or `.env.production`. Copy templates from `.env.example` or `.env.production.example`.
- **Owner Isolation:** `X-Synapse-Session-Id` is a lightweight anonymous isolation header enforced fail-closed (`404` on missing or mismatched owners). Deployments requiring strong multi-tenant confidentiality should replace it with server-signed `HttpOnly` session cookies or authenticated user tokens.
- **BYOK Isolation:** User-supplied API keys (`X-Synapse-LLM-Key`) stay in browser `sessionStorage` by default (optional `localStorage` opt-in). Research jobs and HITL resumes pass keys via short-TTL delete-on-read Redis entries (`synapse:byok:{job_id}`); dossier chat sends the key directly in the HTTPS header per request. Keys are instantiated per job without mutating `os.environ`, redacted from error logs/messages, and never stored in PostgreSQL.
- **MCP & Neo4j Hardening:** Never expose `mcp-research-tools` publicly without `MCP_AUTH_TOKEN`. When enabling Neo4j, configure a dedicated read-only Neo4j database user.
- **Credential Rotation:** Rotate any accidentally exposed API key immediately.
