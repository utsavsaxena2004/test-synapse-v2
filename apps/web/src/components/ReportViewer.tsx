"use client";

import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileDown,
  FileText,
  Globe,
  Info,
  Link2,
  MessageSquare,
  Pencil,
  Printer,
  RotateCcw,
  Share2,
  Sparkles,
  Table2,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import {
  CitationDrawer,
  type SelectedCitation,
} from "@/components/CitationDrawer";
import { ComparisonMatrixTable } from "@/components/ComparisonMatrixTable";
import { DossierChatPanel } from "@/components/DossierChatPanel";
import { StatusBadge } from "@/components/StatusBadge";
import { toggleJobVisibility } from "@/lib/api";
import { cn } from "@/lib/cn";
import {
  downloadTextFile,
  generateBibTeX,
  generateMarkdownReport,
  slugifyFilename,
} from "@/lib/exporters";
import {
  buildSourceIndex,
  formatPercent,
  formatScore,
  formatUsd,
  safeHttpUrl,
} from "@/lib/formatters";
import type { CitationRef, JobDetail } from "@/types/synapse";

type ReportTab = "dossier" | "matrix" | "sources" | "chat";

interface ReportViewerProps {
  job: JobDetail;
  isSample?: boolean;
  readOnlyPublic?: boolean;
  retrying?: boolean;
  onRetry?: () => void;
  onEditAndRerun?: () => void;
  onVisibilityChange?: (isPublic: boolean) => void;
}

