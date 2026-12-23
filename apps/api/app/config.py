from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolves to <repo_root>/.env even when running commands inside apps/api/
ROOT_ENV_FILE = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(ROOT_ENV_FILE), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application
    app_env: Literal["development", "staging", "production", "test"] = "development"
    log_level: str = "INFO"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # LLM Provider Keys (at least one required outside unit tests)
    gemini_api_key: str | None = None
    openai_api_key: str | None = None
    anthropic_api_key: str | None = None

    # Tiered Model Routing
    fast_model: str = "gemini-4-hydrogen"
    reasoning_model: str = "gemini-4-carbon"
    embedding_model: str = "gemini-embedding-2"
    embedding_dim: int = Field(default=768, ge=128, le=3072)

    # Search & Tools
    serper_api_key: str | None = None
    semantic_scholar_api_key: str | None = None
    mcp_server_url: str = "http://localhost:8003/mcp"
    mcp_auth_token: str | None = None

    # Databases & Cache
    database_url: str = (
        "postgresql+asyncpg://synapse:synapse_dev_password@localhost:5432/synapse"
    )
    redis_url: str = "redis://localhost:6379/0"

    # Neo4j (Optional)
    neo4j_enabled: bool = False
    neo4j_uri: str = "bolt://localhost:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = "synapse_dev_password"

    # Execution & Abuse Guardrails
    max_research_loops: int = Field(default=2, ge=0, le=5)
    max_papers_per_run: int = Field(default=8, ge=1, le=25)
    critic_pass_threshold: float = Field(default=7.5, ge=0.0, le=10.0)
    free_daily_job_limit: int = Field(default=3, ge=1, le=1000)
    free_daily_chat_limit: int = Field(default=20, ge=1, le=5000)
    byok_daily_job_limit: int = Field(default=30, ge=1, le=10000)
    byok_daily_chat_limit: int = Field(default=120, ge=1, le=10000)
    trust_proxy_headers: bool = False
    trusted_proxy_hops: int = Field(default=1, ge=1, le=10)
    max_concurrent_sse_streams: int = Field(default=10, ge=1, le=200)
    sse_max_duration_seconds: float = Field(default=1800.0, ge=10.0, le=7200.0)

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @model_validator(mode="after")
    def validate_llm_credentials(self) -> "Settings":
        placeholders = {
            "",
            "your-gemini-api-key-here",
            "your-openai-api-key-here",
            "your-anthropic-api-key-here",
        }
        keys = [
            (self.gemini_api_key or "").strip(),
            (self.openai_api_key or "").strip(),
            (self.anthropic_api_key or "").strip(),
        ]
        has_valid_key = any(k not in placeholders for k in keys)

        if self.app_env != "test" and not has_valid_key:
            raise ValueError(
                "At least one real LLM API key (GEMINI_API_KEY, OPENAI_API_KEY, or "
                "ANTHROPIC_API_KEY) must be set in .env or environment variables."
            )
        if self.app_env == "production" and "*" in self.cors_origins_list:
            raise ValueError(
                "CORS_ORIGINS cannot contain '*' in production when credentials are enabled."
            )
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
