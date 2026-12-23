from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.db.models import JobStatus, SourceType
from app.services.event_bus import StreamEvent


class CreateJobRequest(BaseModel):
    topic: str = Field(..., min_length=3, max_length=1000)
    max_loops: int | None = Field(default=None, ge=0, le=5)
    max_papers_per_run: int | None = Field(default=None, ge=1, le=25)
    critic_pass_threshold: float | None = Field(default=None, ge=0.0, le=10.0)
    enable_hitl_review: bool = False
    allow_pdf_ingestion: bool = False

    @field_validator("topic")
    @classmethod
    def validate_topic(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("topic must contain at least 3 non-whitespace characters.")
        return cleaned


class SourceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    external_id: str
    source_type: SourceType
    title: str
    authors: list[str]
    published_year: int | None
    citation_count: int | None
    url: str
    pdf_url: str | None
    abstract: str | None
    parsed_full_text: bool
    approved_by_user: bool
    created_at: datetime


class JobCreateResponse(BaseModel):
    id: uuid.UUID
    topic: str
    status: JobStatus
    stream_url: str
    created_at: datetime


class JobSummaryResponse(BaseModel):
    id: uuid.UUID
    topic: str
    status: JobStatus
    config: dict[str, Any] = Field(default_factory=dict)
    loop_count: int
    evidence_score: float | None
    total_tokens: int
    estimated_cost_usd: Decimal
    error_message: str | None
    is_public: bool = False
    created_at: datetime
    updated_at: datetime


class JobDetailResponse(JobSummaryResponse):
    final_report: dict[str, Any] | None = None
    sources: list[SourceResponse] = Field(default_factory=list)


class UpdateJobVisibilityRequest(BaseModel):
    is_public: bool


class JobVisibilityResponse(BaseModel):
    job_id: uuid.UUID
    is_public: bool
    public_url: str | None = None


class JobListResponse(BaseModel):
    items: list[JobSummaryResponse]
    total: int
    limit: int
    offset: int


class ApproveSourcesRequest(BaseModel):
    approved_external_ids: list[str] = Field(..., min_length=1)

    @field_validator("approved_external_ids")
    @classmethod
    def normalize_ids(cls, values: list[str]) -> list[str]:
        cleaned = list(dict.fromkeys(v.strip() for v in values if v and v.strip()))
        if not cleaned:
            raise ValueError("At least one non-empty external_id must be approved.")
        return cleaned


class ApproveSourcesResponse(BaseModel):
    job_id: uuid.UUID
    status: JobStatus
    approved_external_ids: list[str]
    rejected_count: int
    stream_url: str


class JobEventListResponse(BaseModel):
    job_id: uuid.UUID
    events: list[StreamEvent]


class ChatMessageRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=2000)

    @field_validator("question")
    @classmethod
    def strip_question(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("question must contain at least 2 non-whitespace characters.")
        return cleaned


class ChatMessageResponse(BaseModel):
    id: uuid.UUID
    job_id: uuid.UUID
    role: str
    content: str
    citations: list[dict[str, Any]] = Field(default_factory=list)
    grounded: bool = True
    created_at: datetime


class ChatHistoryResponse(BaseModel):
    job_id: uuid.UUID
    messages: list[ChatMessageResponse] = Field(default_factory=list)


class ChatTurnResponse(BaseModel):
    user_message: ChatMessageResponse
    assistant_message: ChatMessageResponse
    grounded: bool


class QuotaResponse(BaseModel):
    used: int
    remaining: int
    limit: int
    reset_in_seconds: int