export function ReportViewer({
  job,
  isSample = false,
  readOnlyPublic = false,
  retrying = false,
  onRetry,
  onEditAndRerun,
  onVisibilityChange,
}: ReportViewerProps) {
  const [activeTab, setActiveTab] = useState<ReportTab>("dossier");
  const [selectedCitation, setSelectedCitation] = useState<SelectedCitation | null>(
    null,
  );
  const [shareBusy, setShareBusy] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const copyLinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setActiveTab("dossier");
    setSelectedCitation(null);
    setShareError(null);
  }, [job.id]);

  useEffect(() => {
    return () => {
      if (copyLinkTimerRef.current !== null) {
        clearTimeout(copyLinkTimerRef.current);
      }
    };
  }, []);

  const report = job.final_report;
  const sourceIndex = buildSourceIndex(job.sources);
  const isPublic = Boolean(job.is_public);
  const matrixRows = report?.comparison_matrix ?? [];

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

  function handleExportMarkdown() {
    const slug = slugifyFilename(job.topic);
    const md = generateMarkdownReport(job);
    downloadTextFile(`${slug}.md`, md, "text/markdown;charset=utf-8");
  }

  function handleExportBibTeX() {
    const slug = slugifyFilename(job.topic);
    const bib = generateBibTeX(job.sources);
    downloadTextFile(`${slug}.bib`, bib, "application/x-bibtex;charset=utf-8");
  }

  function handlePrint() {
    window.print();
  }

  async function handleCopyShareLink(path?: string) {
    const rel = path ?? `/report/${encodeURIComponent(job.id)}`;
    const absoluteUrl =
      typeof window !== "undefined" ? `${window.location.origin}${rel}` : rel;
    try {
      await navigator.clipboard.writeText(absoluteUrl);
      setCopiedLink(true);
      if (copyLinkTimerRef.current !== null) {
        clearTimeout(copyLinkTimerRef.current);
      }
      copyLinkTimerRef.current = setTimeout(() => {
        copyLinkTimerRef.current = null;
        setCopiedLink(false);
      }, 2000);
    } catch {
      setShareError(`Copy this URL: ${absoluteUrl}`);
    }
  }

  async function handleToggleShare() {
    if (shareBusy || isSample || readOnlyPublic) return;
    setShareBusy(true);
    setShareError(null);
    try {
      const next = !isPublic;
      const res = await toggleJobVisibility(job.id, next);
      onVisibilityChange?.(res.is_public);
      if (res.is_public && res.public_url) {
        await handleCopyShareLink(res.public_url);
      }
    } catch (err) {
      setShareError(
        err instanceof Error ? err.message : "Could not update report visibility.",
      );
    } finally {
      setShareBusy(false);
    }
  }

  const tabs: Array<{ id: ReportTab; label: string; icon: typeof FileText; count?: number }> = [
    { id: "dossier", label: "Executive Dossier", icon: FileText },
    {
      id: "matrix",
      label: "Comparison Matrix",
      icon: Table2,
      count: matrixRows.length > 0 ? matrixRows.length : undefined,
    },
    { id: "sources", label: "Sources", icon: BookOpen, count: job.sources.length },
  ];

  if (!readOnlyPublic && !isSample && job.status === "completed") {
    tabs.push({ id: "chat", label: "Ask Dossier", icon: MessageSquare });
  }

  return (
    <section className="rounded-2xl border border-slate-800/80 bg-[#0f1520] p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Research Dossier &amp; Citation Audit
          </h2>
          {isSample && (
            <span className="rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-300">
              Sample Dossier
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(report || job.sources.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 print:hidden">
              {!readOnlyPublic && job.status === "completed" && !isSample && (
                <button
                  type="button"
                  disabled={shareBusy}
                  onClick={() => void handleToggleShare()}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50",
                    isPublic
                      ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20"
                      : "border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-600 hover:bg-slate-800",
                  )}
                >
                  {isPublic ? (
                    <Globe className="h-3.5 w-3.5" />
                  ) : (
                    <Share2 className="h-3.5 w-3.5 text-cyan-400" />
                  )}
                  {shareBusy
                    ? "Updating..."
                    : isPublic
                      ? "Public Link On"
                      : "Share Report"}
                </button>
              )}
              {!readOnlyPublic &&
                job.status === "completed" &&
                (isPublic || isSample) && (
                  <button
                    type="button"
                    onClick={() => void handleCopyShareLink()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                  >
                    {copiedLink ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5 text-cyan-400" />
                    )}
                    {copiedLink ? "Link Copied" : "Copy Link"}
                  </button>
                )}
              {report && (
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                >
                  <FileDown className="h-3.5 w-3.5 text-cyan-400" />
                  Markdown (.md)
                </button>
              )}
              {job.sources.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportBibTeX}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-400" />
                  BibTeX (.bib)
                </button>
              )}
              {report && (
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5 text-slate-300" />
                  Print / PDF
                </button>
              )}
            </div>
          )}
          <StatusBadge status={job.status} />
        </div>
      </div>

      {shareError && (
        <div className="mb-4 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 print:hidden">
          {shareError}
        </div>
      )}

      {/* Metrics Strip */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/65 p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Evidence Score
          </div>
          <div className="mt-1 font-mono text-xl font-semibold text-cyan-300">
            {formatScore(job.evidence_score ?? report?.evidence_score)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-slate-950/65 p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Citation Integrity
          </div>
          <div
            className={cn(
              "mt-1 font-mono text-xl font-semibold",
              verification?.passed ? "text-emerald-400" : "text-amber-400",
            )}
          >
            {report ? formatPercent(verification?.integrity_ratio) : "—"}
          </div>
          {report && (
            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
              {validCitations}/{totalCitationsChecked} verified
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-slate-950/65 p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Critic Loops
          </div>
          <div className="mt-1 font-mono text-xl font-semibold text-slate-100">
            {job.loop_count}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-slate-950/65 p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Tokens · Est. Cost
          </div>
          <div className="mt-1.5 font-mono text-sm font-semibold text-slate-100 sm:text-base">
            {job.total_tokens.toLocaleString()}{" "}
            <span className="text-slate-500">·</span>{" "}
            <span className="text-slate-300">
              {formatUsd(job.estimated_cost_usd)}
            </span>
          </div>
        </div>
      </div>

      {job.error_message && (
        <div className="mb-5 flex flex-col gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200">
          <div>
            <strong className="font-semibold">Job Error:</strong> {job.error_message}
          </div>
          {(onRetry || onEditAndRerun) && (
            <div className="flex flex-wrap gap-2">
              {onRetry && (
                <button
                  type="button"
                  disabled={retrying}
                  onClick={onRetry}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {retrying ? "Starting Retry..." : "Retry Research"}
                </button>
              )}
              {onEditAndRerun && (
                <button
                  type="button"
                  disabled={retrying}
                  onClick={onEditAndRerun}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                >
                  <Pencil className="h-3 w-3" />
                  Load into Form &amp; Edit
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Report views"
        className="mb-6 flex flex-wrap gap-1.5 border-b border-slate-800/80 pb-3 print:hidden"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition",
                isActive
                  ? "border-cyan-500/45 bg-cyan-500/12 text-cyan-200"
                  : "border-transparent text-slate-400 hover:bg-slate-900 hover:text-slate-200",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
              {typeof tab.count === "number" && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 font-mono text-[10px]",
                    isActive
                      ? "bg-cyan-500/20 text-cyan-200"
                      : "bg-slate-800 text-slate-400",
                  )}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content: Executive Dossier */}
      <div className={activeTab === "dossier" ? "block" : "hidden print:block"}>
        <>
          {report ? (
            <div className="space-y-6">
              <div>
                <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Executive Summary
                </h3>
                <div className="markdown-prose text-sm leading-7 text-slate-200">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {report.executive_summary}
                  </ReactMarkdown>
                </div>
              </div>

              <div className="border-t border-slate-800/80 pt-6">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Grounded Evidence Findings ({(report.findings ?? []).length})
                </h3>
                <div className="space-y-3">
                  {(report.findings ?? []).map((finding, idx) => (
                    <article
                      key={idx}
                      className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-4"
                    >
                      <div className="mb-2.5 flex flex-wrap items-start justify-between gap-3">
                        <p className="flex-1 text-sm leading-relaxed text-slate-100">
                          {finding.claim}
                        </p>
                        {typeof finding.confidence === "number" && (
                          <span
                            title="Model-estimated grounding confidence"
                            className={cn(
                              "shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide",
                              finding.confidence >= 0.8
                                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                                : finding.confidence >= 0.6
                                  ? "border-cyan-500/35 bg-cyan-500/10 text-cyan-300"
                                  : "border-amber-500/35 bg-amber-500/10 text-amber-300",
                            )}
                          >
                            {formatPercent(finding.confidence)} conf
                          </span>
                        )}
                      </div>

                      {finding.limitations && (
                        <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2 text-xs leading-relaxed text-amber-200/90">
                          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                          <span>
                            <strong className="font-semibold text-amber-300">
                              Limitation:
                            </strong>{" "}
                            {finding.limitations}
                          </span>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        {(finding.citations ?? []).map((cit, cIdx) => {
                          const matchedSource = sourceIndex.get(cit.external_id);
                          return (
                            <button
                              key={`${cit.chunk_id}-${cIdx}`}
                              type="button"
                              onClick={() => openCitation(cit)}
                              title={
                                matchedSource
                                  ? `${matchedSource.title} — Click to inspect quote & provenance`
                                  : `${cit.source_title} — Click to inspect quote & provenance`
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 font-mono text-[11px] text-cyan-300 transition hover:border-cyan-400/60 hover:bg-cyan-500/20"
                            >
                              [{cit.external_id || cit.chunk_id.slice(0, 8)}]
                              {cit.page_number ? ` p.${cit.page_number}` : ""}
                            </button>
                          );
                        })}
                      </div>
                    </article>
                  ))}
                </div>
              </div>

              {(report.hypotheses ?? []).length > 0 && (
                <div className="border-t border-slate-800/80 pt-6">
                  <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
                    Generated Scientific Hypotheses ({report.hypotheses.length})
                  </h3>
                  <div className="space-y-3">
                    {report.hypotheses.map((hyp, idx) => (
                      <article
                        key={idx}
                        className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-4"
                      >
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-sm font-semibold text-slate-100">
                            {hyp.title}
                          </h4>
                          {typeof hyp.novelty_score === "number" && (
                            <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 font-mono text-[10px] font-medium text-cyan-300">
                              Novelty {hyp.novelty_score.toFixed(1)}/10
                            </span>
                          )}
                        </div>
                        <p className="mb-2 text-sm leading-relaxed text-slate-200">
                          {hyp.statement}
                        </p>
                        {hyp.rationale && (
                          <p className="mb-1.5 text-xs leading-relaxed text-slate-400">
                            <strong className="text-slate-300">Rationale:</strong>{" "}
                            {hyp.rationale}
                          </p>
                        )}
                        {hyp.testable_prediction && (
                          <p className="mb-2.5 text-xs leading-relaxed text-slate-400">
                            <strong className="text-slate-300">
                              Testable Prediction:
                            </strong>{" "}
                            {hyp.testable_prediction}
                          </p>
                        )}
                        {(hyp.supporting_external_ids ?? []).length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {(hyp.supporting_external_ids ?? []).map((extId) => (
                              <button
                                key={extId}
                                type="button"
                                onClick={() => openExternalSource(extId)}
                                className="inline-flex items-center rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-300"
                              >
                                {extId}
                              </button>
                            ))}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              )}

              {((report.contradictions_or_gaps ?? []).length > 0 ||
                (report.open_research_questions ?? []).length > 0) && (
                <div className="border-t border-slate-800/80 pt-6">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Contradictions, Gaps &amp; Open Questions
                  </h3>
                  <ul className="space-y-2 text-sm leading-relaxed text-slate-300">
                    {(report.contradictions_or_gaps ?? []).map((gap, idx) => (
                      <li key={`gap-${idx}`} className="flex items-start gap-2">
                        <AlertTriangle className="mt-1 h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span>{gap}</span>
                      </li>
                    ))}
                    {(report.open_research_questions ?? []).map((q, idx) => (
                      <li key={`q-${idx}`} className="flex items-start gap-2 pl-5">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-500" />
                        <span>{q}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {report.critic_verdict && (
                <div className="border-t border-slate-800/80 pt-6">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Critic Verdict &amp; Deterministic Gate
                  </h3>
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-4">
                    <div className="mb-2 flex flex-wrap items-center gap-2.5">
                      {report.critic_verdict.passed ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> Passed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-300">
                          <XCircle className="h-3 w-3" /> Below Threshold
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-slate-400">
                        Verified citations: {validCitations}/{totalCitationsChecked}
                      </span>
                      {typeof report.critic_verdict.citation_accuracy_score === "number" && (
                        <span className="font-mono text-[11px] text-slate-400">
                          Citation accuracy:{" "}
                          {report.critic_verdict.citation_accuracy_score.toFixed(1)}/10
                        </span>
                      )}
                    </div>
                    <p className="text-sm leading-relaxed text-slate-300">
                      {report.critic_verdict.rationale}
                    </p>
                    {(report.critic_verdict.issues ?? []).length > 0 && (
                      <ul className="mt-3 space-y-1 border-t border-slate-800/70 pt-3 text-xs text-slate-300">
                        {(report.critic_verdict.issues ?? []).map((issue, idx) => (
                          <li key={idx}>
                            <span className="font-mono font-semibold text-amber-300">
                              [{issue.severity.toUpperCase()}]
                            </span>{" "}
                            <span className="text-slate-400">
                              {issue.category.replace("_", " ")}:
                            </span>{" "}
                            {issue.description}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-400">
              {job.status === "awaiting_review"
                ? "Approve candidate sources above to generate the verified research dossier."
                : "Final dossier will appear here once synthesis, theorizing, and citation verification complete."}
            </p>
          )}
        </>
      </div>

      {/* Tab Content: Comparison Matrix */}
      {activeTab === "matrix" && (
        <div className="print:mt-6">
          <ComparisonMatrixTable
            topic={job.topic}
            rows={matrixRows}
            sourceIndex={sourceIndex}
            onInspectSource={openExternalSource}
          />
        </div>
      )}

      {/* Tab Content: Sources */}
      {activeTab === "sources" && (
        <div>
          {job.sources.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">
              No sources discovered yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {job.sources.map((src) => {
                const isHighlighted =
                  selectedCitation?.externalId === src.external_id;
                const safePaperUrl = safeHttpUrl(src.url);
                const safePdfUrl = safeHttpUrl(src.pdf_url);
                return (
                  <div
                    key={src.id}
                    id={`source-${src.external_id}`}
                    className={cn(
                      "rounded-xl border p-3.5 transition",
                      isHighlighted
                        ? "border-emerald-500/50 bg-emerald-500/[0.06]"
                        : "border-slate-800/80 bg-slate-950/60",
                    )}
                  >
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                          src.approved_by_user
                            ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                            : "border-rose-500/35 bg-rose-500/10 text-rose-300",
                        )}
                      >
                        {src.approved_by_user ? "Approved" : "Excluded"}
                      </span>
                      <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-300">
                        {src.source_type.replace("_", " ")}
                      </span>
                      {src.published_year && (
                        <span className="text-[11px] text-slate-400">
                          {src.published_year}
                        </span>
                      )}
                      {typeof src.citation_count === "number" && (
                        <span className="text-[11px] text-slate-400">
                          {src.citation_count} citations
                        </span>
                      )}
                      <span className="font-mono text-[10px] text-slate-500">
                        {src.external_id}
                      </span>
                      {src.parsed_full_text && (
                        <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-medium text-cyan-300">
                          Full Text
                        </span>
                      )}
                    </div>
                    <div className="mb-1.5 text-sm font-medium text-slate-100">
                      {src.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      {safePaperUrl && (
                        <a
                          href={safePaperUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
                        >
                          Paper <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {safePdfUrl && (
                        <a
                          href={safePdfUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-slate-300 hover:text-cyan-300 hover:underline"
                        >
                          PDF <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => openExternalSource(src.external_id)}
                        className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-300"
                      >
                        Inspect
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab Content: Ask Dossier */}
      {activeTab === "chat" && (
        <div className="print:hidden">
          <DossierChatPanel jobId={job.id} onInspectCitation={openCitation} />
        </div>
      )}

      <CitationDrawer
        selected={selectedCitation}
        onClose={() => setSelectedCitation(null)}
      />
    </section>
  );
}