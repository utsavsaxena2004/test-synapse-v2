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
import { useEffect, useState } from "react";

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

  useEffect(() => {
    if (!selected) return;
    setCopiedChunkId(false);

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selected, onClose]);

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

  async function handleCopyChunkId() {
    if (!chunkId) return;
    try {
      await navigator.clipboard.writeText(chunkId);
      setCopiedChunkId(true);
      setTimeout(() => setCopiedChunkId(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  }

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Citation provenance details"
      onClick={onClose}
    >
      <aside className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <div className="drawer-eyebrow">Verified Citation Provenance</div>
            <h3 className="drawer-title">{title}</h3>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            aria-label="Close citation drawer"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="drawer-body">
          <div className="drawer-meta-row">
            {source?.source_type && (
              <span className="badge badge-running">{source.source_type}</span>
            )}
            <span className="event-id">{externalId}</span>
            {source?.published_year && (
              <span className="badge badge-queued">{source.published_year}</span>
            )}
            {typeof source?.citation_count === "number" && (
              <span className="badge badge-queued">
                {source.citation_count} citations
              </span>
            )}
          </div>

          {(sectionTitle || pageNumber !== null) && (
            <div className="drawer-section">
              <div className="drawer-label">Location in Paper</div>
              <div className="drawer-location">
                <BookOpen size={14} />
                <span>{sectionTitle || "Body"}</span>
                {pageNumber !== null && (
                  <span className="event-id">· Page {pageNumber}</span>
                )}
              </div>
            </div>
          )}

          {supportingQuote && (
            <div className="drawer-section">
              <div className="drawer-label">
                <Quote size={12} /> Verbatim Supporting Quote
              </div>
              <blockquote className="drawer-quote">&ldquo;{supportingQuote}&rdquo;</blockquote>
            </div>
          )}

          {chunkId && (
            <div className="drawer-section">
              <div className="drawer-label">PostgreSQL Chunk ID</div>
              <div className="drawer-chunk-box">
                <code className="event-id" style={{ wordBreak: "break-all" }}>
                  {chunkId}
                </code>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => void handleCopyChunkId()}
                  title="Copy chunk ID"
                >
                  {copiedChunkId ? <Check size={12} /> : <Copy size={12} />}
                  {copiedChunkId ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          )}

          {source?.authors && source.authors.length > 0 && (
            <div className="drawer-section">
              <div className="drawer-label">Authors</div>
              <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
                {source.authors.join(", ")}
              </div>
            </div>
          )}

          {!supportingQuote && source?.abstract && (
            <div className="drawer-section">
              <div className="drawer-label">Abstract Preview</div>
              <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>
                {source.abstract}
              </p>
            </div>
          )}

          {source && (
            <div className="drawer-actions">
              <a
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className="btn btn-primary"
                style={{ marginTop: 0, width: "auto", textDecoration: "none" }}
              >
                <ExternalLink size={14} />
                Open Paper
              </a>
              {source.pdf_url && (
                <a
                  href={source.pdf_url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-ghost"
                  style={{ textDecoration: "none" }}
                >
                  <FileText size={14} />
                  Open PDF
                </a>
              )}
            </div>
          )}

          {!source && (
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
              Source metadata was not attached to this job record, though the deterministic
              citation verifier tracks this reference ID.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
