import { execFileSync } from "node:child_process";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const STORAGE_DIR = path.resolve(__dirname, "../storage");
const API_TARGET = process.env.CHATBEAT_API_URL || "http://127.0.0.1:4310";
const VERSION_SCRIPT = path.resolve(__dirname, "../scripts/version.sh");

interface ResolvedVersionInfo {
  version: string;
  mode: "dev" | "build" | "override";
  tag: string;
  branch: string;
  commit: string;
  dirty: boolean;
}

function resolveVersionInfo(mode: "dev" | "build"): ResolvedVersionInfo {
  try {
    const raw = execFileSync("bash", [VERSION_SCRIPT, "--mode", mode, "--json"], {
      cwd: path.resolve(__dirname, ".."),
      encoding: "utf8",
    });
    const parsed = JSON.parse(raw) as Partial<ResolvedVersionInfo>;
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
    // Fallback below if git/bash is unavailable
  }
  return {
    version: mode,
    mode,
    tag: "",
    branch: "",
    commit: "",
    dirty: false,
  };
}

export default defineConfig(({ command }) => {
  const versionMode = command === "serve" ? "dev" : "build";
  const versionInfo = resolveVersionInfo(versionMode);

  return {
    plugins: [tailwindcss(), react()],
    define: {
      __CHATBEAT_VERSION__: JSON.stringify(versionInfo.version),
      __CHATBEAT_VERSION_INFO__: JSON.stringify(versionInfo),
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    publicDir: STORAGE_DIR,
    build: {
      copyPublicDir: false,
    },
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: API_TARGET,
          changeOrigin: true,
        },
      },
      fs: {
        allow: [path.resolve(__dirname, "..")],
      },
    },
  };
});
