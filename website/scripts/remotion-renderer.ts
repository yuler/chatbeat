import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import {
  ensureBrowser,
  makeCancelSignal,
  openBrowser,
  renderMedia,
  selectComposition,
  type HeadlessBrowser,
} from "@remotion/renderer";

const EVENT_PREFIX = "@@CHATBEAT_EVENT@@";
const CACHE_SCHEMA_VERSION = "v1";
const COMPOSITION_ID = "ChatBeat";
const DEFAULT_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const VIDEOTOOLBOX_BITRATE = "2500k";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const websiteDir = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(websiteDir, "..");
const entryPoint = path.join(websiteDir, "src", "remotion", "index.ts");
const cacheRoot = path.join(websiteDir, ".remotion", "bundle-cache");
const bundleDir = path.join(cacheRoot, "bundle");
const bundleMetaPath = path.join(bundleDir, ".chatbeat-bundle-meta.json");
const emptyPublicDir = path.join(cacheRoot, "empty-public");

type EncoderMode = "auto" | "videotoolbox" | "x264";
type ResolvedEncoder = "videotoolbox" | "x264";

interface RenderRequest {
  id: string;
  propsPath: string;
  outputPath: string;
  concurrency?: number;
  encoder?: EncoderMode;
  noCache?: boolean;
  muted?: boolean;
}

interface WorkerCommand {
  type: "render" | "cancel" | "shutdown";
  id?: string;
  propsPath?: string;
  outputPath?: string;
  concurrency?: number;
  encoder?: EncoderMode;
  noCache?: boolean;
  muted?: boolean;
}

let jsonEventsEnabled = false;

function emitEvent(event: Record<string, unknown>) {
  if (!jsonEventsEnabled) return;
  process.stdout.write(`${EVENT_PREFIX}${JSON.stringify(event)}\n`);
}

function logInfo(msg: string) {
  if (jsonEventsEnabled) {
    process.stderr.write(`${msg}\n`);
  } else {
    process.stdout.write(`${msg}\n`);
  }
}

function resolveDefaultConcurrency(): number {
  const cpus = Math.max(1, os.cpus().length);
  if (cpus >= 8) {
    return Math.min(12, Math.max(4, cpus - 2));
  }
  return Math.max(2, Math.floor(cpus * 0.75));
}

function resolveEncoder(mode?: EncoderMode): ResolvedEncoder {
  const normalized = (mode ?? "auto").toLowerCase();
  if (normalized === "x264") return "x264";
  if (normalized === "videotoolbox") {
    return process.platform === "darwin" ? "videotoolbox" : "x264";
  }
  return process.platform === "darwin" ? "videotoolbox" : "x264";
}

function collectFilesRecursive(dir: string, out: string[]) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".remotion") {
        continue;
      }
      collectFilesRecursive(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
}

function computeSourceHash(): string {
  const hash = createHash("sha256");
  hash.update(`schema:${CACHE_SCHEMA_VERSION}\n`);

  const files: string[] = [];
  collectFilesRecursive(path.join(websiteDir, "src", "remotion"), files);
  collectFilesRecursive(path.join(repoRoot, "packages", "shared", "src"), files);

  const extraFiles = [
    path.join(websiteDir, "package.json"),
    path.join(websiteDir, "tsconfig.json"),
    path.join(repoRoot, "packages", "shared", "package.json"),
    path.join(repoRoot, "tsconfig.base.json"),
    path.join(websiteDir, "node_modules", "remotion", "package.json"),
    path.join(websiteDir, "node_modules", "@remotion", "bundler", "package.json"),
  ];
  for (const f of extraFiles) {
    if (fs.existsSync(f)) files.push(f);
  }

  files.sort();
  for (const file of files) {
    const rel = path.relative(repoRoot, file);
    hash.update(`file:${rel}\n`);
    hash.update(fs.readFileSync(file));
    hash.update("\n");
  }

  return hash.digest("hex").slice(0, 24);
}

interface BundleResult {
  serveUrl: string;
  cacheHit: boolean;
  bundleMs: number;
  hash: string;
}

