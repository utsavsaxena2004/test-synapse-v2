export type ByokProvider = "google" | "openai" | "anthropic";

export interface ByokConfig {
  provider: ByokProvider;
  apiKey: string;
}

const SESSION_STORAGE_KEY = "synapse_session_id";
const BYOK_STORAGE_KEY = "synapse_byok_config";

function fallbackUuid(): string {
  return `syn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getOrCreateSessionId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const existing = window.localStorage.getItem(SESSION_STORAGE_KEY)?.trim();
    if (existing && existing.length >= 8) {
      return existing;
    }
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : fallbackUuid();
    window.localStorage.setItem(SESSION_STORAGE_KEY, generated);
    return generated;
  } catch {
    return null;
  }
}

export function getByokConfig(): ByokConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ByokConfig>;
    const provider = parsed.provider;
    const apiKey = parsed.apiKey?.trim() ?? "";
    if (
      (provider === "google" ||
        provider === "openai" ||
        provider === "anthropic") &&
      apiKey.length >= 8
    ) {
      return { provider, apiKey };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveByokConfig(config: ByokConfig | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!config || !config.apiKey.trim()) {
      window.localStorage.removeItem(BYOK_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        BYOK_STORAGE_KEY,
        JSON.stringify({
          provider: config.provider,
          apiKey: config.apiKey.trim(),
        }),
      );
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function buildSynapseHeaders(options?: {
  includeByok?: boolean;
}): Record<string, string> {
  const headers: Record<string, string> = {};
  const sessionId = getOrCreateSessionId();
  if (sessionId) {
    headers["X-Synapse-Session-Id"] = sessionId;
  }
  if (options?.includeByok) {
    const byok = getByokConfig();
    if (byok) {
      headers["X-Synapse-LLM-Provider"] = byok.provider;
      headers["X-Synapse-LLM-Key"] = byok.apiKey;
    }
  }
  return headers;
}
