"use client";

import {
  ChevronDown,
  ChevronRight,
  Clock,
  FlaskConical,
  Play,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { StatusBadge } from "@/components/StatusBadge";
import { cn } from "@/lib/cn";
import { formatScore } from "@/lib/formatters";
import type { CreateJobInput, JobSummary } from "@/types/synapse";

interface JobLauncherProps {
  jobs: JobSummary[];
  selectedJobId: string | null;
  submitting: boolean;
  loadingJobs: boolean;
  submitError: string | null;
  draftInput: CreateJobInput | null;
  draftVersion: number;
  onCreateJob: (input: CreateJobInput) => Promise<boolean>;
  onSelectJob: (jobId: string) => void;
  onRefreshJobs: () => Promise<void>;
}

export function JobLauncher({
  jobs,
  selectedJobId,
  submitting,
  loadingJobs,
  submitError,
  draftInput,
  draftVersion,
  onCreateJob,
  onSelectJob,
  onRefreshJobs,
}: JobLauncherProps) {
  const [topic, setTopic] = useState("");
  const [maxLoops, setMaxLoops] = useState(1);
  const [maxPapers, setMaxPapers] = useState(4);
  const [threshold, setThreshold] = useState(7.5);
  const [enableHitl, setEnableHitl] = useState(true);
  const [allowPdf, setAllowPdf] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [hideFailed, setHideFailed] = useState(false);

  const topicRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!draftInput || draftVersion === 0) return;
    setTopic(draftInput.topic);
    if (typeof draftInput.max_loops === "number") setMaxLoops(draftInput.max_loops);
    if (typeof draftInput.max_papers_per_run === "number") {
      setMaxPapers(draftInput.max_papers_per_run);
    }
    if (typeof draftInput.critic_pass_threshold === "number") {
      setThreshold(draftInput.critic_pass_threshold);
    }
    if (typeof draftInput.enable_hitl_review === "boolean") {
      setEnableHitl(draftInput.enable_hitl_review);
    }
    if (typeof draftInput.allow_pdf_ingestion === "boolean") {
      setAllowPdf(draftInput.allow_pdf_ingestion);
    }
    topicRef.current?.focus();
  }, [draftInput, draftVersion]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = topic.trim();
    if (cleaned.length < 3 || submitting) return;

    const ok = await onCreateJob({
      topic: cleaned,
      max_loops: maxLoops,
      max_papers_per_run: maxPapers,
      critic_pass_threshold: threshold,
      enable_hitl_review: enableHitl,
      allow_pdf_ingestion: allowPdf,
    });
    if (ok) {
      setTopic("");
    }
  }

  const visibleJobs = hideFailed
    ? jobs.filter((job) => job.status !== "failed")
    : jobs;

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl border border-slate-800/80 bg-[#0f1520] p-4 sm:p-5">
        <div className="mb-3.5 flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            New Research Mission
          </h2>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label
              htmlFor="topic-input"
              className="mb-1.5 block text-xs font-medium text-slate-400"
            >
              Research question or hypothesis
            </label>
            <textarea
              ref={topicRef}
              id="topic-input"
              rows={3}
              className="w-full resize-y rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2.5 text-sm leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/70 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
              placeholder="e.g., Reciprocal Rank Fusion vs learned rerankers for dense+lexical scientific RAG"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              required
              minLength={3}
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
            <label htmlFor="hitl-toggle" className="cursor-pointer select-none">
              Pause for HITL source review
            </label>
            <input
              id="hitl-toggle"
              type="checkbox"
              className="h-4 w-4 accent-cyan-400"
              checked={enableHitl}
              onChange={(e) => setEnableHitl(e.target.checked)}
            />
          </div>

          {/* Collapsible Advanced Settings */}
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/40">
            <button
              type="button"
              onClick={() => setAdvancedOpen((prev) => !prev)}
              aria-expanded={advancedOpen}
              className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-slate-400 transition hover:text-slate-200"
            >
              <span className="flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Advanced Settings
              </span>
              {advancedOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>

            {advancedOpen && (
              <div className="space-y-3 border-t border-slate-800/70 p-3">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label
                      htmlFor="max-loops"
                      className="mb-1 block text-[11px] font-medium text-slate-400"
                    >
                      Max Loops
                    </label>
                    <input
                      id="max-loops"
                      type="number"
                      min={0}
                      max={5}
                      className="w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500/70 focus:outline-none"
                      value={maxLoops}
                      onChange={(e) => setMaxLoops(Number(e.target.value))}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="max-papers"
                      className="mb-1 block text-[11px] font-medium text-slate-400"
                    >
                      Max Papers
                    </label>
                    <input
                      id="max-papers"
                      type="number"
                      min={1}
                      max={25}
                      className="w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500/70 focus:outline-none"
                      value={maxPapers}
                      onChange={(e) => setMaxPapers(Number(e.target.value))}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="critic-threshold"
                      className="mb-1 block text-[11px] font-medium text-slate-400"
                    >
                      Critic Gate
                    </label>
                    <input
                      id="critic-threshold"
                      type="number"
                      step="0.5"
                      min={0}
                      max={10}
                      className="w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500/70 focus:outline-none"
                      value={threshold}
                      onChange={(e) => setThreshold(Number(e.target.value))}
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/70 px-2.5 py-2 text-[11px] text-slate-300">
                  <span>
                    Docling full-text PDF parsing{" "}
                    <span className="text-slate-500">(high RAM)</span>
                  </span>
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 accent-cyan-400"
                    checked={allowPdf}
                    onChange={(e) => setAllowPdf(e.target.checked)}
                  />
                </label>
              </div>
            )}
          </div>

          {submitError && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs leading-relaxed text-rose-300">
              {submitError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || topic.trim().length < 3}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-4 w-4 fill-current" />
            {submitting ? "Enqueuing Job..." : "Launch Research"}
          </button>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-800/80 bg-[#0f1520] p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Your Runs ({visibleJobs.length})
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setHideFailed((prev) => !prev)}
              className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-700 hover:text-slate-100"
            >
              {hideFailed ? "Show Failed" : "Hide Failed"}
            </button>
            <button
              type="button"
              onClick={() => void onRefreshJobs()}
              disabled={loadingJobs}
              aria-label="Refresh job history"
              className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-300 transition hover:border-slate-700 hover:text-slate-100 disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3 w-3", loadingJobs && "animate-spin")} />
            </button>
          </div>
        </div>

        {visibleJobs.length === 0 ? (
          <p className="text-xs leading-relaxed text-slate-400">
            {jobs.length > 0
              ? "All saved jobs are hidden by the filter."
              : "No live runs yet. Launch a topic above or inspect a sample dossier."}
          </p>
        ) : (
          <div className="max-h-[420px] space-y-2 overflow-y-auto pr-0.5">
            {visibleJobs.map((job) => {
              const isSelected = job.id === selectedJobId;
              return (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => onSelectJob(job.id)}
                  className={cn(
                    "w-full rounded-xl border p-3 text-left transition",
                    isSelected
                      ? "border-cyan-500/50 bg-cyan-500/10"
                      : "border-slate-800/80 bg-slate-950/60 hover:border-slate-700 hover:bg-slate-900/70",
                  )}
                >
                  <div className="mb-2 line-clamp-2 text-[13px] font-medium leading-snug text-slate-100">
                    {job.topic}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <StatusBadge status={job.status} />
                    <span className="font-mono">{formatScore(job.evidence_score)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}