async function ensureCachedBundle(
  jobId: string,
  noCache: boolean,
): Promise<BundleResult> {
  const startedAt = performance.now();
  const hash = computeSourceHash();

  if (!noCache && fs.existsSync(bundleMetaPath) && fs.existsSync(path.join(bundleDir, "index.html"))) {
    try {
      const meta = JSON.parse(fs.readFileSync(bundleMetaPath, "utf8")) as { hash?: string };
      if (meta.hash === hash) {
        const bundleMs = Math.round(performance.now() - startedAt);
        emitEvent({ type: "bundle", id: jobId, cacheHit: true, bundleMs, hash });
        return { serveUrl: bundleDir, cacheHit: true, bundleMs, hash };
      }
    } catch {
      // Cache metadata corrupt; rebuild below
    }
  }

  fs.mkdirSync(emptyPublicDir, { recursive: true });
  const tmpOutDir = path.join(cacheRoot, `bundle-tmp-${process.pid}-${Date.now()}`);
  fs.mkdirSync(cacheRoot, { recursive: true });

  let lastPct = -1;
  try {
    await bundle({
      entryPoint,
      outDir: tmpOutDir,
      publicDir: emptyPublicDir,
      enableCaching: true,
      onProgress: (progress) => {
        const pct = Math.max(0, Math.min(100, Math.round(progress)));
        if (pct !== lastPct && (pct === 100 || pct - lastPct >= 5)) {
          lastPct = pct;
          emitEvent({ type: "bundle-progress", id: jobId, percent: pct });
        }
      },
    });

    fs.writeFileSync(
      path.join(tmpOutDir, ".chatbeat-bundle-meta.json"),
      JSON.stringify({ hash, createdAt: new Date().toISOString() }, null, 2),
    );

    const prevDir = path.join(cacheRoot, `bundle-old-${process.pid}-${Date.now()}`);
    if (fs.existsSync(bundleDir)) {
      fs.renameSync(bundleDir, prevDir);
    }
    fs.renameSync(tmpOutDir, bundleDir);
    if (fs.existsSync(prevDir)) {
      fs.rmSync(prevDir, { recursive: true, force: true });
    }
  } catch (err) {
    fs.rmSync(tmpOutDir, { recursive: true, force: true });
    throw err;
  }

  const bundleMs = Math.round(performance.now() - startedAt);
  emitEvent({ type: "bundle", id: jobId, cacheHit: false, bundleMs, hash });
  return { serveUrl: bundleDir, cacheHit: false, bundleMs, hash };
}

class BrowserPool {
  private browser: HeadlessBrowser | null = null;
  private ensured = false;

  async acquire(): Promise<{ browser: HeadlessBrowser; reused: boolean }> {
    if (this.browser) {
      return { browser: this.browser, reused: true };
    }
    if (!this.ensured) {
      await ensureBrowser({ logLevel: "error" });
      this.ensured = true;
    }
    this.browser = await openBrowser("chrome", { logLevel: "error" });
    return { browser: this.browser, reused: false };
  }

  async invalidate() {
    if (!this.browser) return;
    const b = this.browser;
    this.browser = null;
    try {
      await b.close({ silent: true });
    } catch {
      // ignore close errors
    }
  }
}

