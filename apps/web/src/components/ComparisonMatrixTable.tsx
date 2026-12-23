"use client";

import { Download, ExternalLink, Table2 } from "lucide-react";

import { downloadTextFile, generateComparisonCsv, slugifyFilename } from "@/lib/exporters";
import { safeHttpUrl } from "@/lib/formatters";
import type { PaperComparisonRow, SourceItem } from "@/types/synapse";

interface ComparisonMatrixTableProps {
  topic: string;
  rows: PaperComparisonRow[];
  sourceIndex: Map<string, SourceItem>;
  onInspectSource: (externalId: string) => void;
}

export function ComparisonMatrixTable({
  topic,
  rows,
  sourceIndex,
  onInspectSource,
}: ComparisonMatrixTableProps) {
  function handleExportCsv() {
    const slug = slugifyFilename(topic);
    const csv = generateComparisonCsv(rows);
    downloadTextFile(`${slug}-comparison-matrix.csv`, csv, "text/csv;charset=utf-8");
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-6 py-10 text-center">
        <Table2 className="mx-auto mb-2.5 h-6 w-6 text-slate-500" />
        <h3 className="text-sm font-medium text-slate-200">
          No Comparison Matrix Available
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
          This dossier was generated without structured cross-paper comparison rows.
          New Synapse v2.1 runs populate this matrix automatically during synthesis.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-400">
          Structured cross-paper comparison grounded in retrieved chunks ({rows.length}{" "}
          {rows.length === 1 ? "paper" : "papers"}).
        </p>
        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 print:hidden"
        >
          <Download className="h-3.5 w-3.5 text-cyan-400" />
          Export CSV
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-800/80">
        <table className="w-full min-w-[760px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900/90 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <th className="px-4 py-3">Paper</th>
              <th className="px-4 py-3">Methodology</th>
              <th className="px-4 py-3">Datasets / Benchmarks</th>
              <th className="px-4 py-3">Key Results</th>
              <th className="px-4 py-3">Limitations</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 bg-slate-950/50">
            {rows.map((row, idx) => {
              const source = sourceIndex.get(row.external_id);
              const safeUrl = safeHttpUrl(source?.url);
              return (
                <tr
                  key={`${row.external_id}-${idx}`}
                  className="align-top transition hover:bg-slate-900/50"
                >
                  <td className="max-w-[220px] px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => onInspectSource(row.external_id)}
                      className="text-left font-semibold leading-snug text-slate-100 transition hover:text-cyan-300"
                    >
                      {row.paper_title}
                    </button>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <span className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                        {row.external_id}
                      </span>
                      {safeUrl && (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] text-cyan-400 hover:underline"
                        >
                          Link <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 leading-relaxed text-slate-300">
                    {row.methodology}
                  </td>
                  <td className="px-4 py-3.5 leading-relaxed text-slate-300">
                    {row.datasets_or_benchmarks}
                  </td>
                  <td className="px-4 py-3.5 font-medium leading-relaxed text-emerald-200/90">
                    {row.key_results}
                  </td>
                  <td className="px-4 py-3.5 leading-relaxed text-amber-200/80">
                    {row.limitations}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
