export const FLOW_MUSIC_NEW_SESSION_URL =
  "https://www.flowmusic.app/session?side=1";

export interface FlowMusicHandoffInput {
  projectSlug: string;
  episodeSlug: string;
  webUrl?: string;
  apiUrl?: string;
  autoRun?: boolean;
}

export interface FlowMusicHandoffPayload {
  projectSlug: string;
  episodeSlug: string;
  webUrl?: string;
  apiUrl?: string;
  autoRun: boolean;
}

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

  return {
    projectSlug,
    episodeSlug,
    webUrl: sanitizeHttpOrigin(params.get("web")),
    apiUrl: sanitizeHttpOrigin(params.get("api")),
    autoRun,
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
