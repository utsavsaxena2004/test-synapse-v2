"use client";

import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileText,
  Info,
  Pencil,
  RotateCcw,
  Sparkles,
  XCircle,
} from "lucide-react";
import { useState } from "react";

import {
  CitationDrawer,
  type SelectedCitation,
} from "@/components/CitationDrawer";
import {
  buildSourceIndex,
  formatPercent,
  formatScore,
  formatUsd,
} from "@/lib/formatters";
import type { CitationRef, JobDetail } from "@/types/synapse";

interface ReportViewerProps {
  job: JobDetail;
  retrying?: boolean;
  onRetry?: () => void;
  onEditAndRerun?: () => void;
}

export function ReportViewer({
  job,
  retrying = false,
  onRetry,
  onEditAndRerun,
}: ReportViewerProps) {
  const [selectedCitation, setSelectedCitation] = useState<SelectedCitation | null>(
    null,
  );
  const report = job.final_report;
  const sourceIndex = buildSourceIndex(job.sources);

  function openCitation(citation: CitationRef) {
    setSelectedCitation({
      citation,
      source: sourceIndex.get(citation.external_id) ?? null,
      externalId: citation.external_id,
    });
  }

  function openExternalSource(externalId: string) {
    setSelectedCitation({
      citation: null,
      source: sourceIndex.get(externalId) ?? null,
      externalId,
    });
  }

  const verification = report?.citation_verification;
  const validCitations = verification?.valid_citations ?? 0;
  const totalCitationsChecked = verification?.total_citations_checked ?? 0;

  return (
    <section className="card">
      <div className="card-header">
        <h2 className="card-title">
          <FileText size={16} color="#10b981" />
          Research Dossier &amp; Citation Verification
        </h2>
        <span className={`badge badge-${job.status}`}>
          {job.status.replace("_", " ")}
        </span>
      </div>

      <div className="metrics-grid">
        <div className="metric-box">
          <div className="metric-label">Evidence Score</div>
          <div className="metric-value" style={{ color: "#22d3ee" }}>
            {formatScore(job.evidence_score ?? report?.evidence_score)}
          </div>
        </div>

        <div className="metric-box">
          <div className="metric-label">Citation Integrity</div>
          <div
            className="metric-value"
            style={{
              color: verification?.passed ? "#10b981" : "#f59e0b",
            }}
          >
            {report ? formatPercent(verification?.integrity_ratio) : "—"}
          </div>
          {report && (
            <div className="event-id" style={{ marginTop: 2 }}>
              {validCitations}/{totalCitationsChecked} verified
            </div>
          )}
        </div>

        <div className="metric-box">
          <div className="metric-label">Critic Loops</div>
          <div className="metric-value">{job.loop_count}</div>
        </div>

        <div className="metric-box">
          <div className="metric-label">Tokens / Est. Cost</div>
          <div className="metric-value" style={{ fontSize: 16 }}>
            {job.total_tokens.toLocaleString()} · {formatUsd(job.estimated_cost_usd)}
          </div>
        </div>
      </div>

      {job.error_message && (
        <div
          className="error-banner"
          style={{
            marginBottom: 16,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div>
            <strong>Job Error:</strong> {job.error_message}
          </div>
          {(onRetry || onEditAndRerun) && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {onRetry && (
                <button
                  type="button"
                  className="btn btn-amber"
                  style={{ padding: "6px 12px", fontSize: 12 }}
                  disabled={retrying}
                  onClick={onRetry}
                >
                  <RotateCcw size={13} />
                  {retrying ? "Starting Retry..." : "Retry Research"}
                </button>
              )}
              {onEditAndRerun && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={retrying}
                  onClick={onEditAndRerun}
                >
                  <Pencil size={12} />
                  Load into Form &amp; Edit
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {report ? (
        <>
          <div>
            <h3 className="section-heading">Executive Summary</h3>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.65 }}>
              {report.executive_summary}
            </p>
          </div>

          <div className="section-block">
            <h3 className="section-heading">
              Grounded Evidence Findings ({(report.findings ?? []).length})
            </h3>
            {(report.findings ?? []).map((finding, idx) => (
              <div key={idx} className="finding-card">
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: 12,
                    marginBottom: 8,
                  }}
                >
                  <div style={{ fontSize: 13.5, lineHeight: 1.55, flex: 1 }}>
                    {finding.claim}
                  </div>
                  {typeof finding.confidence === "number" && (
                    <span
                      className={`badge ${
                        finding.confidence >= 0.8
                          ? "badge-completed"
                          : finding.confidence >= 0.6
                            ? "badge-running"
                            : "badge-awaiting_review"
                      }`}
                      title="Model-estimated grounding confidence"
                    >
                      {formatPercent(finding.confidence)} conf
                    </span>
                  )}
                </div>

                {finding.limitations && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 6,
                      fontSize: 12,
                      color: "#fbbf24",
                      background: "rgba(245, 158, 11, 0.08)",
                      border: "1px solid rgba(245, 158, 11, 0.22)",
                      borderRadius: 8,
                      padding: "7px 10px",
                      marginBottom: 10,
                      lineHeight: 1.45,
                    }}
                  >
                    <Info size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      <strong>Limitation:</strong> {finding.limitations}
                    </span>
                  </div>
                )}

                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {(finding.citations ?? []).map((cit, cIdx) => {
                    const matchedSource = sourceIndex.get(cit.external_id);
                    return (
                      <button
                        key={`${cit.chunk_id}-${cIdx}`}
                        type="button"
                        className="citation-chip"
                        onClick={() => openCitation(cit)}
                        title={
                          matchedSource
                            ? `${matchedSource.title} — Click to inspect quote & provenance`
                            : `${cit.source_title} — Click to inspect quote & provenance`
                        }
                      >
                        [{cit.external_id || cit.chunk_id.slice(0, 8)}]
                        {cit.page_number ? ` p.${cit.page_number}` : ""}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {(report.hypotheses ?? []).length > 0 && (
            <div className="section-block">
              <h3 className="section-heading">
                <Sparkles size={13} style={{ verticalAlign: "middle", marginRight: 6 }} />
                Generated Scientific Hypotheses ({report.hypotheses.length})
              </h3>
              {report.hypotheses.map((hyp, idx) => (
                <div key={idx} className="finding-card">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      marginBottom: 6,
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{hyp.title}</div>
                    {typeof hyp.novelty_score === "number" && (
                      <span className="badge badge-running">
                        Novelty {hyp.novelty_score.toFixed(1)}/10
                      </span>
                    )}
                  </div>
                  <p style={{ margin: "0 0 6px", fontSize: 13, lineHeight: 1.5 }}>
                    {hyp.statement}
                  </p>
                  {hyp.rationale && (
                    <p className="muted" style={{ margin: "0 0 6px", fontSize: 12.5 }}>
                      <strong>Rationale:</strong> {hyp.rationale}
                    </p>
                  )}
                  {hyp.testable_prediction && (
                    <p className="muted" style={{ margin: "0 0 8px", fontSize: 12.5 }}>
                      <strong>Testable Prediction:</strong> {hyp.testable_prediction}
                    </p>
                  )}
                  {(hyp.supporting_external_ids ?? []).length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {(hyp.supporting_external_ids ?? []).map((extId) => (
                        <button
                          key={extId}
                          type="button"
                          className="citation-chip"
                          onClick={() => openExternalSource(extId)}
                        >
                          {extId}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {((report.contradictions_or_gaps ?? []).length > 0 ||
            (report.open_research_questions ?? []).length > 0) && (
            <div className="section-block">
              <h3 className="section-heading">Contradictions, Gaps &amp; Open Questions</h3>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
                {(report.contradictions_or_gaps ?? []).map((gap, idx) => (
                  <li key={`gap-${idx}`} style={{ marginBottom: 4 }}>
                    <AlertTriangle
                      size={12}
                      color="#f59e0b"
                      style={{ verticalAlign: "middle", marginRight: 6 }}
                    />
                    {gap}
                  </li>
                ))}
                {(report.open_research_questions ?? []).map((q, idx) => (
                  <li key={`q-${idx}`} style={{ marginBottom: 4 }}>
                    {q}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {report.critic_verdict && (
            <div className="section-block">
              <h3 className="section-heading">Critic Verdict &amp; Deterministic Gate</h3>
              <div className="finding-card" style={{ marginBottom: 0 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    marginBottom: 6,
                    flexWrap: "wrap",
                  }}
                >
                  {report.critic_verdict.passed ? (
                    <span className="badge badge-completed">
                      <CheckCircle2 size={11} /> Passed
                    </span>
                  ) : (
                    <span className="badge badge-awaiting_review">
                      <XCircle size={11} /> Below Threshold (Max Loops Reached)
                    </span>
                  )}
                  <span className="event-id">
                    Verified citations: {validCitations}/{totalCitationsChecked}
                  </span>
                  {typeof report.critic_verdict.citation_accuracy_score === "number" && (
                    <span className="event-id">
                      Citation accuracy:{" "}
                      {report.critic_verdict.citation_accuracy_score.toFixed(1)}/10
                    </span>
                  )}
                </div>
                <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
                  {report.critic_verdict.rationale}
                </p>
                {(report.critic_verdict.issues ?? []).length > 0 && (
                  <ul
                    style={{
                      margin: "10px 0 0",
                      paddingLeft: 18,
                      fontSize: 12,
                      color: "#cbd5e1",
                      lineHeight: 1.5,
                    }}
                  >
                    {(report.critic_verdict.issues ?? []).map((issue, idx) => (
                      <li key={idx}>
                        <strong>[{issue.severity.toUpperCase()}]</strong>{" "}
                        {issue.category.replace("_", " ")}: {issue.description}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          {job.status === "awaiting_review"
            ? "Approve candidate sources above to generate the verified research report."
            : "Final report will appear here once synthesis, theorizing, and citation verification finish."}
        </p>
      )}

      {job.sources.length > 0 && (
        <div className="section-block">
          <h3 className="section-heading">
            <BookOpen size={13} style={{ verticalAlign: "middle", marginRight: 6 }} />
            Discovered Sources ({job.sources.length})
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {job.sources.map((src) => {
              const isHighlighted =
                selectedCitation?.externalId === src.external_id;
              return (
                <div
                  key={src.id}
                  id={`source-${src.external_id}`}
                  className={`source-card ${
                    isHighlighted ? "source-card-highlighted" : ""
                  }`}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                        marginBottom: 4,
                      }}
                    >
                      <span
                        className={`badge ${
                          src.approved_by_user ? "badge-completed" : "badge-failed"
                        }`}
                      >
                        {src.approved_by_user ? "Approved" : "Excluded"}
                      </span>
                      <span className="badge badge-queued">{src.source_type}</span>
                      <span className="event-id">{src.external_id}</span>
                      {src.parsed_full_text && (
                        <span className="badge badge-running">PDF Parsed</span>
                      )}
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>
                      {src.title}
                    </div>
                    <div style={{ display: "flex", gap: 12, fontSize: 12 }}>
                      <a href={src.url} target="_blank" rel="noreferrer">
                        Paper <ExternalLink size={11} />
                      </a>
                      {src.pdf_url && (
                        <a href={src.pdf_url} target="_blank" rel="noreferrer">
                          PDF <ExternalLink size={11} />
                        </a>
                      )}
                      <button
                        type="button"
                        className="citation-chip"
                        onClick={() => openExternalSource(src.external_id)}
                      >
                        Details
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <CitationDrawer
        selected={selectedCitation}
        onClose={() => setSelectedCitation(null)}
      />
    </section>
  );
}