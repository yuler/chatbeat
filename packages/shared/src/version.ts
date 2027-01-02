export type VersionMode = "dev" | "build" | "override";

export interface VersionInfo {
  version: string;
  mode: VersionMode;
  tag: string;
  branch: string;
  commit: string;
  dirty: boolean;
}

export interface ApiHealthResponse {
  ok: boolean;
  version?: string;
  versionInfo?: VersionInfo;
}

export const FALLBACK_VERSION_INFO: VersionInfo = {
  version: "dev",
  mode: "dev",
  tag: "",
  branch: "",
  commit: "",
  dirty: false,
};

/**
 * Extracts a valid Chrome MV3 manifest numeric version (1-4 dot-separated integers
 * in 0..65535) from a version tag like "v1.2.3" or "v1.2.3-rc.1".
 * Returns `fallback` when empty or not parseable as Chrome numeric version.
 */
export function resolveManifestNumericVersion(
  raw: string | undefined,
  fallback = "0.1.0",
): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return fallback;

  const withoutPrefix = trimmed.replace(/^[vV]/, "");
  const match = /^(\d+(?:\.\d+){0,3})(?:[-+].*)?$/.exec(withoutPrefix);
  if (!match) return fallback;

  const parts = match[1].split(".");
  const normalized: string[] = [];
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 65535) {
      return fallback;
    }
    normalized.push(String(n));
  }

  return normalized.join(".");
}

export function formatVersionSummaryLines(
  clientLabel: string,
  clientInfo: VersionInfo,
  apiVersion?: string | null,
): string[] {
  const lines: string[] = [`${clientLabel}: ${clientInfo.version}`];
  lines.push(`API: ${apiVersion?.trim() || "未连接"}`);

  const details: string[] = [];
  if (clientInfo.mode) details.push(`mode=${clientInfo.mode}`);
  if (clientInfo.branch) details.push(`branch=${clientInfo.branch}`);
  if (clientInfo.commit) details.push(`sha=${clientInfo.commit}`);
  if (clientInfo.tag) details.push(`tag=${clientInfo.tag}`);
  if (clientInfo.dirty) details.push("dirty");
  if (details.length > 0) {
    lines.push(details.join(" · "));
  }
  return lines;
}

export function formatVersionCopyText(
  clientLabel: string,
  clientInfo: VersionInfo,
  apiVersion?: string | null,
): string {
  return formatVersionSummaryLines(clientLabel, clientInfo, apiVersion).join("\n");
}
