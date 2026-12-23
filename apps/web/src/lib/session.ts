export type ByokProvider = "google" | "openai" | "anthropic";
export type ByokPersistence = "session" | "local";

export interface ByokConfig {
  provider: ByokProvider;
  apiKey: string;
  persistence?: ByokPersistence;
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

function parseByokRaw(raw: string | null, persistence: ByokPersistence): ByokConfig | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ByokConfig>;
    const provider = parsed.provider;
    const apiKey = parsed.apiKey?.trim() ?? "";
    if (
      (provider === "google" ||
        provider === "openai" ||
        provider === "anthropic") &&
      apiKey.length >= 8
    ) {
      return { provider, apiKey, persistence };
    }
    return null;
  } catch {
    return null;
  }
}

export function getByokConfig(): ByokConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const sessionHit = parseByokRaw(
      window.sessionStorage.getItem(BYOK_STORAGE_KEY),
      "session",
    );
    if (sessionHit) return sessionHit;
    return parseByokRaw(window.localStorage.getItem(BYOK_STORAGE_KEY), "local");
  } catch {
    return null;
  }
}

export function saveByokConfig(config: ByokConfig | null): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
    window.localStorage.removeItem(BYOK_STORAGE_KEY);
    if (!config || !config.apiKey.trim()) {
      return;
    }
    const persistence: ByokPersistence = config.persistence ?? "session";
    const payload = JSON.stringify({
      provider: config.provider,
      apiKey: config.apiKey.trim(),
    });
    const target =
      persistence === "local" ? window.localStorage : window.sessionStorage;
    target.setItem(BYOK_STORAGE_KEY, payload);
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function buildSynapseHeaders(options?: {
  includeByok?: boolean;
  skipSession?: boolean;
}): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!options?.skipSession) {
    const sessionId = getOrCreateSessionId();
    if (sessionId) {
      headers["X-Synapse-Session-Id"] = sessionId;
    }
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
