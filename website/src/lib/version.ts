import { FALLBACK_VERSION_INFO, type VersionInfo } from "@chatbeat/shared";

declare const __CHATBEAT_VERSION__: string | undefined;
declare const __CHATBEAT_VERSION_INFO__: VersionInfo | undefined;

export const WEBSITE_VERSION_INFO: VersionInfo =
  typeof __CHATBEAT_VERSION_INFO__ === "object" && __CHATBEAT_VERSION_INFO__ !== null
    ? __CHATBEAT_VERSION_INFO__
    : {
        ...FALLBACK_VERSION_INFO,
        version:
          typeof __CHATBEAT_VERSION__ === "string" && __CHATBEAT_VERSION__
            ? __CHATBEAT_VERSION__
            : FALLBACK_VERSION_INFO.version,
      };

export const WEBSITE_VERSION: string = WEBSITE_VERSION_INFO.version;
