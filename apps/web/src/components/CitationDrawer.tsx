"use client";

import {
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Quote,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { safeHttpUrl } from "@/lib/formatters";
import type { CitationRef, SourceItem } from "@/types/synapse";

export interface SelectedCitation {
  citation?: CitationRef | null;
  source?: SourceItem | null;
  externalId?: string;
}

interface CitationDrawerProps {
  selected: SelectedCitation | null;
  onClose: () => void;
}

export function CitationDrawer({ selected, onClose }: CitationDrawerProps) {
  const [copiedChunkId, setCopiedChunkId] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!selected) return;
    setCopiedChunkId(false);

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onCloseRef.current();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selected]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!selected) return null;

  const citation = selected.citation ?? null;
  const source = selected.source ?? null;
  const title = citation?.source_title || source?.title || "Referenced Source";
  const externalId =
    citation?.external_id || source?.external_id || selected.externalId || "unknown";
  const sectionTitle = citation?.section_title || "";
  const pageNumber = citation?.page_number ?? null;
  const supportingQuote = citation?.supporting_quote || "";
  const chunkId = citation?.chunk_id || "";
  const paperHref = safeHttpUrl(source?.url);
  const pdfHref = safeHttpUrl(source?.pdf_url);

  async function handleCopyChunkId() {
    if (!chunkId) return;
    try {
      await navigator.clipboard.writeText(chunkId);
      setCopiedChunkId(true);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedChunkId(false);
      }, 1800);
    } catch {
      // Clipboard API may be unavailable in restricted browser contexts
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-sm print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Citation provenance details"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-slate-800 bg-[#0f1520] shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-800/80 p-5">
          <div className="min-w-0">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-widest text-cyan-400">
              Verified Provenance
            </div>
            <h3 className="text-base font-semibold leading-snug text-slate-100">
              {title}
            </h3>
          </div>
          <button
            type="button"
            className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 transition hover:border-slate-700 hover:text-slate-100"
            aria-label="Close citation drawer"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center gap-2">
            {source?.source_type && (
              <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-cyan-300">
                {source.source_type.replace("_", " ")}
              </span>
            )}
            <span className="rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-300">
              {externalId}
            </span>
            {source?.published_year && (
              <span className="rounded-full border border-slate-800 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-300">
                {source.published_year}
              </span>
            )}
            {typeof source?.citation_count === "number" && (
              <span className="rounded-full border border-slate-800 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-300">
                {source.citation_count} citations
              </span>
            )}
          </div>

          {(sectionTitle || pageNumber !== null) && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Location in Paper
              </div>
              <div className="flex items-center gap-2 text-sm text-slate-200">
                <BookOpen className="h-4 w-4 shrink-0 text-slate-400" />
                <span>{sectionTitle || "Body"}</span>
                {pageNumber !== null && (
                  <span className="font-mono text-xs text-slate-400">
                    · p. {pageNumber}
                  </span>
                )}
              </div>
            </div>
          )}

          {supportingQuote && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <Quote className="h-3.5 w-3.5 text-cyan-400" />
                Verbatim Supporting Quote
              </div>
              <blockquote className="rounded-r-lg border-l-2 border-cyan-400 bg-slate-900/90 px-4 py-3 text-sm leading-relaxed text-slate-200">
                &ldquo;{supportingQuote}&rdquo;
              </blockquote>
            </div>
          )}

          {chunkId && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                PostgreSQL Chunk ID
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2">
                <code className="break-all font-mono text-[11px] text-slate-300">
                  {chunkId}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyChunkId()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                  title="Copy chunk ID"
                >
                  {copiedChunkId ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedChunkId ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          )}

          {source?.authors && source.authors.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Authors
              </div>
              <p className="text-sm leading-relaxed text-slate-300">
                {source.authors.join(", ")}
              </p>
            </div>
          )}

          {!supportingQuote && source?.abstract && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Abstract Preview
              </div>
              <p className="text-sm leading-relaxed text-slate-300">
                {source.abstract}
              </p>
            </div>
          )}

          {source ? (
            <div className="flex flex-wrap gap-2.5 pt-2">
              {paperHref && (
                <a
                  href={paperHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open Paper
                </a>
              )}
              {pdfHref && (
                <a
                  href={pdfHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                >
                  <FileText className="h-4 w-4" />
                  Open PDF
                </a>
              )}
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-slate-400">
              Source metadata was not attached to this job record, though the deterministic
              citation verifier tracks this reference ID.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
