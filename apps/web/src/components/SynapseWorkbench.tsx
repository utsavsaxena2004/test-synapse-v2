"use client";

import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  KeyRound,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { ByokSettingsModal } from "@/components/ByokSettingsModal";
import { HitlApprovalPanel } from "@/components/HitlApprovalPanel";
import { JobLauncher } from "@/components/JobLauncher";
import { LiveEventTimeline } from "@/components/LiveEventTimeline";
import { ReportViewer } from "@/components/ReportViewer";
import { StatusBadge } from "@/components/StatusBadge";
import { useJobStream } from "@/hooks/useJobStream";
import {
  SynapseApiError,
  approveSources,
  createJob,
  getDailyQuota,
  getJob,
  listJobEvents,
  listJobs,
} from "@/lib/api";
import {
  EXAMPLE_DOSSIERS,
  SAMPLE_PROMPTS,
  isSampleJobId,
} from "@/lib/exampleReports";
import {
  buildRetryJobInput,
  formatPercent,
  formatScore,
  pickInitialJobId,
} from "@/lib/formatters";
import { type ByokConfig, getByokConfig } from "@/lib/session";
import type {
  CreateJobInput,
  JobDetail,
  JobSummary,
  QuotaStatus,
  StreamEvent,
} from "@/types/synapse";

const REFRESH_TRIGGER_EVENTS = new Set<string>([
  "sources_fetched",
  "awaiting_review",
  "sources_approved",
  "job_resumed",
  "report_finalized",
  "job_completed",
  "job_failed",
]);

