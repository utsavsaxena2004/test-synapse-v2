"use client";

import { ArrowLeft, Cpu, Lock } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { ReportViewer } from "@/components/ReportViewer";
import { SynapseApiError, getPublicReport } from "@/lib/api";
import { EXAMPLE_DOSSIERS, isSampleJobId } from "@/lib/exampleReports";
import type { JobDetail } from "@/types/synapse";

interface PublicReportViewProps {
  reportId: string;
}

export function PublicReportView({ reportId }: PublicReportViewProps) {
  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    if (isSampleJobId(reportId)) {
      const sample = EXAMPLE_DOSSIERS.find((d) => d.job.id === reportId);
      if (sample) {
        setJob(sample.job);
      } else {
        setError("This sample dossier could not be found.");
      }
      setLoading(false);
      return;
    }

    void (async () => {
      try {
        const data = await getPublicReport(reportId);
        if (active) setJob(data);
      } catch (err) {
        if (!active) return;
        if (err instanceof SynapseApiError && err.status === 404) {
          setError(
            "This research dossier is private, incomplete, or does not exist.",
          );
        } else {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load public research dossier.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [reportId]);

  const isSample = isSampleJobId(reportId);

  return (
    <div className="flex min-h-screen flex-col bg-[#090d14] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#090d14]/85 backdrop-blur-md print:hidden">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-slate-100 transition hover:opacity-90"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/35 bg-cyan-500/10 text-cyan-300">
              <Cpu className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight">
              Synapse{" "}
              <span className="font-mono text-[11px] text-cyan-300">v2.1</span>
            </span>
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Run your own research
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        {loading ? (
          <div className="rounded-2xl border border-slate-800 bg-[#0f1520] p-12 text-center text-sm text-slate-400">
            Loading verified research dossier...
          </div>
        ) : error || !job ? (
          <div className="rounded-2xl border border-slate-800 bg-[#0f1520] p-10 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-slate-400">
              <Lock className="h-5 w-5" />
            </div>
            <h1 className="text-lg font-semibold text-slate-100">
              Dossier Unavailable
            </h1>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
              {error ?? "This report is not publicly shared."}
            </p>
            <Link
              href="/"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
            >
              Return to Synapse Workbench
            </Link>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-800/80 bg-[#0f1520] p-6">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-cyan-400">
                {isSample
                  ? "Public Sample Research Dossier"
                  : "Shared Verified Research Dossier"}
              </div>
              <h1 className="text-xl font-semibold leading-snug text-slate-100 sm:text-2xl">
                {job.topic}
              </h1>
              <p className="mt-2 font-mono text-[11px] text-slate-500">
                Report ID: {job.id}
              </p>
            </div>

            <ReportViewer job={job} isSample={isSample} readOnlyPublic />

            <div className="rounded-2xl border border-slate-800/80 bg-[#0f1520] p-6 text-center print:hidden">
              <p className="text-sm text-slate-300">
                Want to steer your own literature synthesis with HITL review and
                deterministic citation verification?
              </p>
              <Link
                href="/"
                className="mt-3 inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
              >
                Run your own research on Synapse
              </Link>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
