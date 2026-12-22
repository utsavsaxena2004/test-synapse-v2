# syntax=docker/dockerfile:1

FROM python:3.12-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

COPY --from=ghcr.io/astral-sh/uv:0.6 /uv /uvx /bin/

WORKDIR /app

COPY pyproject.toml uv.lock ./
COPY src ./src
RUN uv sync --frozen --no-dev

FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH" \
    PORT=8003

RUN addgroup --system synapse && adduser --system --ingroup synapse synapse

WORKDIR /app

COPY --from=builder /app/.venv /app/.venv
COPY --from=builder --chown=synapse:synapse /app/src /app/src

USER synapse

EXPOSE 8003

CMD ["sh", "-c", "exec synapse-mcp --transport streamable-http --host 0.0.0.0 --port ${PORT:-8003}"]