export function SynapseWorkbench() {
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [selectedJob, setSelectedJob] = useState<JobDetail | null>(null);
  const [seedEvents, setSeedEvents] = useState<StreamEvent[]>([]);
  const [seedLastEventId, setSeedLastEventId] = useState<string | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);

  const [draftInput, setDraftInput] = useState<CreateJobInput | null>(null);
  const [draftVersion, setDraftVersion] = useState(0);

  const [loadingJobs, setLoadingJobs] = useState(false);
  const [submittingJob, setSubmittingJob] = useState(false);
  const [approving, setApproving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [approveError, setApproveError] = useState<string | null>(null);

  const [quota, setQuota] = useState<QuotaStatus | null>(null);
  const [byokConfig, setByokConfig] = useState<ByokConfig | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const selectReqSeqRef = useRef(0);
  const isSelectedSample = isSampleJobId(selectedJobId);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const refreshQuota = useCallback(async () => {
    try {
      const q = await getDailyQuota();
      setQuota(q);
    } catch {
      // Backend may be offline during initial static browsing
    }
  }, []);

  const refreshJobs = useCallback(async () => {
    setLoadingJobs(true);
    try {
      const res = await listJobs({ limit: 30 });
      setJobs(res.items);
    } catch (err) {
      console.error("Failed to list jobs:", err);
    } finally {
      setLoadingJobs(false);
    }
  }, []);

  const refreshJobDetail = useCallback(async (jobId: string) => {
    if (isSampleJobId(jobId)) return;
    try {
      const detail = await getJob(jobId);
      setSelectedJob((prev) => (prev && prev.id === jobId ? detail : prev));
    } catch (err) {
      console.error("Failed to fetch job detail:", err);
    }
  }, []);

  const selectJob = useCallback(async (jobId: string) => {
    const reqSeq = ++selectReqSeqRef.current;
    setSelectedJobId(jobId);
    setApproveError(null);
    setSelectError(null);
    if (isSampleJobId(jobId)) {
      const match = EXAMPLE_DOSSIERS.find((d) => d.job.id === jobId);
      if (match) {
        setSelectedJob(match.job);
        setSeedEvents([]);
        setSeedLastEventId(null);
      }
      return;
    }

    try {
      const [detail, evRes] = await Promise.all([
        getJob(jobId),
        listJobEvents(jobId, { limit: 500 }),
      ]);
      if (selectReqSeqRef.current !== reqSeq) return;
      setSelectedJob(detail);
      setSeedEvents(evRes.events);
      setSeedLastEventId(
        evRes.events.length > 0 ? evRes.events[evRes.events.length - 1].id : null,
      );
    } catch (err) {
      if (selectReqSeqRef.current !== reqSeq) return;
      setSelectedJob(null);
      setSeedEvents([]);
      setSeedLastEventId(null);
      setSelectError(
        err instanceof SynapseApiError
          ? err.detail
          : err instanceof Error
            ? err.message
            : "Could not load the selected research job.",
      );
    }
  }, []);

  useEffect(() => {
    setByokConfig(getByokConfig());
    void refreshQuota();
    void (async () => {
      setLoadingJobs(true);
      try {
        const res = await listJobs({ limit: 30 });
        setJobs(res.items);
        const initialId = pickInitialJobId(res.items);
        if (initialId) {
          await selectJob(initialId);
        }
      } catch (err) {
        console.error("Initial job load failed:", err);
      } finally {
        setLoadingJobs(false);
      }
    })();
  }, [selectJob, refreshQuota]);

  const shouldStream =
    selectedJob !== null &&
    !isSelectedSample &&
    (selectedJob.status === "queued" || selectedJob.status === "running");

  const handleStreamEvent = useCallback(
    (ev: StreamEvent) => {
      if (
        REFRESH_TRIGGER_EVENTS.has(ev.event_type) &&
        selectedJobId &&
        !isSampleJobId(selectedJobId)
      ) {
        void refreshJobDetail(selectedJobId);
        void refreshJobs();
      }
    },
    [selectedJobId, refreshJobDetail, refreshJobs],
  );

  const { events, lastEventId, connectionState, error: streamError, reconnect } =
    useJobStream({
      jobId: isSelectedSample ? null : selectedJobId,
      enabled: shouldStream,
      initialEvents: seedEvents,
      initialLastEventId: seedLastEventId,
      onEvent: handleStreamEvent,
    });

  async function handleCreateJob(input: CreateJobInput): Promise<boolean> {
    setSubmittingJob(true);
    setSubmitError(null);
    try {
      const created = await createJob(input);
      await Promise.all([refreshJobs(), refreshQuota()]);
      await selectJob(created.id);
      return true;
    } catch (err) {
      const message =
        err instanceof SynapseApiError
          ? err.retryAfter
            ? `${err.detail} (Retry in ~${err.retryAfter}s.)`
            : err.detail
          : err instanceof Error
            ? err.message
            : "Could not create research job.";
      setSubmitError(message);
      return false;
    } finally {
      setSubmittingJob(false);
    }
  }

  function handleNewMission() {
    selectReqSeqRef.current += 1;
    setSelectedJobId(null);
    setSelectedJob(null);
    setSeedEvents([]);
    setSeedLastEventId(null);
    setSelectError(null);
    setApproveError(null);
    setSubmitError(null);
  }

  function handleLoadPrompt(prompt: string) {
    setDraftInput({
      topic: prompt,
      max_loops: 1,
      max_papers_per_run: 4,
      critic_pass_threshold: 7.5,
      enable_hitl_review: true,
      allow_pdf_ingestion: false,
    });
    setDraftVersion((v) => v + 1);
  }

  async function handleRetrySelectedJob() {
    if (!selectedJob || submittingJob) return;
    await handleCreateJob(buildRetryJobInput(selectedJob));
  }

  function handleEditSelectedJob() {
    if (!selectedJob) return;
    setDraftInput(buildRetryJobInput(selectedJob));
    setDraftVersion((v) => v + 1);
  }

  async function handleApproveSources(approvedExternalIds: string[]) {
    if (!selectedJobId || isSampleJobId(selectedJobId)) return;
    setApproving(true);
    setApproveError(null);
    try {
      await approveSources(selectedJobId, approvedExternalIds);
      await refreshJobDetail(selectedJobId);
      await refreshJobs();
      reconnect();
    } catch (err) {
      const message =
        err instanceof SynapseApiError
          ? err.detail
          : err instanceof Error
            ? err.message
            : "Failed to approve sources.";
      setApproveError(message);
    } finally {
      setApproving(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#090d14] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#090d14]/85 backdrop-blur-md print:hidden">
        <div className="mx-auto flex max-w-[1560px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={handleNewMission}
            className="flex items-center gap-3 text-left transition hover:opacity-90"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-500/35 bg-cyan-500/10 text-cyan-300">
              <Cpu className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold tracking-tight text-slate-100 sm:text-base">
                Synapse
                <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cyan-300">
                  v2.1
                </span>
              </div>
              <p className="hidden text-xs text-slate-400 sm:block">
                Auditable multi-agent scientific research workbench
              </p>
            </div>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                void refreshQuota();
                setSettingsOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/45 hover:text-cyan-200"
            >
              <KeyRound
                className={
                  byokConfig ? "h-3.5 w-3.5 text-emerald-400" : "h-3.5 w-3.5 text-cyan-400"
                }
              />
              {byokConfig
                ? `BYOK (${byokConfig.provider})`
                : quota
                  ? `${quota.remaining}/${quota.limit} Free Runs`
                  : "API Key"}
            </button>
            {selectedJob && (
              <>
                <button
                  type="button"
                  onClick={handleNewMission}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Mission
                </button>
                <StatusBadge
                  status={selectedJob.status}
                  prefix={isSelectedSample ? "Sample" : undefined}
                  className="hidden sm:inline-flex"
                />
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[1560px] flex-1 grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[340px_1fr]">
        <aside className="min-w-0 print:hidden">
          <JobLauncher
            jobs={jobs}
            selectedJobId={selectedJobId}
            submitting={submittingJob}
            loadingJobs={loadingJobs}
            submitError={submitError}
            draftInput={draftInput}
            draftVersion={draftVersion}
            onCreateJob={handleCreateJob}
            onSelectJob={(id) => void selectJob(id)}
            onRefreshJobs={refreshJobs}
          />
        </aside>

        <section className="flex min-w-0 flex-col gap-5">
          {selectError && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              <strong className="font-semibold">Could not load research job:</strong>{" "}
              {selectError}
            </div>
          )}
          {!selectedJob ? (
            <div className="space-y-6">
              {/* Hero Card */}
              <div className="rounded-2xl border border-slate-800/80 bg-[#0f1520] p-6 sm:p-8">
                <h1 className="max-w-2xl text-2xl font-semibold tracking-tight text-slate-100 sm:text-3xl">
                  Scientific literature synthesis with deterministic citation
                  verification.
                </h1>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-400">
                  Steer which papers enter the index with Human-in-the-Loop review,
                  inspect verbatim chunk quotes behind every claim, and let an
                  adversarial Critic trigger follow-up searches when evidence falls
                  short.
                </p>

                <div className="mt-5 flex flex-wrap gap-2">
                  {SAMPLE_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => handleLoadPrompt(prompt)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-300 transition hover:border-cyan-500/45 hover:bg-cyan-500/10 hover:text-cyan-200"
                    >
                      <Sparkles className="h-3 w-3 text-cyan-400" />
                      Try: {prompt}
                    </button>
                  ))}
                </div>

                <div className="mt-6 grid grid-cols-1 gap-3 border-t border-slate-800/80 pt-5 text-xs text-slate-400 sm:grid-cols-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div>
                      <div className="font-medium text-slate-200">
                        HITL Source Curation
                      </div>
                      Approve or exclude papers before RAG indexing.
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <div>
                      <div className="font-medium text-slate-200">
                        Chunk-ID Gate
                      </div>
                      Every citation audited against PostgreSQL records.
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                    <div>
                      <div className="font-medium text-slate-200">
                        Cyclic Refinement
                      </div>
                      Critic loops search again when scores miss threshold.
                    </div>
                  </div>
                </div>
              </div>

              {/* Pre-Loaded Sample Dossiers */}
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Explore Verified Sample Dossiers
                  </h2>
                  <span className="text-xs text-slate-500">
                    Click any card to inspect citations &amp; quotes
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                  {EXAMPLE_DOSSIERS.map((dossier) => {
                    const ver = dossier.job.final_report?.citation_verification;
                    return (
                      <button
                        key={dossier.job.id}
                        type="button"
                        onClick={() => void selectJob(dossier.job.id)}
                        className="group flex flex-col justify-between rounded-2xl border border-slate-800/80 bg-[#0f1520] p-5 text-left transition hover:border-cyan-500/45 hover:bg-[#131b29]"
                      >
                        <div>
                          <div className="mb-3 flex items-center justify-between gap-2">
                            <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-300">
                              {dossier.badge}
                            </span>
                            <span className="font-mono text-xs font-semibold text-cyan-300">
                              {formatScore(dossier.job.evidence_score)}
                            </span>
                          </div>
                          <h3 className="text-sm font-semibold leading-snug text-slate-100 transition group-hover:text-cyan-200">
                            {dossier.job.topic}
                          </h3>
                          <p className="mt-2 text-xs leading-relaxed text-slate-400">
                            {dossier.tagline}
                          </p>
                        </div>

                        <div className="mt-5 flex items-center justify-between border-t border-slate-800/70 pt-3 text-[11px] text-slate-400">
                          <span className="font-mono text-emerald-400">
                            {ver ? `${ver.valid_citations}/${ver.total_citations_checked}` : "—"} verified ·{" "}
                            {formatPercent(ver?.integrity_ratio)}
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-cyan-400">
                            Inspect <ArrowRight className="h-3 w-3 transition group-hover:translate-x-0.5" />
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-slate-800/80 bg-[#0f1520] p-5">
                <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
                  <h1 className="flex-1 text-lg font-semibold leading-snug text-slate-100 sm:text-xl">
                    {selectedJob.topic}
                  </h1>
                  <div className="flex shrink-0 items-center gap-2 print:hidden">
                    {!isSelectedSample && (
                      <button
                        type="button"
                        disabled={submittingJob}
                        onClick={() => void handleRetrySelectedJob()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {submittingJob ? "Launching..." : "Re-run"}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={submittingJob}
                      onClick={handleEditSelectedJob}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      {isSelectedSample ? "Run Live Copy" : "Edit & Re-run"}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <div>
                    Max loops: {String(selectedJob.config.max_loops ?? 2)} · Max
                    papers: {String(selectedJob.config.max_papers_per_run ?? 8)} ·
                    Mode:{" "}
                    {selectedJob.config.enable_hitl_review
                      ? "HITL Review"
                      : "Autonomous"}
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {selectedJob.id}
                  </span>
                </div>
              </div>

              {!isSelectedSample && (
                <LiveEventTimeline
                  jobStatus={selectedJob.status}
                  events={events}
                  lastEventId={lastEventId}
                  connectionState={connectionState}
                  streamError={streamError}
                  onReconnect={reconnect}
                />
              )}

              {!isSelectedSample && selectedJob.status === "awaiting_review" && (
                <HitlApprovalPanel
                  jobId={selectedJob.id}
                  sources={selectedJob.sources}
                  submitting={approving}
                  error={approveError}
                  onApprove={handleApproveSources}
                />
              )}

              <ReportViewer
                job={selectedJob}
                isSample={isSelectedSample}
                retrying={submittingJob}
                onRetry={
                  isSelectedSample ? undefined : () => void handleRetrySelectedJob()
                }
                onEditAndRerun={handleEditSelectedJob}
                onVisibilityChange={(isPublic) => {
                  setSelectedJob((prev) =>
                    prev ? { ...prev, is_public: isPublic } : prev,
                  );
                  setJobs((prev) =>
                    prev.map((j) =>
                      j.id === selectedJob.id ? { ...j, is_public: isPublic } : j,
                    ),
                  );
                }}
              />
            </>
          )}
        </section>
      </main>

      <ByokSettingsModal
        open={settingsOpen}
        quota={quota}
        onClose={handleCloseSettings}
        onChange={(next) => {
          setByokConfig(next);
          void refreshQuota();
        }}
      />
    </div>
  );
}