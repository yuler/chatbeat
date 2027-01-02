import { FALLBACK_VERSION_INFO, type VersionInfo } from "@chatbeat/shared";

declare const __CHATBEAT_VERSION__: string | undefined;
declare const __CHATBEAT_VERSION_INFO__: VersionInfo | undefined;

function readManifestFallbackVersion(): string {
  try {
    const manifest = chrome?.runtime?.getManifest?.();
    if (manifest?.version_name) return manifest.version_name;
    if (manifest?.version) return manifest.version;
  } catch {
    // Ignore outside Chrome extension runtime
  }
  return FALLBACK_VERSION_INFO.version;
}

export const EXTENSION_VERSION_INFO: VersionInfo =
  typeof __CHATBEAT_VERSION_INFO__ === "object" && __CHATBEAT_VERSION_INFO__ !== null
    ? __CHATBEAT_VERSION_INFO__
    : {
        ...FALLBACK_VERSION_INFO,
        version:
          typeof __CHATBEAT_VERSION__ === "string" && __CHATBEAT_VERSION__
            ? __CHATBEAT_VERSION__
            : readManifestFallbackVersion(),
      };

export const EXTENSION_VERSION: string = EXTENSION_VERSION_INFO.version;
