import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const STORAGE_DIR = path.resolve(__dirname, "../storage");
const API_TARGET = process.env.CHATBEAT_API_URL || "http://127.0.0.1:4310";
const VERSION_SCRIPT = path.resolve(__dirname, "../scripts/version.sh");
const FAVICON_ICO_PATH = path.resolve(__dirname, "src/assets/brand/favicon.ico");

function brandFaviconPlugin(): Plugin {
  return {
    name: "chatbeat-brand-favicon",
    configureServer(server) {
      server.middlewares.use("/favicon.ico", (_req, res, next) => {
        try {
          const buf = readFileSync(FAVICON_ICO_PATH);
          res.setHeader("Content-Type", "image/x-icon");
          res.end(buf);
        } catch {
          next();
        }
      });
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "favicon.ico",
        source: readFileSync(FAVICON_ICO_PATH),
      });
    },
  };
}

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
    plugins: [tailwindcss(), react(), brandFaviconPlugin()],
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
