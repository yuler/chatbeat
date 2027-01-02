import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  FALLBACK_VERSION_INFO,
  resolveManifestNumericVersion,
  type VersionInfo,
} from "@chatbeat/shared";

const rootDir = resolve(import.meta.dir, "..");
const repoRoot = resolve(rootDir, "..");
const srcDir = resolve(rootDir, "src");
const publicDir = resolve(rootDir, "public");
const distDir = resolve(rootDir, "dist");
const versionScript = resolve(repoRoot, "scripts/version.sh");

function resolveVersionInfo(mode: "dev" | "build"): VersionInfo {
  try {
    const raw = execFileSync("bash", [versionScript, "--mode", mode, "--json"], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    const parsed = JSON.parse(raw) as Partial<VersionInfo>;
    if (parsed && typeof parsed.version === "string" && parsed.version) {
      return {
        version: parsed.version,
        mode:
          parsed.mode === "dev" || parsed.mode === "build" || parsed.mode === "override"
            ? parsed.mode
            : mode,
        tag: typeof parsed.tag === "string" ? parsed.tag : "",
        branch: typeof parsed.branch === "string" ? parsed.branch : "",
        commit: typeof parsed.commit === "string" ? parsed.commit : "",
        dirty: Boolean(parsed.dirty),
      };
    }
  } catch {
    // Fall back below if git/bash is unavailable
  }
  return {
    ...FALLBACK_VERSION_INFO,
    version: mode,
    mode,
  };
}

function readEnvFileValue(filePath: string, keyName: string): string | null {
  if (!existsSync(filePath)) return null;
  for (const rawLine of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (key !== keyName) continue;
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (val) return val;
  }
  return null;
}

function resolveDefaultApiUrl(): string {
  const explicitUrl = process.env.CHATBEAT_API_URL?.trim();
  if (explicitUrl) return explicitUrl.replace(/\/+$/, "");

  const envAddr =
    process.env.CHATBEAT_API_ADDR?.trim() ||
    readEnvFileValue(resolve(repoRoot, ".env.local"), "CHATBEAT_API_ADDR") ||
    readEnvFileValue(resolve(repoRoot, ".env"), "CHATBEAT_API_ADDR");

  if (envAddr) {
    if (envAddr.startsWith("http://") || envAddr.startsWith("https://")) {
      return envAddr.replace(/\/+$/, "");
    }
    return `http://${envAddr.replace(/^\/+/, "")}`;
  }

  return "http://127.0.0.1:4310";
}

function resolveDefaultWebUrl(): string {
  const explicitWeb =
    process.env.CHATBEAT_WEB_URL?.trim() ||
    readEnvFileValue(resolve(repoRoot, ".env.local"), "CHATBEAT_WEB_URL") ||
    readEnvFileValue(resolve(repoRoot, ".env"), "CHATBEAT_WEB_URL");
  if (explicitWeb) return explicitWeb.replace(/\/+$/, "");
  return "http://localhost:5173";
}

function injectManifestVersion(manifestPath: string, versionInfo: VersionInfo): void {
  const raw = readFileSync(manifestPath, "utf8");
  const manifest = JSON.parse(raw) as Record<string, unknown>;
  const fallbackVersion =
    typeof manifest.version === "string" && manifest.version ? manifest.version : "0.1.0";
  const numericSource =
    versionInfo.mode === "override" ? versionInfo.version : versionInfo.tag;

  manifest.version = resolveManifestNumericVersion(numericSource, fallbackVersion);
  manifest.version_name = versionInfo.version;
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

async function buildOnce(versionMode: "dev" | "build"): Promise<boolean> {
  const startedAt = performance.now();
  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });

  cpSync(publicDir, distDir, { recursive: true });

  const versionInfo = resolveVersionInfo(versionMode);
  injectManifestVersion(resolve(distDir, "manifest.json"), versionInfo);

  const defaultApiUrl = resolveDefaultApiUrl();
  const defaultWebUrl = resolveDefaultWebUrl();

  const entries = [
    { entry: resolve(srcDir, "background.ts"), name: "background.js" },
    { entry: resolve(srcDir, "content.ts"), name: "content.js" },
    { entry: resolve(srcDir, "studioBridge.ts"), name: "studio-bridge.js" },
    { entry: resolve(srcDir, "popup.ts"), name: "popup.js" },
  ];

  for (const { entry, name } of entries) {
    const result = await Bun.build({
      entrypoints: [entry],
      outdir: distDir,
      naming: name,
      target: "browser",
      format: "iife",
      minify: false,
      sourcemap: "inline",
      define: {
        __CHATBEAT_DEFAULT_API_URL__: JSON.stringify(defaultApiUrl),
        __CHATBEAT_DEFAULT_WEB_URL__: JSON.stringify(defaultWebUrl),
        __CHATBEAT_VERSION__: JSON.stringify(versionInfo.version),
        __CHATBEAT_VERSION_INFO__: JSON.stringify(versionInfo),
      },
    });

    if (!result.success) {
      console.error(`[extension] Failed to build ${name}:`);
      for (const log of result.logs) {
        console.error(log);
      }
      return false;
    }
  }

  const elapsedMs = Math.round(performance.now() - startedAt);
  const stamp = new Date().toLocaleTimeString();
  console.log(`[extension] Built dist/ (${versionInfo.version}) in ${elapsedMs}ms (${stamp})`);
  return true;
}

const isWatch = process.argv.includes("--watch");
const versionMode: "dev" | "build" = isWatch ? "dev" : "build";
const initialOk = await buildOnce(versionMode);

if (!isWatch) {
  process.exit(initialOk ? 0 : 1);
}

console.log("[extension] Watching src/ and public/ for changes...");

let timer: ReturnType<typeof setTimeout> | null = null;
const scheduleRebuild = () => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    void buildOnce(versionMode);
  }, 120);
};

watch(srcDir, { recursive: true }, scheduleRebuild);
watch(publicDir, { recursive: true }, scheduleRebuild);
