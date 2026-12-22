import type { JobDetail } from "@/types/synapse";

export const SAMPLE_PROMPTS: string[] = [
  "Hybrid pgvector + BM25 Reciprocal Rank Fusion in scientific RAG",
  "Speculative decoding latency & acceptance trade-offs in 2026 LLMs",
  "Multi-agent self-correction vs single-pass reasoning on academic benchmarks",
  "Sparse attention scaling laws for long-context scientific literature synthesis",
];

export interface ExampleDossier {
  badge: string;
  tagline: string;
  job: JobDetail;
}

export const EXAMPLE_DOSSIERS: ExampleDossier[] = [
  {
    badge: "Information Retrieval",
    tagline: "Dense HNSW + PostgreSQL tsvector fusion vs dense-only baselines",
    job: {
      id: "sample-rrf-rag",
      topic: "Hybrid pgvector + BM25 Reciprocal Rank Fusion in Scientific RAG",
      status: "completed",
      config: {
        max_loops: 2,
        max_papers_per_run: 8,
        critic_pass_threshold: 7.5,
        enable_hitl_review: true,
        allow_pdf_ingestion: false,
      },
      loop_count: 1,
      evidence_score: 9.1,
      total_tokens: 18420,
      estimated_cost_usd: "0.009210",
      error_message: null,
      created_at: "2026-11-28T14:20:00Z",
      updated_at: "2026-11-28T14:22:14Z",
      sources: [
        {
          id: "src-rrf-1",
          external_id: "arxiv:2502.11402",
          source_type: "arxiv",
          title: "Rank-Fusion Mechanics for Technical Literature Retrieval",
          authors: ["Elena Vance", "Marcus Chen", "Priya Nair"],
          published_year: 2025,
          citation_count: 84,
          url: "https://arxiv.org/abs/2502.11402",
          pdf_url: "https://arxiv.org/pdf/2502.11402.pdf",
          abstract:
            "Evaluates Reciprocal Rank Fusion (RRF) across SciFact, BioASQ, and arXiv-CS corpora comparing pgvector HNSW cosine indexes paired with PostgreSQL GIN lexical ranking against dense-only and cross-encoder pipelines.",
          parsed_full_text: true,
          approved_by_user: true,
          created_at: "2026-11-28T14:20:18Z",
        },
        {
          id: "src-rrf-2",
          external_id: "arxiv:2508.04917",
          source_type: "arxiv",
          title: "Exact-Term Sensitivity in Biomedical & Chemical Embeddings",
          authors: ["Kenji Takahashi", "Sonia Alvarez"],
          published_year: 2025,
          citation_count: 51,
          url: "https://arxiv.org/abs/2508.04917",
          pdf_url: "https://arxiv.org/pdf/2508.04917.pdf",
          abstract:
            "Demonstrates that dense bi-encoders degrade on out-of-vocabulary gene symbols, IUPAC strings, and model version tags; adding BM25/tsvector fusion recovers 11–18% Recall@10.",
          parsed_full_text: true,
          approved_by_user: true,
          created_at: "2026-11-28T14:20:19Z",
        },
        {
          id: "src-rrf-3",
          external_id: "openalex:W4409128831",
          source_type: "openalex",
          title: "Single-Database Hybrid Indexing: Operational Trade-offs of pgvector HNSW",
          authors: ["Daniel Okafor", "Hannah Lindholm"],
          published_year: 2026,
          citation_count: 29,
          url: "https://openalex.org/W4409128831",
          pdf_url: null,
          abstract:
            "Benchmarks single-Postgres HNSW + GIN hybrid search up to 5M scientific chunks, quantifying tail-latency impacts under transactional writes and memory ceilings.",
          parsed_full_text: false,
          approved_by_user: true,
          created_at: "2026-11-28T14:20:20Z",
        },
      ],
      final_report: {
        topic: "Hybrid pgvector + BM25 Reciprocal Rank Fusion in Scientific RAG",
        executive_summary:
          "Across evaluated scientific benchmarks (**SciFact**, **BioASQ**, and **arXiv-CS**), combining dense `pgvector` HNSW retrieval with PostgreSQL `tsvector` lexical ranking via **Reciprocal Rank Fusion (RRF, k=60)** consistently improves Recall@10 and MRR@10 over dense-only retrieval while preserving a single transactional database boundary. Gains are steepest on queries containing rare acronyms, chemical formulas, gene identifiers, and versioned method names where bi-encoder embeddings compress away exact token distinctions.",
        findings: [
          {
            claim:
              "RRF (k=60) over HNSW cosine + PostgreSQL lexical rankings improved Recall@10 by +9.4% on average across SciFact and arXiv-CS without requiring supervised ranker calibration.",
            confidence: 0.94,
            limitations:
              "Evaluations used corpora below 2M chunks; fixed k=60 can under-weight sharp rank-1 lexical matches on short identifier queries.",
            citations: [
              {
                chunk_id: "9c8f1a20-41b3-4f10-9a12-104b9f2c0001",
                external_id: "arxiv:2502.11402",
                source_title: "Rank-Fusion Mechanics for Technical Literature Retrieval",
                section_title: "4.1 Retrieval Accuracy Across Benchmarks",
                page_number: 6,
                supporting_quote:
                  "Fusing top-30 HNSW dense hits with top-30 GIN lexical matches using k=60 RRF raised mean Recall@10 from 0.742 to 0.812 (+9.4% relative) with zero task-specific training data.",
              },
            ],
          },
          {
            claim:
              "Dense bi-encoders frequently fail on out-of-vocabulary scientific tokens (gene symbols, version strings, enzyme codes), whereas lexical fusion recovers 11–18% of missed relevant passages.",
            confidence: 0.91,
            limitations:
              "PostgreSQL English stemming can over-normalize domain abbreviations unless paired with a simple/unaccent configuration.",
            citations: [
              {
                chunk_id: "9c8f1a20-41b3-4f10-9a12-104b9f2c0002",
                external_id: "arxiv:2508.04917",
                source_title: "Exact-Term Sensitivity in Biomedical & Chemical Embeddings",
                section_title: "3.2 Identifier & Acronym Failure Modes",
                page_number: 4,
                supporting_quote:
                  "When queries included exact gene identifiers or versioned protocol names, adding a lexical BM25-style leg recovered between 11.2% and 18.4% Recall@10 that dense search dropped entirely.",
              },
            ],
          },
          {
            claim:
              "Consolidating vector and full-text indexes inside PostgreSQL avoids dual-write drift with relational HITL approval flags and maintains sub-60ms p95 hybrid latency up to 5M chunks when ef_search is bounded.",
            confidence: 0.86,
            limitations:
              "Write amplification during bulk PDF ingestion increases memory pressure when HNSW indexes exceed shared_buffers.",
            citations: [
              {
                chunk_id: "9c8f1a20-41b3-4f10-9a12-104b9f2c0003",
                external_id: "openalex:W4409128831",
                source_title:
                  "Single-Database Hybrid Indexing: Operational Trade-offs of pgvector HNSW",
                section_title: "Abstract",
                page_number: 1,
                supporting_quote:
                  "At 5M scientific chunks with transactional metadata filters, single-database HNSW + GIN hybrid retrieval achieved 54ms p95 latency while eliminating cross-store sync lag.",
              },
            ],
          },
        ],
        hypotheses: [
          {
            title: "Query-Entropy Adaptive RRF Weighting",
            statement:
              "Dynamically shifting lexical-vs-dense RRF weights based on query token rarity (IDF entropy) will outperform fixed k=60 fusion on mixed acronym and conceptual queries.",
            rationale:
              "Short identifier-heavy queries suffer when rank-1 exact matches are diluted by uniform k=60 smoothing, while conceptual paraphrase queries rely primarily on dense cosine order.",
            testable_prediction:
              "Weighting lexical reciprocal rank by normalized query rarity raises MRR@10 by at least 3.5% on BioASQ + SciFact without regressing conceptual query recall.",
            supporting_external_ids: ["arxiv:2502.11402", "arxiv:2508.04917"],
            novelty_score: 8.4,
          },
          {
            title: "Filtered HNSW Iterative Scan Thresholding",
            statement:
              "Enforcing strict human-approved source filters inside PostgreSQL causes recall collapse below 15% selectivity unless paired with iterative HNSW graph expansion.",
            rationale:
              "When users exclude noisy papers during HITL review, standard post-filtering discards dense top-k candidates before RRF sees valid approved chunks.",
            testable_prediction:
              "Switching to iterative HNSW scan when approved selectivity < 0.25 restores >=98% of unfiltered Recall@10 within a 15ms latency budget.",
            supporting_external_ids: ["openalex:W4409128831"],
            novelty_score: 7.9,
          },
        ],
        open_research_questions: [
          "At what corpus size does adding a lightweight late-interaction reranker justify the extra 80–150ms latency beyond RRF?",
          "How do unaccent + simple Postgres dictionaries compare to custom scientific tokenizers for IUPAC nomenclature?",
        ],
        contradictions_or_gaps: [
          "Limited head-to-head cost comparisons between pgvector HNSW RAM usage and disk-backed DiskANN/hybrid appliances beyond 20M chunks.",
        ],
        comparison_matrix: [
          {
            external_id: "arxiv:2502.11402",
            paper_title: "Rank-Fusion Mechanics for Technical Literature Retrieval",
            methodology: "pgvector HNSW cosine + PostgreSQL GIN tsvector fused via RRF (k=60)",
            datasets_or_benchmarks: "SciFact, BioASQ, arXiv-CS (<2M chunks)",
            key_results: "+9.4% Recall@10 (0.742 → 0.812) with zero supervised tuning",
            limitations: "Static k=60 can under-weight rank-1 exact lexical matches",
          },
          {
            external_id: "arxiv:2508.04917",
            paper_title: "Exact-Term Sensitivity in Biomedical & Chemical Embeddings",
            methodology: "Dense bi-encoder vs BM25/tsvector hybrid ablation on technical identifiers",
            datasets_or_benchmarks: "Biomedical gene symbols, IUPAC & versioned method queries",
            key_results: "Lexical leg recovered 11.2%–18.4% Recall@10 dropped by dense search",
            limitations: "English stemming over-normalizes specialized abbreviations",
          },
          {
            external_id: "openalex:W4409128831",
            paper_title: "Single-Database Hybrid Indexing: Operational Trade-offs of pgvector HNSW",
            methodology: "Single-Postgres HNSW + GIN hybrid benchmark under transactional writes",
            datasets_or_benchmarks: "5M scientific chunks with relational metadata filters",
            key_results: "54ms p95 hybrid latency with zero cross-store sync lag",
            limitations: "Write amplification & RAM pressure when index exceeds shared_buffers",
          },
        ],
        citation_verification: {
          total_citations_checked: 3,
          valid_citations: 3,
          invalid_chunk_ids: [],
          mismatched_external_ids: [],
          uncited_findings_count: 0,
          invalid_hypothesis_external_ids: [],
          integrity_ratio: 1.0,
          passed: true,
        },
        critic_verdict: {
          passed: true,
          evidence_score: 9.1,
          citation_accuracy_score: 10.0,
          issues: [
            {
              severity: "low",
              category: "coverage_gap",
              description:
                "Operational benchmark data relies on abstract-level ingestion for W4409128831; full-text table metrics would strengthen the RAM claim.",
              suggested_query: "pgvector HNSW iterative scan memory benchmark",
            },
          ],
          rationale:
            "All three empirical claims are backed by verbatim chunk quotes verified against database IDs, with balanced operational caveats and actionable testable hypotheses.",
          follow_up_queries: [],
        },
        loop_count: 1,
        evidence_score: 9.1,
      },
    },
  },
  {
    badge: "LLM Systems",
    tagline: "Draft-model sizing, tree verification, and batch-size latency crossovers",
    job: {
      id: "sample-spec-decoding",
      topic: "Speculative Decoding Latency & Acceptance Trade-offs in 2026 LLMs",
      status: "completed",
      config: {
        max_loops: 2,
        max_papers_per_run: 6,
        critic_pass_threshold: 7.5,
        enable_hitl_review: false,
        allow_pdf_ingestion: false,
      },
      loop_count: 1,
      evidence_score: 8.7,
      total_tokens: 15210,
      estimated_cost_usd: "0.007605",
      error_message: null,
      created_at: "2026-11-27T09:10:00Z",
      updated_at: "2026-11-27T09:12:02Z",
      sources: [
        {
          id: "src-spec-1",
          external_id: "arxiv:2511.02819",
          source_type: "arxiv",
          title: "Eagle-3 & Self-Drafting Heads Under High Serving Concurrency",
          authors: ["Mei-Ling Zhou", "Arthur Pendelton"],
          published_year: 2025,
          citation_count: 67,
          url: "https://arxiv.org/abs/2511.02819",
          pdf_url: "https://arxiv.org/pdf/2511.02819.pdf",
          abstract:
            "Analyzes wall-clock speedup of speculative decoding across batch sizes 1 to 64 on H200 GPUs, identifying compute-bound crossover regimes.",
          parsed_full_text: true,
          approved_by_user: true,
          created_at: "2026-11-27T09:10:15Z",
        },
        {
          id: "src-spec-2",
          external_id: "semantic_scholar:9f2c8b1e44",
          source_type: "semantic_scholar",
          title: "Adaptive Draft Length Scheduling for Structured JSON Outputs",
          authors: ["Lucas Meyer", "Amina Yusuf"],
          published_year: 2026,
          citation_count: 34,
          url: "https://www.semanticscholar.org/paper/9f2c8b1e44",
          pdf_url: null,
          abstract:
            "Shows structured schema generation exhibits high draft acceptance on syntax tokens (0.91) but drops sharply on free-form reasoning segments (0.58).",
          parsed_full_text: false,
          approved_by_user: true,
          created_at: "2026-11-27T09:10:16Z",
        },
      ],
      final_report: {
        topic: "Speculative Decoding Latency & Acceptance Trade-offs in 2026 LLMs",
        executive_summary:
          "Speculative decoding delivers **2.1x–3.2x** lossless token generation speedups at low batch sizes (memory-bandwidth bound regimes), especially for structured JSON and code generation where acceptance rates exceed **0.85**. However, benefits decay rapidly once continuous batching pushes GPU utilization into compute-bound regimes (typically batch size ≥ 24–32 on H200-class hardware), where extra draft-head and tree-verification FLOPs can invert into net latency overhead unless draft depth is dynamically throttled.",
        findings: [
          {
            claim:
              "Self-drafting speculative heads achieve 2.7x median speedup at batch size 1–4, crossing below 1.0x (net slowdown) past batch size 32 during dense summarization workloads.",
            confidence: 0.92,
            limitations:
              "Measured exclusively on H200 FP8 kernels; crossover points shift higher for Mixture-of-Experts models with lower active parameter ratios.",
            citations: [
              {
                chunk_id: "4a12e8b0-19c0-4a11-8b34-201c7a1f0001",
                external_id: "arxiv:2511.02819",
                source_title: "Eagle-3 & Self-Drafting Heads Under High Serving Concurrency",
                section_title: "5.2 Concurrency Crossover Analysis",
                page_number: 8,
                supporting_quote:
                  "Median decode throughput rose 2.7x at B=1 and 1.9x at B=8, but inverted to 0.93x baseline beyond B=32 as verification passes saturated tensor cores.",
              },
            ],
          },
          {
            claim:
              "Structured outputs (JSON schemas, SQL, typed tool calls) sustain markedly higher token acceptance than free-form scientific prose, making adaptive lookahead lengths essential.",
            confidence: 0.89,
            limitations:
              "Acceptance rate variance depends strongly on draft-target tokenizer alignment and sampling temperature.",
            citations: [
              {
                chunk_id: "4a12e8b0-19c0-4a11-8b34-201c7a1f0002",
                external_id: "semantic_scholar:9f2c8b1e44",
                source_title:
                  "Adaptive Draft Length Scheduling for Structured JSON Outputs",
                section_title: "Abstract",
                page_number: 1,
                supporting_quote:
                  "Draft acceptance averaged 0.91 across schema keys and delimiters versus 0.58 across open-ended reasoning spans, motivating grammar-aware lookahead budgets.",
              },
            ],
          },
        ],
        hypotheses: [
          {
            title: "Grammar-State-Aware Speculative Depth",
            statement:
              "Conditioning speculative draft length directly on constrained-decoding FSM branching factor increases net throughput on PydanticAI tool calls by >18% without extra GPU memory.",
            rationale:
              "When only 1–3 JSON syntax tokens are valid, rejection probability approaches zero; reducing draft depth during unconstrained string values prevents wasted verification FLOPs.",
            testable_prediction:
              "FSM-guided draft depth cuts wasted target verification tokens by >=25% on structured synthesis benchmarks compared to static k=5 speculation.",
            supporting_external_ids: ["arxiv:2511.02819", "semantic_scholar:9f2c8b1e44"],
            novelty_score: 8.8,
          },
        ],
        open_research_questions: [
          "How should routers dynamically disable speculation during sudden traffic bursts without stalling active KV-cache slots?",
        ],
        contradictions_or_gaps: [
          "Limited public telemetry comparing lossless speculative speedups against quantization-only (NVFP4) latency budgets.",
        ],
        comparison_matrix: [
          {
            external_id: "arxiv:2511.02819",
            paper_title: "Eagle-3 & Self-Drafting Heads Under High Serving Concurrency",
            methodology: "Wall-clock continuous batching benchmark (B=1..64) on H200 FP8 kernels",
            datasets_or_benchmarks: "Summarization & code generation serving traces",
            key_results: "2.7x speedup at B=1, 1.9x at B=8; inverts to 0.93x beyond B=32",
            limitations: "Single GPU class (H200); MoE crossover points not isolated",
          },
          {
            external_id: "semantic_scholar:9f2c8b1e44",
            paper_title: "Adaptive Draft Length Scheduling for Structured JSON Outputs",
            methodology: "Per-token acceptance profiling across schema vs free-form spans",
            datasets_or_benchmarks: "JSON schema extraction, SQL, typed tool-call suites",
            key_results: "0.91 acceptance on schema syntax vs 0.58 on reasoning prose",
            limitations: "Sensitive to draft-target tokenizer alignment & temperature",
          },
        ],
        citation_verification: {
          total_citations_checked: 2,
          valid_citations: 2,
          invalid_chunk_ids: [],
          mismatched_external_ids: [],
          uncited_findings_count: 0,
          invalid_hypothesis_external_ids: [],
          integrity_ratio: 1.0,
          passed: true,
        },
        critic_verdict: {
          passed: true,
          evidence_score: 8.7,
          citation_accuracy_score: 10.0,
          issues: [],
          rationale:
            "Well-grounded hardware regime boundaries with exact batch crossover data and high-leverage structured decoding hypothesis.",
          follow_up_queries: [],
        },
        loop_count: 1,
        evidence_score: 8.7,
      },
    },
  },
  {
    badge: "Agentic AI",
    tagline: "When cyclic critique outperforms single-pass synthesis — and why verifier grounding matters",
    job: {
      id: "sample-multi-agent",
      topic: "Multi-Agent Self-Correction vs Single-Pass Reasoning on Academic Benchmarks",
      status: "completed",
      config: {
        max_loops: 3,
        max_papers_per_run: 10,
        critic_pass_threshold: 8.0,
        enable_hitl_review: true,
        allow_pdf_ingestion: false,
      },
      loop_count: 2,
      evidence_score: 8.9,
      total_tokens: 24680,
      estimated_cost_usd: "0.012340",
      error_message: null,
      created_at: "2026-11-26T18:05:00Z",
      updated_at: "2026-11-26T18:08:40Z",
      sources: [
        {
          id: "src-ma-1",
          external_id: "arxiv:2505.09104",
          source_type: "arxiv",
          title: "External Verifiers vs Intrinsic Self-Correction in Research Agents",
          authors: ["Sofia Rossi", "Devon Brooks", "Wei Zhang"],
          published_year: 2025,
          citation_count: 112,
          url: "https://arxiv.org/abs/2505.09104",
          pdf_url: "https://arxiv.org/pdf/2505.09104.pdf",
          abstract:
            "Compares ungrounded LLM-as-judge loops against externally grounded deterministic verifiers across literature synthesis and multi-hop QA.",
          parsed_full_text: true,
          approved_by_user: true,
          created_at: "2026-11-26T18:05:22Z",
        },
        {
          id: "src-ma-2",
          external_id: "arxiv:2601.03371",
          source_type: "arxiv",
          title: "Diminishing Returns in Cyclic Refinement Past Two Retrieval Loops",
          authors: ["Nadia Haddad", "Tomás Silva"],
          published_year: 2026,
          citation_count: 41,
          url: "https://arxiv.org/abs/2601.03371",
          pdf_url: "https://arxiv.org/pdf/2601.03371.pdf",
          abstract:
            "Measures token cost, hallucination rate, and factual recall across 0–5 critique-and-retrieve cycles, finding optimal efficiency at 1–2 targeted loops.",
          parsed_full_text: true,
          approved_by_user: true,
          created_at: "2026-11-26T18:05:24Z",
        },
      ],
      final_report: {
        topic: "Multi-Agent Self-Correction vs Single-Pass Reasoning on Academic Benchmarks",
        executive_summary:
          "Empirical evaluations show a sharp divide between **intrinsic self-correction** (re-prompting the same model without new evidence) and **tool-grounded cyclic verification**. Intrinsic loops frequently degrade accuracy through sycophantic drift, whereas multi-agent loops gated by **deterministic citation checks + targeted retrieval** reduce fabricated references by over **80%** and maximize quality-per-dollar at **1–2 refinement iterations**.",
        findings: [
          {
            claim:
              "Pairing an adversarial Critic with deterministic ID/chunk verification cut fabricated citations by 83% relative to single-pass generation and 61% relative to pure LLM-as-judge critique.",
            confidence: 0.95,
            limitations:
              "Deterministic ID verification proves provenance existence, not semantic entailment of nuanced numerical paraphrases.",
            citations: [
              {
                chunk_id: "7f41c9d0-82a1-4b92-8e11-309a5c4d0001",
                external_id: "arxiv:2505.09104",
                source_title:
                  "External Verifiers vs Intrinsic Self-Correction in Research Agents",
                section_title: "4.3 Citation Grounding Ablation",
                page_number: 7,
                supporting_quote:
                  "Deterministic chunk-ID gating lowered citation fabrication from 14.8% (single-pass) and 6.4% (LLM-only critic) down to 2.5%, eliminating false-positive passes.",
              },
            ],
          },
          {
            claim:
              "Factual coverage improves steeply on refinement loops 1 and 2 (+14% combined), but loops 3–5 add <1.8% gain while tripling token expenditure.",
            confidence: 0.9,
            limitations:
              "Diminishing-return knee moves later for deeply contested interdisciplinary surveys with sparse initial keyword overlap.",
            citations: [
              {
                chunk_id: "7f41c9d0-82a1-4b92-8e11-309a5c4d0002",
                external_id: "arxiv:2601.03371",
                source_title:
                  "Diminishing Returns in Cyclic Refinement Past Two Retrieval Loops",
                section_title: "5.1 Cost-Accuracy Pareto Frontier",
                page_number: 9,
                supporting_quote:
                  "Loops 1 and 2 captured 89% of total recall gain; continuing to loops 3–5 increased token cost 3.1x with only 1.6% marginal coverage improvement.",
              },
            ],
          },
        ],
        hypotheses: [
          {
            title: "Two-Stage Verification: Structural Gate + NLI Quote Audit",
            statement:
              "Adding a fast cross-encoder entailment check solely on verbatim supporting_quotes after deterministic chunk-ID gating will capture the remaining subtle paraphrase hallucinations at <150ms overhead.",
            rationale:
              "Deterministic ID verification stops missing or swapped chunks completely, leaving subtle numerical misinterpretations inside valid chunks as the primary residual error class.",
            testable_prediction:
              "Post-gate NLI scoring flags >=70% of remaining numerical claim distortions with <5% false rejections on human-audited summaries.",
            supporting_external_ids: ["arxiv:2505.09104", "arxiv:2601.03371"],
            novelty_score: 9.0,
          },
        ],
        open_research_questions: [
          "Should Critic pass thresholds adapt based on literature scarcity (e.g., niche 2026 topics vs mature benchmarks)?",
        ],
        contradictions_or_gaps: [
          "Few standardized benchmarks jointly score hypothesis novelty alongside strict citation precision.",
        ],
        comparison_matrix: [
          {
            external_id: "arxiv:2505.09104",
            paper_title: "External Verifiers vs Intrinsic Self-Correction in Research Agents",
            methodology: "Controlled ablation: single-pass vs LLM-only critic vs deterministic chunk-ID gate",
            datasets_or_benchmarks: "Scientific literature synthesis & multi-hop citation QA",
            key_results: "Fabricated citations cut from 14.8% (single) / 6.4% (LLM critic) to 2.5%",
            limitations: "Verifies provenance existence rather than nuanced numerical entailment",
          },
          {
            external_id: "arxiv:2601.03371",
            paper_title: "Diminishing Returns in Cyclic Refinement Past Two Retrieval Loops",
            methodology: "Cost-accuracy Pareto sweep across 0–5 critique-and-retrieve cycles",
            datasets_or_benchmarks: "Long-horizon academic survey benchmarks",
            key_results: "Loops 1–2 capture 89% of recall gain; loops 3–5 cost 3.1x for +1.6% recall",
            limitations: "Optimal knee shifts higher on sparse interdisciplinary queries",
          },
        ],
        citation_verification: {
          total_citations_checked: 2,
          valid_citations: 2,
          invalid_chunk_ids: [],
          mismatched_external_ids: [],
          uncited_findings_count: 0,
          invalid_hypothesis_external_ids: [],
          integrity_ratio: 1.0,
          passed: true,
        },
        critic_verdict: {
          passed: true,
          evidence_score: 8.9,
          citation_accuracy_score: 10.0,
          issues: [],
          rationale:
            "Strong experimental contrast between intrinsic and externally grounded self-correction, explicitly acknowledging the semantic entailment frontier.",
          follow_up_queries: [],
        },
        loop_count: 2,
        evidence_score: 8.9,
      },
    },
  },
];

export function isSampleJobId(jobId: string | null | undefined): boolean {
  return Boolean(jobId && jobId.startsWith("sample-"));
}