async function executeRender(
  req: RenderRequest,
  pool: BrowserPool,
  keepBrowserAlive: boolean,
  onRegisterCancel?: (cancelFn: () => void) => void,
): Promise<void> {
  const totalStart = performance.now();
  const concurrency =
    req.concurrency && req.concurrency > 0
      ? Math.floor(req.concurrency)
      : resolveDefaultConcurrency();
  const encoder = resolveEncoder(req.encoder);
  const muted = Boolean(req.muted);

  const inputProps = JSON.parse(fs.readFileSync(req.propsPath, "utf8")) as Record<string, unknown>;
  const bundleInfo = await ensureCachedBundle(req.id, Boolean(req.noCache));

  const { cancelSignal, cancel: rawCancel } = makeCancelSignal();
  let wasCancelled = false;
  const cancel = () => {
    wasCancelled = true;
    rawCancel();
  };
  onRegisterCancel?.(cancel);

  const isCancelledError = (err: unknown): boolean => {
    if (wasCancelled) return true;
    const msg = err instanceof Error ? err.message : String(err);
    return msg.toLowerCase().includes("cancel");
  };

  const initStart = performance.now();
  let browser: HeadlessBrowser;
  let browserReused = false;
  let composition;

  try {
    const acquired = await pool.acquire();
    browser = acquired.browser;
    browserReused = acquired.reused;

    composition = await selectComposition({
      serveUrl: bundleInfo.serveUrl,
      id: COMPOSITION_ID,
      inputProps,
      puppeteerInstance: browser,
      cancelSignal,
      logLevel: "error",
    });
  } catch (err) {
    if (isCancelledError(err)) {
      emitEvent({ type: "cancelled", id: req.id });
      return;
    }
    if (browserReused) {
      // Retry once with a fresh browser in case the warm Chromium instance died
      await pool.invalidate();
      const acquired = await pool.acquire();
      browser = acquired.browser;
      browserReused = false;
      composition = await selectComposition({
        serveUrl: bundleInfo.serveUrl,
        id: COMPOSITION_ID,
        inputProps,
        puppeteerInstance: browser,
        cancelSignal,
        logLevel: "error",
      });
    } else {
      throw err;
    }
  }

  const initMs = Math.round(performance.now() - initStart);
  const totalFrames = Math.max(1, composition.durationInFrames);

  emitEvent({
    type: "start",
    id: req.id,
    totalFrames,
    fps: composition.fps,
    width: composition.width,
    height: composition.height,
    concurrency,
    encoder,
    muted,
    cacheHit: bundleInfo.cacheHit,
    browserReused,
    bundleMs: bundleInfo.bundleMs,
    initMs,
  });

  if (!jsonEventsEnabled) {
    logInfo(
      `Bundle: ${bundleInfo.cacheHit ? "cache hit" : "rebuilt"} (${(bundleInfo.bundleMs / 1000).toFixed(2)}s) | ` +
        `Init: ${(initMs / 1000).toFixed(2)}s | Encoder: ${encoder} | Concurrency: ${concurrency} | Muted: ${muted}`,
    );
  }

  const renderStart = performance.now();
  let lastProgressEmit = 0;
  let lastStage = "rendering";

  const renderOptions =
    encoder === "videotoolbox"
      ? {
          hardwareAcceleration: "if-possible" as const,
          videoBitrate: VIDEOTOOLBOX_BITRATE,
        }
      : {
          hardwareAcceleration: "disable" as const,
          x264Preset: "veryfast" as const,
          crf: 18,
        };

  try {
    await renderMedia({
      serveUrl: bundleInfo.serveUrl,
      composition,
      inputProps,
      outputLocation: req.outputPath,
      codec: "h264",
      pixelFormat: "yuv420p",
      overwrite: true,
      puppeteerInstance: browser,
      concurrency,
      muted,
      ...renderOptions,
      cancelSignal,
      logLevel: "error",
      onProgress: (p) => {
        const now = performance.now();
        const stage =
          p.renderedFrames >= totalFrames && p.encodedFrames < totalFrames
            ? "encoding"
            : "rendering";

        if (
          stage === lastStage &&
          p.renderedFrames < totalFrames &&
          now - lastProgressEmit < 200
        ) {
          return;
        }
        lastProgressEmit = now;
        lastStage = stage;

        const elapsedMs = Math.max(1, Math.round(now - renderStart));
        const renderFps =
          p.renderedFrames > 0
            ? Number(((p.renderedFrames / elapsedMs) * 1000).toFixed(1))
            : 0;

        let etaMs = 0;
        if (p.renderedFrames > 0 && p.renderedFrames < totalFrames && renderFps > 0) {
          etaMs = Math.round(((totalFrames - p.renderedFrames) / renderFps) * 1000);
        } else if (typeof p.renderEstimatedTime === "number" && p.renderEstimatedTime > 0) {
          etaMs = Math.round(p.renderEstimatedTime);
        }

        emitEvent({
          type: "progress",
          id: req.id,
          stage,
          renderedFrames: p.renderedFrames,
          encodedFrames: p.encodedFrames,
          totalFrames,
          progress: p.progress,
          renderFps,
          elapsedMs,
          etaMs,
        });
      },
    });
  } catch (err) {
    if (isCancelledError(err)) {
      emitEvent({ type: "cancelled", id: req.id });
      return;
    }
    if (!keepBrowserAlive) {
      await pool.invalidate();
    }
    throw err;
  } finally {
    if (!keepBrowserAlive) {
      await pool.invalidate();
    }
  }

  const renderMs = Math.round(performance.now() - renderStart);
  const totalMs = Math.round(performance.now() - totalStart);
  const avgFps = Number(((totalFrames / Math.max(1, renderMs)) * 1000).toFixed(1));

  emitEvent({
    type: "done",
    id: req.id,
    outputPath: req.outputPath,
    totalFrames,
    totalMs,
    bundleMs: bundleInfo.bundleMs,
    initMs,
    renderMs,
    avgFps,
    cacheHit: bundleInfo.cacheHit,
    browserReused,
    encoder,
    concurrency,
    muted,
  });
}

