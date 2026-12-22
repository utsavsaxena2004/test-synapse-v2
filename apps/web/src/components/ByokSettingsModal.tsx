"use client";

import { KeyRound, ShieldCheck, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";

import {
  type ByokConfig,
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
    hint: "Uses Gemini fast & reasoning tiers directly with your key.",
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
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!open) return;
    const existing = getByokConfig();
    if (existing) {
      setProvider(existing.provider);
      setApiKey(existing.apiKey);
    } else {
      setProvider("google");
      setApiKey("");
    }
    setSavedNotice(false);

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = apiKey.trim();
    if (cleaned.length < 8) return;
    const next: ByokConfig = { provider, apiKey: cleaned };
    saveByokConfig(next);
    onChange(next);
    setSavedNotice(true);
    setTimeout(() => {
      onClose();
    }, 500);
  }

  function handleClear() {
    saveByokConfig(null);
    setApiKey("");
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
              <strong>Zero-Storage Privacy:</strong> Your key stays exclusively in
              this browser&apos;s <code className="font-mono">localStorage</code>,
              passes over a short-TTL ephemeral Redis handoff, and is{" "}
              <strong>never</strong> written to PostgreSQL or logs.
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
                {savedNotice ? "Saved!" : "Save Key Locally"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
