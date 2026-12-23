import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { JobDetail, SourceItem } from "../../types/synapse";
import {
  escapeBibTeX,
  generateBibTeX,
  generateComparisonCsv,
  generateMarkdownReport,
  makeCitationKey,
  slugifyFilename,
} from "../exporters";

function makeSource(overrides: Partial<SourceItem> = {}): SourceItem {
  return {
    id: "s1",
    external_id: "arxiv:2601.12345",
    source_type: "arxiv",
    title: "Hybrid RAG_Bench & 100% Accuracy #1",
    authors: ["Ada Lovelace", "Grace Hopper"],
    published_year: 2026,
    citation_count: 42,
    url: "https://arxiv.org/abs/2601.12345",
    pdf_url: "https://arxiv.org/pdf/2601.12345.pdf",
    abstract: "Test abstract.",
    parsed_full_text: true,
    approved_by_user: true,
    created_at: "2026-11-29T12:00:00Z",
    ...overrides,
  };
}

describe("Phase 3 - BibTeX & Markdown Exporters", () => {
  it("escapes special LaTeX characters cleanly", () => {
    assert.equal(
      escapeBibTeX("R&D 100% _fast_ #1 $cost"),
      "R\\&D 100\\% \\_fast\\_ \\#1 \\$cost",
    );
  });

  it("generates deterministic citation keys and handles collisions", () => {
    const used = new Set<string>();
    const s1 = makeSource({ title: "Hybrid Retrieval Systems" });
    const s2 = makeSource({ id: "s2", title: "Hybrid Retrieval Benchmark" });
    assert.equal(makeCitationKey(s1, used), "lovelace2026hybrid");
    assert.equal(makeCitationKey(s2, used), "lovelace2026hybrida");
  });

  it("formats valid BibTeX entries for arXiv and web sources", () => {
    const bib = generateBibTeX([
      makeSource(),
      makeSource({
        id: "s2",
        external_id: "web:https://example.com/post",
        source_type: "web",
        title: "Production pgvector Notes",
        authors: [],
        published_year: null,
        url: "https://example.com/post",
      }),
    ]);

    assert.match(bib, /@article\{lovelace2026hybrid,/);
    assert.match(bib, /RAG\\_Bench \\& 100\\% Accuracy \\#1/);
    assert.match(bib, /author = \{Ada Lovelace and Grace Hopper\}/);
    assert.match(bib, /eprint = \{2601\.12345\}/);
    assert.match(bib, /archivePrefix = \{arXiv\}/);
    assert.match(bib, /@misc\{anonndproduction,/);
  });

  it("generates a complete Markdown dossier including quotes and verification ratio", () => {
    const job: JobDetail = {
      id: "job-exp-1",
      topic: "Hybrid Retrieval Study",
      status: "completed",
      config: {},
      loop_count: 1,
      evidence_score: 9.0,
      total_tokens: 12000,
      estimated_cost_usd: "0.006",
      error_message: null,
      created_at: "2026-11-29T12:00:00Z",
      updated_at: "2026-11-29T12:02:00Z",
      sources: [makeSource()],
      final_report: {
        topic: "Hybrid Retrieval Study",
        executive_summary: "RRF consistently improves scientific recall.",
        findings: [
          {
            claim: "Combining HNSW with lexical ranking improves Recall@10.",
            confidence: 0.92,
            limitations: "Small benchmark size.",
            citations: [
              {
                chunk_id: "chunk-uuid-1",
                external_id: "arxiv:2601.12345",
                source_title: "Hybrid RAG_Bench & 100% Accuracy #1",
                section_title: "Results",
                page_number: 4,
                supporting_quote: "Mean Recall@10 improved by 9.4%.",
              },
            ],
          },
        ],
        hypotheses: [
          {
            title: "Adaptive RRF",
            statement: "Entropy-weighted RRF beats static k=60.",
            rationale: "Rare tokens need stronger lexical weight.",
            testable_prediction: "MRR@10 improves by >3%.",
            supporting_external_ids: ["arxiv:2601.12345"],
            novelty_score: 8.5,
          },
        ],
        open_research_questions: ["Does reranking beat RRF past 1M chunks?"],
        contradictions_or_gaps: ["Limited multi-hop benchmarks."],
        citation_verification: {
          total_citations_checked: 1,
          valid_citations: 1,
          invalid_chunk_ids: [],
          mismatched_external_ids: [],
          uncited_findings_count: 0,
          invalid_hypothesis_external_ids: [],
          integrity_ratio: 1.0,
          passed: true,
        },
        critic_verdict: {
          passed: true,
          evidence_score: 9.0,
          citation_accuracy_score: 10.0,
          rationale: "Well grounded.",
        },
        loop_count: 1,
        evidence_score: 9.0,
      },
    };

    const md = generateMarkdownReport(job);
    assert.match(md, /# Hybrid Retrieval Study/);
    assert.match(md, /1\/1 verified/);
    assert.match(md, /Mean Recall@10 improved by 9\.4%\./);
    assert.match(md, /chunk-uuid-1/);
    assert.match(md, /## Generated Scientific Hypotheses/);
    assert.match(md, /## References/);
  });

  it("slugifies topic titles safely for filenames", () => {
    assert.equal(slugifyFilename("Hybrid RAG: pgvector + BM25!"), "hybrid-rag-pgvector-bm25");
  });

  it("exports comparison matrix rows as RFC-4180 escaped CSV", () => {
    const csv = generateComparisonCsv([
      {
        external_id: "arxiv:2601.12345",
        paper_title: 'Paper "Alpha", v2',
        methodology: "HNSW + GIN",
        datasets_or_benchmarks: "SciFact",
        key_results: "+9.4% Recall@10",
        limitations: "Small corpus",
      },
    ]);
    assert.match(csv, /^Paper Title,External ID,Methodology,Datasets \/ Benchmarks,Key Results,Limitations/);
    assert.match(csv, /"Paper ""Alpha"", v2","arxiv:2601\.12345"/);
  });

  it("escapes braces, caret, tilde, and URL special characters cleanly", () => {
    const escaped = escapeBibTeX("A\\B {C} ^ ~ & % _ # $");
    assert.equal(escaped, "A\\textbackslash{}B \\{C\\} \\^{} \\~{} \\& \\% \\_ \\# \\$");
    const bib = generateBibTeX([
      makeSource({ url: "https://example.com/a%20b#frag{x}" }),
    ]);
    assert.match(bib, /url = \{https:\/\/example\.com\/a\\%20b\\#frag\\\{x\\\}\}/);
  });

  it("keeps citation keys strictly alphanumeric past 26 collisions", () => {
    const used = new Set<string>();
    const keys: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      keys.push(makeCitationKey(makeSource({ id: `s-${i}`, title: "Hybrid Search" }), used));
    }
    assert.equal(new Set(keys).size, 30);
    for (const k of keys) {
      assert.match(k, /^[a-z0-9]+$/);
    }
    assert.equal(keys[26], "lovelace2026hybridz");
    assert.equal(keys[27], "lovelace2026hybridaa");
  });

  it("neutralizes spreadsheet formula injection in CSV export", () => {
    const csv = generateComparisonCsv([
      {
        external_id: "arxiv:1",
        paper_title: "=CMD|' /C calc'!A0",
        methodology: "+SUM(A1:A2)",
        datasets_or_benchmarks: "-1+2",
        key_results: "@HYPERLINK(\"http://evil\")",
        limitations: "\t=1+1",
      },
    ]);
    assert.match(csv, /"'=CMD\|' \/C calc'!A0"/);
    assert.match(csv, /"'\+SUM\(A1:A2\)"/);
    assert.match(csv, /"'-1\+2"/);
    assert.match(csv, /"'@HYPERLINK/);
    assert.match(csv, /"'\t=1\+1"/);
  });

  it("sanitizes malicious URLs and escapes brackets in Markdown References", () => {
    const job: JobDetail = {
      id: "job-md-sec",
      topic: "Security Test",
      status: "completed",
      config: {},
      loop_count: 0,
      evidence_score: 8.0,
      total_tokens: 100,
      estimated_cost_usd: "0.001",
      error_message: null,
      created_at: "2026-11-29T12:00:00Z",
      updated_at: "2026-11-29T12:00:00Z",
      sources: [
        makeSource({
          external_id: "web:evil",
          source_type: "web",
          title: "Evil [Link](https://bad.example)\nNext",
          authors: ["Mallory [Author]"],
          url: "javascript:alert(1)",
        }),
        makeSource({
          id: "s-parens",
          external_id: "arxiv:2601.99999",
          title: "Paren URL Paper",
          url: "https://example.com/paper_(v2)",
        }),
      ],
      final_report: {
        topic: "Security Test",
        executive_summary: "Testing safe Markdown reference export.",
        findings: [],
        hypotheses: [],
        open_research_questions: [],
        contradictions_or_gaps: [],
        citation_verification: {
          total_citations_checked: 0,
          valid_citations: 0,
          invalid_chunk_ids: [],
          mismatched_external_ids: [],
          uncited_findings_count: 0,
          invalid_hypothesis_external_ids: [],
          integrity_ratio: 1.0,
          passed: true,
        },
        critic_verdict: {
          passed: true,
          evidence_score: 8.0,
          rationale: "OK.",
        },
        loop_count: 0,
        evidence_score: 8.0,
      },
    };
    const md = generateMarkdownReport(job);
    assert.doesNotMatch(md, /javascript:/i);
    assert.match(md, /Evil \\\[Link\\\]\\\(https:\/\/bad\.example\\\) Next/);
    assert.match(md, /Mallory \\\[Author\\\]/);
    assert.match(md, /https:\/\/example\.com\/paper_%28v2%29/);
  });
});