async function runWorker(idleTimeoutMs: number) {
  jsonEventsEnabled = true;
  // Redirect console.log to stderr so stdout stays clean for NDJSON events
  console.log = (...args: unknown[]) => console.error(...args);

  const pool = new BrowserPool();
  let activeJobId: string | null = null;
  let activeCancel: (() => void) | null = null;
  let busy = false;
  let shuttingDown = false;
  const queue: RenderRequest[] = [];
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const clearIdleTimer = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearIdleTimer();
    if (activeCancel) {
      activeCancel();
    }
    await pool.invalidate();
    process.exit(0);
  };

  const scheduleIdleShutdown = () => {
    clearIdleTimer();
    if (idleTimeoutMs <= 0 || busy || queue.length > 0) return;
    idleTimer = setTimeout(() => {
      emitEvent({ type: "idle-exit" });
      void shutdown();
    }, idleTimeoutMs);
  };

  const processNext = async () => {
    if (busy || shuttingDown) return;
    const next = queue.shift();
    if (!next) {
      scheduleIdleShutdown();
      return;
    }
    clearIdleTimer();
    busy = true;
    activeJobId = next.id;
    activeCancel = null;

    try {
      await executeRender(next, pool, true, (cancelFn) => {
        activeCancel = cancelFn;
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      emitEvent({ type: "error", id: next.id, error: message });
    } finally {
      activeJobId = null;
      activeCancel = null;
      busy = false;
      void processNext();
    }
  };

  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let cmd: WorkerCommand;
    try {
      cmd = JSON.parse(trimmed) as WorkerCommand;
    } catch (err) {
      emitEvent({
        type: "error",
        id: "",
        error: `Invalid worker command JSON: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }

    if (cmd.type === "shutdown") {
      void shutdown();
      return;
    }

    if (cmd.type === "cancel" && cmd.id) {
      if (activeJobId === cmd.id && activeCancel) {
        activeCancel();
        return;
      }
      const idx = queue.findIndex((item) => item.id === cmd.id);
      if (idx >= 0) {
        queue.splice(idx, 1);
        emitEvent({ type: "cancelled", id: cmd.id });
      }
      return;
    }

    if (cmd.type === "render" && cmd.id && cmd.propsPath && cmd.outputPath) {
      queue.push({
        id: cmd.id,
        propsPath: cmd.propsPath,
        outputPath: cmd.outputPath,
        concurrency: cmd.concurrency,
        encoder: cmd.encoder,
        noCache: cmd.noCache,
        muted: cmd.muted,
      });
      void processNext();
    }
  });

  rl.on("close", () => {
    void shutdown();
  });

  emitEvent({ type: "ready", pid: process.pid, defaultConcurrency: resolveDefaultConcurrency(), defaultEncoder: resolveEncoder("auto") });
  scheduleIdleShutdown();
}

function parseCliArgs(argv: string[]) {
  const mode = argv[0];
  const opts: Record<string, string | boolean> = {};
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const eqIdx = arg.indexOf("=");
    if (eqIdx >= 0) {
      opts[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
    } else {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        opts[key] = next;
        i++;
      } else {
        opts[key] = true;
      }
    }
  }
  return { mode, opts };
}

async function main() {
  const { mode, opts } = parseCliArgs(process.argv.slice(2));

  if (mode === "worker") {
    const idleMs = Number(opts["idle-timeout-ms"] ?? DEFAULT_IDLE_TIMEOUT_MS);
    await runWorker(Number.isFinite(idleMs) && idleMs >= 0 ? idleMs : DEFAULT_IDLE_TIMEOUT_MS);
    return;
  }

  if (mode === "render") {
    jsonEventsEnabled = Boolean(opts["json-events"]);
    if (jsonEventsEnabled) {
      console.log = (...args: unknown[]) => console.error(...args);
    }
    const propsPath = String(opts["props"] ?? "");
    const outputPath = String(opts["output"] ?? "");
    if (!propsPath || !outputPath) {
      throw new Error("Missing required --props and --output arguments");
    }
    const concurrency = opts["concurrency"] ? Number(opts["concurrency"]) : undefined;
    const encoder = (opts["encoder"] ? String(opts["encoder"]) : "auto") as EncoderMode;
    const noCache = Boolean(opts["no-cache"]);
    const muted = Boolean(opts["muted"]);

    const pool = new BrowserPool();
    try {
      await executeRender(
        {
          id: "cli",
          propsPath,
          outputPath,
          concurrency,
          encoder,
          noCache,
          muted,
        },
        pool,
        false,
      );
    } finally {
      await pool.invalidate();
    }
    return;
  }

  throw new Error(`Unknown mode "${mode ?? ""}". Expected "render" or "worker".`);
}

main().catch((err) => {
  const msg = err instanceof Error ? err.stack || err.message : String(err);
  if (jsonEventsEnabled) {
    emitEvent({ type: "error", id: "cli", error: err instanceof Error ? err.message : String(err) });
  }
  process.stderr.write(`${msg}\n`);
  process.exit(1);
});
