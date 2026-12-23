"use client";

import { KeyRound, ShieldCheck, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  type ByokConfig,
  type ByokPersistence,
  type ByokProvider,
  getByokConfig,
  saveByokConfig,
} from "@/lib/session";
import type { QuotaStatus } from "@/types/synapse";

interface ByokSettingsModalProps {
  open: boolean;
  quota: QuotaStatus | null;
  onClose: () => void;
  onChange: (config: ByokConfig | null) => void;
}

const PROVIDER_META: Record<
  ByokProvider,
  { label: string; placeholder: string; hint: string }
> = {
  google: {
    label: "Google Gemini",
    placeholder: "AIza...",
    hint: "Uses Gemini fast & reasoning tiers directly (and your key for dense embeddings).",
  },
  openai: {
    label: "OpenAI",
    placeholder: "sk-...",
    hint: "Routes fast tier to gpt-4.1-mini and reasoning tier to gpt-4.1.",
  },
  anthropic: {
    label: "Anthropic",
    placeholder: "sk-ant-...",
    hint: "Routes fast tier to claude-haiku-4-5 and reasoning tier to claude-sonnet-4-5.",
  },
};

export function ByokSettingsModal({
  open,
  quota,
  onClose,
  onChange,
}: ByokSettingsModalProps) {
  const [provider, setProvider] = useState<ByokProvider>("google");
  const [apiKey, setApiKey] = useState("");
  const [persistence, setPersistence] = useState<ByokPersistence>("session");
  const [savedNotice, setSavedNotice] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load saved config strictly when opening so parent re-renders never wipe typed keys.
  useEffect(() => {
    if (!open) return;
    const existing = getByokConfig();
    if (existing) {
      setProvider(existing.provider);
      setApiKey(existing.apiKey);
      setPersistence(existing.persistence ?? "session");
    } else {
      setProvider("google");
      setApiKey("");
      setPersistence("session");
    }
    setSavedNotice(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onCloseRef.current();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = apiKey.trim();
    if (cleaned.length < 8) return;
    const next: ByokConfig = { provider, apiKey: cleaned, persistence };
    saveByokConfig(next);
    onChange(next);
    setSavedNotice(true);
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      onCloseRef.current();
    }, 500);
  }

  function handleClear() {
    saveByokConfig(null);
    setApiKey("");
    setPersistence("session");
    onChange(null);
    setSavedNotice(false);
  }

  const meta = PROVIDER_META[provider];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="API Key and Daily Quota Settings"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0f1520] shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              API Key &amp; Daily Quota
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 transition hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {quota && (
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3.5 text-xs">
              <div className="flex items-center justify-between text-slate-300">
                <span className="font-medium">Free Daily Quota</span>
                <span className="font-mono font-semibold text-cyan-300">
                  {quota.remaining} / {quota.limit} remaining
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-cyan-400 transition-all"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((quota.remaining / Math.max(1, quota.limit)) * 100),
                    )}%`,
                  }}
                />
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                Add your own LLM API key below to bypass the daily free limit.
              </p>
            </div>
          )}

          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3 text-xs leading-relaxed text-emerald-200/90">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              <strong>Zero-Storage Privacy:</strong> Keys stay only in this browser
              (<code className="font-mono">sessionStorage</code> by default). Research
              jobs and HITL resumes stage the key briefly in short-TTL, delete-on-read
              Redis; dossier chat sends it directly in the HTTPS request header. Keys
              are <strong>never</strong> written to PostgreSQL or logs.
            </span>
          </div>

          <form onSubmit={handleSave} className="space-y-3.5">
            <div>
              <label
                htmlFor="byok-provider"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                LLM Provider
              </label>
              <select
                id="byok-provider"
                value={provider}
                onChange={(e) => setProvider(e.target.value as ByokProvider)}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-cyan-500/60 focus:outline-none"
              >
                {(Object.keys(PROVIDER_META) as ByokProvider[]).map((key) => (
                  <option key={key} value={key}>
                    {PROVIDER_META[key].label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-slate-500">{meta.hint}</p>
            </div>

            <div>
              <label
                htmlFor="byok-key"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                API Key
              </label>
              <input
                id="byok-key"
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={meta.placeholder}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500/60 focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={persistence === "local"}
                onChange={(e) =>
                  setPersistence(e.target.checked ? "local" : "session")
                }
                className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
              />
              <span>Remember across browser restarts (uses localStorage)</span>
            </label>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-rose-500/40 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Key
              </button>

              <button
                type="submit"
                disabled={apiKey.trim().length < 8}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savedNotice ? "Saved!" : "Save Key"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
