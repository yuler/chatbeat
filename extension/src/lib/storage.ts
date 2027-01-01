import type { ExtensionPrefs } from "./types.ts";

declare const __CHATBEAT_DEFAULT_API_URL__: string | undefined;
declare const __CHATBEAT_DEFAULT_WEB_URL__: string | undefined;

export const DEFAULT_API_URL =
  typeof __CHATBEAT_DEFAULT_API_URL__ === "string" && __CHATBEAT_DEFAULT_API_URL__
    ? __CHATBEAT_DEFAULT_API_URL__
    : "http://127.0.0.1:4310";

export const DEFAULT_WEB_URL =
  typeof __CHATBEAT_DEFAULT_WEB_URL__ === "string" && __CHATBEAT_DEFAULT_WEB_URL__
    ? __CHATBEAT_DEFAULT_WEB_URL__
    : "http://localhost:5173";

export const PREFS_STORAGE_KEY = "chatbeat_ext_prefs_v1";

export const DEFAULT_PREFS: ExtensionPrefs = {
  apiUrl: DEFAULT_API_URL,
  webUrl: DEFAULT_WEB_URL,
  selectedProjectSlug: "",
  selectedEpisodeSlug: "",
  batchCount: 2,
  autoNewChat: true,
};

export function normalizeBaseUrl(raw: string, fallback: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return fallback;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export async function loadPrefs(): Promise<ExtensionPrefs> {
  try {
    const stored = await chrome.storage.local.get(PREFS_STORAGE_KEY);
    const raw = stored?.[PREFS_STORAGE_KEY] as Partial<ExtensionPrefs> | undefined;
    if (!raw || typeof raw !== "object") {
      return { ...DEFAULT_PREFS };
    }
    const batchCount =
      typeof raw.batchCount === "number" && raw.batchCount >= 1 && raw.batchCount <= 5
        ? Math.round(raw.batchCount)
        : DEFAULT_PREFS.batchCount;
    return {
      apiUrl: normalizeBaseUrl(raw.apiUrl ?? "", DEFAULT_API_URL),
      webUrl: normalizeBaseUrl(raw.webUrl ?? "", DEFAULT_WEB_URL),
      selectedProjectSlug: typeof raw.selectedProjectSlug === "string" ? raw.selectedProjectSlug : "",
      selectedEpisodeSlug: typeof raw.selectedEpisodeSlug === "string" ? raw.selectedEpisodeSlug : "",
      batchCount,
      autoNewChat: typeof raw.autoNewChat === "boolean" ? raw.autoNewChat : DEFAULT_PREFS.autoNewChat,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export async function savePrefs(partial: Partial<ExtensionPrefs>): Promise<ExtensionPrefs> {
  const current = await loadPrefs();
  const next: ExtensionPrefs = {
    ...current,
    ...partial,
    apiUrl: normalizeBaseUrl(partial.apiUrl ?? current.apiUrl, DEFAULT_API_URL),
    webUrl: normalizeBaseUrl(partial.webUrl ?? current.webUrl, DEFAULT_WEB_URL),
  };
  try {
    await chrome.storage.local.set({ [PREFS_STORAGE_KEY]: next });
  } catch {
    // Ignore storage write failures in restricted environments
  }
  return next;
}
