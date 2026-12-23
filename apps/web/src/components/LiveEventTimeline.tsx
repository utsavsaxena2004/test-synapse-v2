"use client";

import {
  Activity,
  Check,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { StreamConnectionState } from "@/hooks/useJobStream";
import { cn } from "@/lib/cn";
import {
  computePipelineStages,
  formatTimestamp,
  summarizeStreamEvent,
} from "@/lib/formatters";
import type { JobStatus, StreamEvent } from "@/types/synapse";

interface LiveEventTimelineProps {
  jobStatus: JobStatus;
  events: StreamEvent[];
  lastEventId: string | null;
  connectionState: StreamConnectionState;
  streamError: string | null;
  onReconnect: () => void;
}

export function LiveEventTimeline({
  jobStatus,
  events,
  lastEventId,
  connectionState,
  streamError,
  onReconnect,
}: LiveEventTimelineProps) {
  const stages = computePipelineStages(jobStatus, events);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const [telemetryOpen, setTelemetryOpen] = useState(false);

  useEffect(() => {
    const el = feedRef.current;
    if (el && telemetryOpen) {
      el.scrollTop = el.scrollHeight;
    }
  }, [events.length, telemetryOpen]);

  return (
    <section className="rounded-2xl border border-slate-800/80 bg-[#0f1520] p-5 print:hidden">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Research Pipeline
          </h2>
        </div>

        {(connectionState === "reconnecting" || connectionState === "failed") && (
          <button
            type="button"
            onClick={onReconnect}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
          >
            <RefreshCw className="h-3 w-3" />
            Reconnect Stream
          </button>
        )}
      </div>

      {/* 6-Stage Horizontal Stepper */}
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {stages.map((stage, idx) => {
          const cleanLabel = stage.label.replace(/^\d+\.\s*/, "");
          return (
            <li
              key={stage.id}
              className={cn(
                "flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition",
                stage.state === "done" &&
                  "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
                stage.state === "active" &&
                  "border-cyan-500/45 bg-cyan-500/12 text-cyan-200",
                stage.state === "review" &&
                  "border-amber-500/45 bg-amber-500/12 text-amber-200",
                stage.state === "pending" &&
                  "border-slate-800 bg-slate-900/60 text-slate-500",
              )}
            >
              <span
                className={cn(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
                  stage.state === "done" && "bg-emerald-500/20 text-emerald-300",
                  stage.state === "active" &&
                    "animate-pulse bg-cyan-500/25 text-cyan-200",
                  stage.state === "review" && "bg-amber-500/25 text-amber-200",
                  stage.state === "pending" && "bg-slate-800 text-slate-500",
                )}
              >
                {stage.state === "done" ? <Check className="h-3 w-3" /> : idx + 1}
              </span>
              <span className="truncate">{cleanLabel}</span>
            </li>
          );
        })}
      </ol>

      {streamError && (
        <div className="mt-3 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {streamError}
        </div>
      )}

      {/* Collapsible Engine Telemetry Accordion */}
      <div className="mt-4 border-t border-slate-800/80 pt-3">
        <button
          type="button"
          onClick={() => setTelemetryOpen((prev) => !prev)}
          aria-expanded={telemetryOpen}
          className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left text-xs font-medium text-slate-400 transition hover:text-slate-200"
        >
          <span className="flex items-center gap-2">
            {telemetryOpen ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <Terminal className="h-3.5 w-3.5" />
            Engine Telemetry
            <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
              {events.length} events
            </span>
          </span>
          <span className="text-[11px] text-slate-500">
            {telemetryOpen ? "Hide details" : "Show details"}
          </span>
        </button>

        {telemetryOpen && (
          <div className="mt-2.5 space-y-2">
            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-slate-500">
              <span>SSE: {connectionState}</span>
              {lastEventId && <span>cursor: {lastEventId}</span>}
            </div>
            {events.length === 0 ? (
              <p className="rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-2.5 text-xs text-slate-400">
                Waiting for worker telemetry events...
              </p>
            ) : (
              <div
                ref={feedRef}
                className="max-h-60 space-y-1.5 overflow-y-auto pr-1"
              >
                {events.map((event) => (
                  <div
                    key={event.id}
                    className="grid grid-cols-1 gap-1 rounded-lg border border-slate-800/70 bg-slate-950/70 px-3 py-2 text-xs sm:grid-cols-[150px_1fr_auto] sm:items-start sm:gap-3"
                  >
                    <span className="font-mono text-[11px] font-medium text-cyan-400">
                      {event.event_type}
                    </span>
                    <span className="leading-relaxed text-slate-200">
                      {summarizeStreamEvent(event)}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {formatTimestamp(event.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}