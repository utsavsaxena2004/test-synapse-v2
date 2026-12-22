# syntax=docker/dockerfile:1

FROM python:3.12-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

COPY --from=ghcr.io/astral-sh/uv:0.6 /uv /uvx /bin/

WORKDIR /app

# Install dependencies from lockfile first for Docker layer caching
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH" \
    PORT=8000

RUN addgroup --system synapse && adduser --system --ingroup synapse synapse

WORKDIR /app

COPY --from=builder /app/.venv /app/.venv
COPY --chown=synapse:synapse alembic.ini ./
COPY --chown=synapse:synapse alembic ./alembic
COPY --chown=synapse:synapse app ./app

USER synapse

EXPOSE 8000

# Default command runs FastAPI gateway.
# For the ARQ worker service on Railway/Render/Compose, override CMD with:
#   arq app.worker.WorkerSettings
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
