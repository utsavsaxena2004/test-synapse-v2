"use client";

import {
  AlertCircle,
  Bot,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  User,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { SynapseApiError, getJobChatHistory, sendJobChatMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { ChatMessage, CitationRef } from "@/types/synapse";

const SUGGESTED_QUESTIONS = [
  "Which papers show the strongest quantitative results?",
  "What are the main methodological limitations across the approved sources?",
  "Where do the retrieved sources disagree or leave open gaps?",
  "What experiment should I run next based on these findings?",
];

interface DossierChatPanelProps {
  jobId: string;
  onInspectCitation: (citation: CitationRef) => void;
}

export function DossierChatPanel({
  jobId,
  onInspectCitation,
}: DossierChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const activeJobIdRef = useRef<string>(jobId);
  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    activeJobIdRef.current = jobId;
    requestSeqRef.current += 1;
    let active = true;
    setLoadingHistory(true);
    setSending(false);
    setError(null);
    setMessages([]);

    void (async () => {
      try {
        const res = await getJobChatHistory(jobId);
        if (active && activeJobIdRef.current === jobId) {
          setMessages(res.messages);
        }
      } catch (err) {
        if (active && activeJobIdRef.current === jobId) {
          setError(
            err instanceof SynapseApiError
              ? err.detail
              : "Could not load chat history.",
          );
        }
      } finally {
        if (active && activeJobIdRef.current === jobId) {
          setLoadingHistory(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [jobId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length, sending]);

  async function submitQuestion(text: string) {
    const cleaned = text.trim();
    if (cleaned.length < 2 || sending) return;
    const reqJobId = jobId;
    const reqSeq = ++requestSeqRef.current;
    setSending(true);
    setError(null);
    setQuestion("");

    try {
      const turn = await sendJobChatMessage(reqJobId, cleaned);
      if (activeJobIdRef.current !== reqJobId || requestSeqRef.current !== reqSeq) {
        return;
      }
      setMessages((prev) => [
        ...prev,
        turn.user_message,
        turn.assistant_message,
      ]);
    } catch (err) {
      if (activeJobIdRef.current !== reqJobId || requestSeqRef.current !== reqSeq) {
        return;
      }
      setQuestion(cleaned);
      setError(
        err instanceof SynapseApiError
          ? err.retryAfter
            ? `${err.detail} (Retry in ~${err.retryAfter}s.)`
            : err.detail
          : err instanceof Error
            ? err.message
            : "Could not send follow-up question.",
      );
    } finally {
      if (activeJobIdRef.current === reqJobId && requestSeqRef.current === reqSeq) {
        setSending(false);
      }
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await submitQuestion(question);
  }

  return (
    <div className="flex flex-col rounded-xl border border-slate-800/80 bg-slate-950/50">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
          <MessageSquare className="h-3.5 w-3.5 text-cyan-400" />
          Ask This Dossier
        </div>
        <span className="text-[11px] text-slate-400">
          Grounded in approved pgvector chunks
        </span>
      </div>

      <div className="max-h-[440px] min-h-[240px] space-y-4 overflow-y-auto p-4">
        {loadingHistory ? (
          <div className="flex items-center justify-center py-12 text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-cyan-400" />
            Loading conversation...
          </div>
        ) : messages.length === 0 ? (
          <div className="space-y-4 py-4">
            <div className="text-center">
              <Sparkles className="mx-auto mb-2 h-5 w-5 text-cyan-400" />
              <p className="text-sm font-medium text-slate-200">
                Ask follow-up questions over the indexed papers
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
                Every response runs hybrid vector + lexical search over this
                job&apos;s approved chunks and strips any unverified citation IDs.
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTED_QUESTIONS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void submitQuestion(prompt)}
                  className="rounded-full border border-slate-700/80 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 transition hover:border-cyan-500/45 hover:bg-cyan-500/10 hover:text-cyan-200"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            const isUnverified =
              !isUser &&
              (msg.grounded === false || !msg.citations || msg.citations.length === 0);
            return (
              <div
                key={msg.id}
                className={cn(
                  "flex gap-2.5",
                  isUser ? "justify-end" : "justify-start",
                )}
              >
                {!isUser && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
                    <Bot className="h-3.5 w-3.5" />
                  </div>
                )}

                <div
                  className={cn(
                    "max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed",
                    isUser
                      ? "border border-cyan-500/30 bg-cyan-500/15 text-slate-100"
                      : "border border-slate-800 bg-[#0f1520] text-slate-200",
                  )}
                >
                  {isUser ? (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  ) : (
                    <>
                      <div className="markdown-prose text-sm">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {msg.content}
                        </ReactMarkdown>
                      </div>

                      {msg.citations && msg.citations.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-800/80 pt-2.5">
                          {msg.citations.map((cit, idx) => (
                            <button
                              key={`${cit.chunk_id}-${idx}`}
                              type="button"
                              onClick={() => onInspectCitation(cit)}
                              className="inline-flex items-center rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] text-cyan-300 transition hover:border-cyan-400/60 hover:bg-cyan-500/20"
                            >
                              [{cit.external_id}
                              {cit.page_number ? ` p.${cit.page_number}` : ""}]
                            </button>
                          ))}
                        </div>
                      )}
                      {isUnverified && (
                        <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-amber-300/90">
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          Response is unverified against approved chunk citations.
                        </div>
                      )}
                    </>
                  )}
                </div>

                {isUser && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300">
                    <User className="h-3.5 w-3.5" />
                  </div>
                )}
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" />
            Searching approved chunks and verifying citations...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="mx-4 mb-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-slate-800/80 p-3"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask a follow-up question about these papers..."
          disabled={sending}
          className="flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={sending || question.trim().length < 2}
          className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          Ask
        </button>
      </form>
    </div>
  );
}
