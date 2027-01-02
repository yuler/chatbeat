export const FLOW_MUSIC_NEW_SESSION_URL =
  "https://www.flowmusic.app/session?side=1";

export const CHATBEAT_BRIDGE_SOURCE_WEB = "chatbeat-studio-web";
export const CHATBEAT_BRIDGE_SOURCE_EXT = "chatbeat-flowmusic-ext";

export interface FlowMusicHandoffInput {
  projectSlug: string;
  episodeSlug: string;
  jobId?: string;
  webUrl?: string;
  apiUrl?: string;
  autoRun?: boolean;
  autoClose?: boolean;
}

export interface FlowMusicHandoffPayload {
  projectSlug: string;
  episodeSlug: string;
  jobId?: string;
  webUrl?: string;
  apiUrl?: string;
  autoRun: boolean;
  autoClose: boolean;
}

export interface FlowMusicBatchJobItem {
  jobId: string;
  projectSlug: string;
  episodeSlug: string;
  episodeTitle: string;
  styleId: string;
  styleName: string;
  styleShortName: string;
  bpm?: number;
  promptText: string;
  webUrl?: string;
  apiUrl?: string;
  autoClose?: boolean;
}

export interface FlowMusicJobStatusEvent {
  jobId: string;
  projectSlug: string;
  episodeSlug: string;
  episodeTitle: string;
  styleName: string;
  styleShortName: string;
  status: "queued" | "running" | "success" | "error";
  tabId?: number;
  uploadedCount?: number;
  uploadedLabels?: string[];
  uploadedVersionIds?: string[];
  error?: string;
  timestamp: string;
}

export type StudioBridgeToExtMessage =
  | {
      source: typeof CHATBEAT_BRIDGE_SOURCE_WEB;
      requestId: string;
      type: "CHATBEAT_EXT_PING";
    }
  | {
      source: typeof CHATBEAT_BRIDGE_SOURCE_WEB;
      requestId: string;
      type: "CHATBEAT_EXT_LAUNCH_JOBS";
      jobs: FlowMusicBatchJobItem[];
      staggerMs?: number;
    }
  | {
      source: typeof CHATBEAT_BRIDGE_SOURCE_WEB;
      requestId: string;
      type: "CHATBEAT_EXT_FOCUS_TAB";
      tabId: number;
    };

export type StudioBridgeFromExtMessage =
  | {
      source: typeof CHATBEAT_BRIDGE_SOURCE_EXT;
      requestId: string;
      type: "CHATBEAT_EXT_PONG";
      version: string;
    }
  | {
      source: typeof CHATBEAT_BRIDGE_SOURCE_EXT;
      requestId: string;
      type: "CHATBEAT_EXT_LAUNCH_RESULT";
      ok: boolean;
      launchedCount?: number;
      error?: string;
    }
  | {
      source: typeof CHATBEAT_BRIDGE_SOURCE_EXT;
      requestId: string;
      type: "CHATBEAT_EXT_FOCUS_RESULT";
      ok: boolean;
      error?: string;
    }
  | {
      source: typeof CHATBEAT_BRIDGE_SOURCE_EXT;
      type: "CHATBEAT_EXT_JOB_EVENT";
      event: FlowMusicJobStatusEvent;
    };

function sanitizeHttpOrigin(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    return parsed.origin;
  } catch {
    return undefined;
  }
}

export function buildFlowMusicHandoffUrl(input: FlowMusicHandoffInput): string {
  const params = new URLSearchParams();
  params.set("cb", "1");
  params.set("project", input.projectSlug.trim());
  params.set("episode", input.episodeSlug.trim());

  const cleanJobId = input.jobId?.trim();
  if (cleanJobId) {
    params.set("job", cleanJobId);
  }

  const safeWebUrl = sanitizeHttpOrigin(input.webUrl);
  if (safeWebUrl) {
    params.set("web", safeWebUrl);
  }
  const safeApiUrl = sanitizeHttpOrigin(input.apiUrl);
  if (safeApiUrl) {
    params.set("api", safeApiUrl);
  }
  if (input.autoRun === false) {
    params.set("autorun", "0");
  }
  if (input.autoClose) {
    params.set("autoclose", "1");
  }

  return `${FLOW_MUSIC_NEW_SESSION_URL}#${params.toString()}`;
}

export function parseFlowMusicHandoffHash(
  hash: string,
): FlowMusicHandoffPayload | null {
  if (!hash) return null;
  const clean = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!clean) return null;

  const params = new URLSearchParams(clean);
  if (params.get("cb") !== "1") return null;

  const projectSlug = params.get("project")?.trim() ?? "";
  const episodeSlug = params.get("episode")?.trim() ?? "";
  if (!projectSlug || !episodeSlug) return null;

  const autoRunParam = params.get("autorun");
  const autoRun = autoRunParam !== "0" && autoRunParam !== "false";

  const autoCloseParam = params.get("autoclose");
  const autoClose = autoCloseParam === "1" || autoCloseParam === "true";

  const jobId = params.get("job")?.trim() || undefined;

  return {
    projectSlug,
    episodeSlug,
    jobId,
    webUrl: sanitizeHttpOrigin(params.get("web")),
    apiUrl: sanitizeHttpOrigin(params.get("api")),
    autoRun,
    autoClose,
  };
}

export function buildStudioEpisodeMusicUrl(
  webUrl: string,
  projectSlug: string,
  episodeSlug: string,
): string {
  const safeOrigin = sanitizeHttpOrigin(webUrl) ?? "http://localhost:5173";
  return `${safeOrigin}/projects/${encodeURIComponent(projectSlug)}/episodes/${encodeURIComponent(episodeSlug)}?tab=music-prompt`;
}
