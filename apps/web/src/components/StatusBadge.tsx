"use client";

import { cn } from "@/lib/cn";
import type { JobStatus } from "@/types/synapse";

const STATUS_STYLES: Record<JobStatus, string> = {
  queued: "border-slate-700 bg-slate-800/70 text-slate-300",
  running: "border-cyan-500/35 bg-cyan-500/12 text-cyan-300",
  awaiting_review: "border-amber-500/40 bg-amber-500/12 text-amber-300",
  completed: "border-emerald-500/35 bg-emerald-500/12 text-emerald-300",
  failed: "border-rose-500/35 bg-rose-500/12 text-rose-300",
};

interface StatusBadgeProps {
  status: JobStatus;
  prefix?: string;
  className?: string;
}

export function StatusBadge({ status, prefix, className }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider",
        STATUS_STYLES[status],
        className,
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          status === "running" && "animate-pulse bg-cyan-400",
          status === "awaiting_review" && "bg-amber-400",
          status === "completed" && "bg-emerald-400",
          status === "failed" && "bg-rose-400",
          status === "queued" && "bg-slate-400",
        )}
      />
      {prefix ? `${prefix}: ` : ""}
      {status.replace("_", " ")}
    </span>
  );
}
