import { describe, expect, test } from "bun:test";
import {
  formatVersionCopyText,
  formatVersionSummaryLines,
  resolveManifestNumericVersion,
  type VersionInfo,
} from "@chatbeat/shared";

describe("version helpers", () => {
  test("resolveManifestNumericVersion extracts valid Chrome MV3 numeric versions", () => {
    expect(resolveManifestNumericVersion("v0.1.0")).toBe("0.1.0");
    expect(resolveManifestNumericVersion("v1.2.3")).toBe("1.2.3");
    expect(resolveManifestNumericVersion("V2.0.15-rc.1+build.4")).toBe("2.0.15");
    expect(resolveManifestNumericVersion("v1.2.3.4")).toBe("1.2.3.4");
    expect(resolveManifestNumericVersion("0.0.1")).toBe("0.0.1");
  });

  test("resolveManifestNumericVersion falls back on empty or invalid tags", () => {
    expect(resolveManifestNumericVersion("", "0.1.0")).toBe("0.1.0");
    expect(resolveManifestNumericVersion(undefined, "0.1.0")).toBe("0.1.0");
    expect(resolveManifestNumericVersion("main@bada809", "0.1.0")).toBe("0.1.0");
    expect(resolveManifestNumericVersion("v1.2.3.4.5", "0.1.0")).toBe("0.1.0");
    expect(resolveManifestNumericVersion("v70000.0.0", "0.1.0")).toBe("0.1.0");
  });

  test("formatVersionSummaryLines and formatVersionCopyText include both client and API versions", () => {
    const info: VersionInfo = {
      version: "main@bada809-dirty",
      mode: "dev",
      tag: "v0.1.0",
      branch: "main",
      commit: "bada809",
      dirty: true,
    };

    const lines = formatVersionSummaryLines("Extension", info, "main@bada809");
    expect(lines).toEqual([
      "Extension: main@bada809-dirty",
      "API: main@bada809",
      "mode=dev · branch=main · sha=bada809 · tag=v0.1.0 · dirty",
    ]);

    expect(formatVersionCopyText("Website", info, null)).toContain("API: 未连接");
  });
});
