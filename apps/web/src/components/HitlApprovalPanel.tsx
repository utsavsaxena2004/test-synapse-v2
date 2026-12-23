"use client";

import {
  CheckCircle2,
  ExternalLink,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/cn";
import { safeHttpUrl } from "@/lib/formatters";
import type { SourceItem } from "@/types/synapse";

interface HitlApprovalPanelProps {
  jobId: string;
  sources: SourceItem[];
  submitting: boolean;
  error: string | null;
  onApprove: (approvedExternalIds: string[]) => Promise<void>;
}

export function HitlApprovalPanel({
  jobId,
  sources,
  submitting,
  error,
  onApprove,
}: HitlApprovalPanelProps) {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(sources.filter((s) => s.approved_by_user).map((s) => s.external_id)),
  );
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const lastJobIdRef = useRef<string>(jobId);
  const seenIdsRef = useRef<Set<string>>(new Set(sources.map((s) => s.external_id)));

  useEffect(() => {
    if (lastJobIdRef.current !== jobId) {
      lastJobIdRef.current = jobId;
      seenIdsRef.current = new Set(sources.map((s) => s.external_id));
      setSelected(
        new Set(sources.filter((s) => s.approved_by_user).map((s) => s.external_id)),
      );
      setQuery("");
      setTypeFilter("all");
      return;
    }

    const newlyAdded = sources.filter((s) => !seenIdsRef.current.has(s.external_id));
    if (newlyAdded.length === 0) return;
    for (const src of newlyAdded) {
      seenIdsRef.current.add(src.external_id);
    }
    setSelected((prev) => {
      const next = new Set(prev);
      for (const src of newlyAdded) {
        if (src.approved_by_user) next.add(src.external_id);
      }
      return next;
    });
  }, [jobId, sources]);

  const sourceTypes = useMemo(() => {
    return Array.from(new Set(sources.map((s) => s.source_type)));
  }, [sources]);

  const filteredSources = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sources.filter((src) => {
      if (typeFilter !== "all" && src.source_type !== typeFilter) return false;
      if (!q) return true;
      return (
        src.title.toLowerCase().includes(q) ||
        src.external_id.toLowerCase().includes(q) ||
        src.authors.some((a) => a.toLowerCase().includes(q)) ||
        (src.abstract ?? "").toLowerCase().includes(q)
      );
    });
  }, [sources, query, typeFilter]);

  function toggleSource(externalId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(externalId)) {
        next.delete(externalId);
      } else {
        next.add(externalId);
      }
      return next;
    });
  }

  function selectAll() {
    setSelected(new Set(sources.map((s) => s.external_id)));
  }

  function clearAll() {
    setSelected(new Set());
  }

  async function handleApprove() {
    if (selected.size === 0 || submitting) return;
    await onApprove(Array.from(selected));
  }

  return (
    <section className="rounded-2xl border border-amber-500/40 bg-[#0f1520] p-5 shadow-lg shadow-amber-500/5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-amber-400" />
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Source Curation Checkpoint
            </h2>
            <p className="text-xs text-slate-400">
              {selected.size} of {sources.length} candidate papers selected for indexing
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={selectAll}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
          >
            Select All
          </button>
          <button
            type="button"
            onClick={clearAll}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:bg-slate-800"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter papers by title, author, keyword, or ID..."
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500/50 focus:outline-none"
          />
        </div>
        {sourceTypes.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setTypeFilter("all")}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] font-medium transition",
                typeFilter === "all"
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                  : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200",
              )}
            >
              All ({sources.length})
            </button>
            {sourceTypes.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setTypeFilter(st)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide transition",
                  typeFilter === st
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                    : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200",
                )}
              >
                {st.replace("_", " ")}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mb-4 max-h-[440px] space-y-2.5 overflow-y-auto pr-1">
        {filteredSources.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-6 text-center text-xs text-slate-400">
            No candidate papers match your filter.
          </p>
        ) : (
          filteredSources.map((src) => {
            const isChecked = selected.has(src.external_id);
            const safeUrl = safeHttpUrl(src.url);
            return (
              <label
                key={src.id}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition",
                  isChecked
                    ? "border-cyan-500/45 bg-cyan-500/[0.06]"
                    : "border-slate-800 bg-slate-950/60 hover:border-slate-700",
                )}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleSource(src.external_id)}
                  className="mt-1 h-4 w-4 shrink-0 accent-cyan-400"
                />
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cyan-300">
                      {src.source_type.replace("_", " ")}
                    </span>
                    {src.published_year && (
                      <span className="rounded-full border border-slate-800 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                        {src.published_year}
                      </span>
                    )}
                    {typeof src.citation_count === "number" && (
                      <span className="rounded-full border border-slate-800 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                        {src.citation_count} citations
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-slate-500">
                      {src.external_id}
                    </span>
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-cyan-400 hover:underline"
                      >
                        Open <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div className="mb-1 text-sm font-semibold leading-snug text-slate-100">
                    {src.title}
                  </div>

                  {src.authors.length > 0 && (
                    <div className="mb-1.5 text-[11px] text-slate-400">
                      {src.authors.slice(0, 4).join(", ")}
                      {src.authors.length > 4 ? " et al." : ""}
                    </div>
                  )}

                  {src.abstract && (
                    <p className="line-clamp-3 text-xs leading-relaxed text-slate-400">
                      {src.abstract}
                    </p>
                  )}
                </div>
              </label>
            );
          })
        )}
      </div>

      {error && (
        <div className="mb-3 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      <button
        type="button"
        disabled={selected.size === 0 || submitting}
        onClick={() => void handleApprove()}
        className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <CheckCircle2 className="h-4 w-4" />
        {submitting
          ? "Resuming Synthesis..."
          : `Approve Selected (${selected.size}) & Synthesize`}
      </button>
    </section>
  );
}