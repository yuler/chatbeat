import {
  parseFlowMusicHandoffHash,
  type FlowMusicHandoffPayload,
} from "@chatbeat/shared";
import {
  formatFlowMusicSessionTitle,
  prepareFlowMusicComposer,
  renameFlowMusicSession,
  resolveSongCardSrcViaMutedPlay,
  submitFlowMusicComposerAndVerify,
  waitForManualFlowMusicSubmission,
  waitForNewFlowMusicAudio,
} from "./flowMusicAudio.ts";
import { findFlowMusicEditor, isElementVisible } from "./flowMusicSelectors.ts";
import type {
  BackgroundHandoffMessage,
  DetectedAudioTrack,
  HandoffLoadEpisodeResponse,
  HandoffUploadTrackResponse,
} from "./types.ts";

export interface FetchAudioAsBase64Fn {
  (
    src: string,
    fallbackFilename?: string,
  ): Promise<
    | { ok: true; base64: string; mimeType: string; filename: string; size: number }
    | { ok: false; error: string }
  >;
}

export interface HandoffRunnerDeps {
  fetchAudioAsBase64: FetchAudioAsBase64Fn;
  sendBackgroundMessage?: <T>(message: BackgroundHandoffMessage) => Promise<T>;
  editorTimeoutMs?: number;
  sendReadyTimeoutMs?: number;
  submitVerifyTimeoutMs?: number;
  manualSubmitTimeoutMs?: number;
  audioTimeoutMs?: number;
  audioSettleMs?: number;
}

type HudVariant = "running" | "success" | "error" | "aborted";

interface HudState {
  variant: HudVariant;
  subtitle: string;
  message: string;
  detail?: string;
  showAbort?: boolean;
  showRetry?: boolean;
  showOpenStudio?: boolean;
}

function sleep(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(true);
    }, ms);
    const onAbort = () => {
      cleanup();
      resolve(false);
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function looksLikeLoginPage(doc: Document): boolean {
  const candidates = Array.from(
    doc.querySelectorAll("button, a[role='button'], a[href*='login'], a[href*='signin'], a[href*='auth']"),
  );
  return candidates.some((el) => {
    if (!isElementVisible(el)) return false;
    const text = (el.textContent || "").trim().toLowerCase();
    return (
      text === "sign in" ||
      text === "log in" ||
      text === "login" ||
      text === "登录" ||
      text.includes("sign in with google") ||
      text.includes("continue with google")
    );
  });
}

export async function waitForFlowMusicEditor(
  doc: Document,
  timeoutMs = 15_000,
  signal?: AbortSignal,
): Promise<{ found: true } | { found: false; aborted?: boolean; looksLoggedOut?: boolean }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    if (signal?.aborted) {
      return { found: false, aborted: true };
    }
    if (findFlowMusicEditor(doc)) {
      return { found: true };
    }
    const ok = await sleep(350, signal);
    if (!ok) {
      return { found: false, aborted: true };
    }
  }
  return {
    found: false,
    looksLoggedOut: looksLikeLoginPage(doc),
  };
}

function defaultSendBackgroundMessage<T>(
  message: BackgroundHandoffMessage,
): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response as T);
    });
  });
}

function createHandoffHud(callbacks: {
  onAbort: () => void;
  onRetry: () => void;
  onOpenStudio: () => void;
  onClose: () => void;
}) {
  const HOST_ID = "__chatbeat_flowmusic_handoff_hud__";
  const existing = document.getElementById(HOST_ID);
  if (existing) existing.remove();

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.position = "fixed";
  host.style.right = "20px";
  host.style.bottom = "20px";
  host.style.zIndex = "2147483647";
  host.style.pointerEvents = "auto";

  const shadow = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    }
    .card {
      width: 344px;
      max-width: calc(100vw - 32px);
      background: rgba(17, 17, 20, 0.94);
      color: #f4f4f5;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 12px;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.38);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      padding: 12px 14px;
      box-sizing: border-box;
      transition: border-color 160ms ease;
    }
    .card[data-variant="success"] {
      border-color: rgba(16, 185, 129, 0.55);
    }
    .card[data-variant="error"] {
      border-color: rgba(239, 68, 68, 0.58);
    }
    .card[data-variant="aborted"] {
      border-color: rgba(245, 158, 11, 0.5);
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
    }
    .title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      flex-shrink: 0;
      background: #60a5fa;
    }
    .card[data-variant="running"] .dot {
      background: #60a5fa;
      box-shadow: 0 0 0 3px rgba(96, 165, 250, 0.25);
      animation: cb-pulse 1.3s ease-in-out infinite;
    }
    .card[data-variant="success"] .dot {
      background: #10b981;
      box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.24);
    }
    .card[data-variant="error"] .dot {
      background: #ef4444;
      box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.24);
    }
    .card[data-variant="aborted"] .dot {
      background: #f59e0b;
      box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.24);
    }
    @keyframes cb-pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.45; transform: scale(0.85); }
    }
    .title {
      font-size: 12px;
      font-weight: 600;
      color: #ffffff;
      white-space: nowrap;
    }
    .subtitle {
      font-size: 11px;
      color: #a1a1aa;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .close-btn {
      appearance: none;
      border: none;
      background: transparent;
      color: #a1a1aa;
      cursor: pointer;
      width: 22px;
      height: 22px;
      border-radius: 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 15px;
      line-height: 1;
      flex-shrink: 0;
    }
    .close-btn:hover {
      background: rgba(255, 255, 255, 0.1);
      color: #ffffff;
    }
    .message {
      font-size: 12.5px;
      line-height: 1.45;
      color: #e4e4e7;
      word-break: break-word;
    }
    .card[data-variant="success"] .message {
      color: #a7f3d0;
    }
    .card[data-variant="error"] .message {
      color: #fecaca;
    }
    .detail {
      margin-top: 4px;
      font-size: 11px;
      line-height: 1.4;
      color: #a1a1aa;
      word-break: break-word;
    }
    .actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 6px;
      margin-top: 10px;
    }
    .actions:empty {
      display: none;
    }
    .btn {
      appearance: none;
      border-radius: 7px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(255, 255, 255, 0.08);
      color: #f4f4f5;
      font-size: 11.5px;
      font-weight: 500;
      padding: 5px 10px;
      cursor: pointer;
      transition: background 120ms ease, border-color 120ms ease;
    }
    .btn:hover {
      background: rgba(255, 255, 255, 0.15);
    }
    .btn-primary {
      background: #10b981;
      border-color: #10b981;
      color: #052e16;
      font-weight: 600;
    }
    .btn-primary:hover {
      background: #34d399;
      border-color: #34d399;
    }
    .btn-retry {
      background: #ffffff;
      border-color: #ffffff;
      color: #111114;
      font-weight: 600;
    }
    .btn-retry:hover {
      background: #e4e4e7;
    }
    .btn-danger {
      border-color: rgba(239, 68, 68, 0.45);
      color: #fca5a5;
      background: rgba(239, 68, 68, 0.12);
    }
    .btn-danger:hover {
      background: rgba(239, 68, 68, 0.22);
    }
  `;

  const card = document.createElement("div");
  card.className = "card";
  card.dataset.variant = "running";

  const header = document.createElement("div");
  header.className = "header";

  const titleWrap = document.createElement("div");
  titleWrap.className = "title-wrap";
  const dot = document.createElement("span");
  dot.className = "dot";
  const titleEl = document.createElement("span");
  titleEl.className = "title";
  titleEl.textContent = "ChatBeat 自动配乐";
  const subtitleEl = document.createElement("span");
  subtitleEl.className = "subtitle";
  titleWrap.append(dot, titleEl, subtitleEl);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "close-btn";
  closeBtn.title = "关闭";
  closeBtn.textContent = "×";
  closeBtn.addEventListener("click", callbacks.onClose);

  header.append(titleWrap, closeBtn);

  const messageEl = document.createElement("div");
  messageEl.className = "message";

  const detailEl = document.createElement("div");
  detailEl.className = "detail";
  detailEl.style.display = "none";

  const actionsEl = document.createElement("div");
  actionsEl.className = "actions";

  card.append(header, messageEl, detailEl, actionsEl);
  shadow.append(style, card);
  (document.documentElement || document.body).appendChild(host);

  function render(state: HudState): void {
    card.dataset.variant = state.variant;
    subtitleEl.textContent = state.subtitle;
    messageEl.textContent = state.message;
    if (state.detail) {
      detailEl.textContent = state.detail;
      detailEl.style.display = "block";
    } else {
      detailEl.textContent = "";
      detailEl.style.display = "none";
    }

    actionsEl.innerHTML = "";
    if (state.showAbort) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-danger";
      btn.textContent = "中止";
      btn.addEventListener("click", callbacks.onAbort);
      actionsEl.appendChild(btn);
    }
    if (state.showRetry) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-retry";
      btn.textContent = "重试";
      btn.addEventListener("click", callbacks.onRetry);
      actionsEl.appendChild(btn);
    }
    if (state.showOpenStudio) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        state.variant === "success" ? "btn btn-primary" : "btn";
      btn.textContent = "返回 ChatBeat";
      btn.addEventListener("click", callbacks.onOpenStudio);
      actionsEl.appendChild(btn);
    }
  }

  function destroy(): void {
    host.remove();
  }

  return { render, destroy };
}

let activeRunAbort: AbortController | null = null;
let handoffStarted = false;

export function maybeStartFlowMusicHandoff(deps: HandoffRunnerDeps): boolean {
  if (handoffStarted) return false;
  const payload = parseFlowMusicHandoffHash(window.location.hash);
  if (!payload) return false;

  handoffStarted = true;

  // Immediately clear the hash so reloading this tab never re-triggers generation.
  try {
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
  } catch {
    // Ignore history API errors in restricted contexts
  }

  startFlowMusicHandoffSession(payload, deps);
  return true;
}

export function startFlowMusicHandoffSession(
  payload: FlowMusicHandoffPayload,
  deps: HandoffRunnerDeps,
): void {
  const sendBg = deps.sendBackgroundMessage ?? defaultSendBackgroundMessage;
  const episodeRef = `${payload.projectSlug}/${payload.episodeSlug}`;
  let resolvedWebUrl = payload.webUrl;
  let resolvedApiUrl = payload.apiUrl;
  let elapsedTimer: number | null = null;

  const stopElapsedTimer = () => {
    if (elapsedTimer !== null) {
      window.clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
  };

  const abortCurrentRun = () => {
    stopElapsedTimer();
    if (activeRunAbort) {
      activeRunAbort.abort();
      activeRunAbort = null;
    }
  };

  const hud = createHandoffHud({
    onAbort: () => {
      abortCurrentRun();
      hud.render({
        variant: "aborted",
        subtitle: episodeRef,
        message: "已中止自动生成流程。",
        detail: "完整提示词已在剪贴板中，随时可手动粘贴或点击重试。",
        showRetry: true,
        showOpenStudio: true,
      });
    },
    onRetry: () => {
      void executeOnce();
    },
    onOpenStudio: () => {
      void sendBg({
        type: "HANDOFF_OPEN_STUDIO",
        projectSlug: payload.projectSlug,
        episodeSlug: payload.episodeSlug,
        webUrl: resolvedWebUrl,
      }).catch(() => {
        // Ignore navigation error
      });
    },
    onClose: () => {
      abortCurrentRun();
      hud.destroy();
    },
  });

  async function uploadSingleTrack(
    track: DetectedAudioTrack,
    meta: { styleName: string; styleShortName: string; bpm?: number; chatUrl: string },
    signal?: AbortSignal,
  ): Promise<HandoffUploadTrackResponse> {
    if (track.requiresDownloadClick) {
      return {
        ok: false,
        error: "该音频卡片没有直链，请在页面点击下载后于 Studio 手动上传。",
      };
    }

    // For https:// URLs let background try direct fetch first; for blob:/data: fetch in page context immediately.
    const mustFetchInPage =
      !track.src.startsWith("https://") && !track.src.startsWith("http://");

    if (!mustFetchInPage) {
      const directRes = await sendBg<HandoffUploadTrackResponse>({
        type: "HANDOFF_UPLOAD_TRACK",
        projectSlug: payload.projectSlug,
        episodeSlug: payload.episodeSlug,
        jobId: payload.jobId,
        apiUrl: resolvedApiUrl,
        track,
        styleName: meta.styleName,
        styleShortName: meta.styleShortName,
        bpm: meta.bpm,
        chatUrl: meta.chatUrl,
      });
      if (directRes.ok || directRes.skippedDuplicate || !directRes.needsContentFetch) {
        return directRes;
      }
    }

    let fetched = await deps.fetchAudioAsBase64(track.src, track.filename);
    let resolvedTrack = track;

    // Fallback ONLY when direct media.flowmusic.app/clips/<clipId>.m4a fails:
    // muted-play the song card to capture the live clip URL from global <audio> / resource timings.
    if (!fetched.ok && track.clipId) {
      const fallbackSrc = await resolveSongCardSrcViaMutedPlay(document, track.clipId, {
        signal,
      });
      if (fallbackSrc && fallbackSrc !== track.src) {
        resolvedTrack = { ...track, src: fallbackSrc };
        fetched = await deps.fetchAudioAsBase64(fallbackSrc, track.filename);
      }
    }

    if (!fetched.ok) {
      return { ok: false, error: fetched.error };
    }

    return sendBg<HandoffUploadTrackResponse>({
      type: "HANDOFF_UPLOAD_TRACK",
      projectSlug: payload.projectSlug,
      episodeSlug: payload.episodeSlug,
      jobId: payload.jobId,
      apiUrl: resolvedApiUrl,
      track: resolvedTrack,
      base64: fetched.base64,
      mimeType: fetched.mimeType,
      filename: fetched.filename,
      styleName: meta.styleName,
      styleShortName: meta.styleShortName,
      bpm: meta.bpm,
      chatUrl: meta.chatUrl,
    });
  }

  function reportJobStatus(
    status: "running" | "success" | "error",
    meta: {
      episodeTitle: string;
      styleName: string;
      styleShortName: string;
      uploadedCount?: number;
      uploadedLabels?: string[];
      uploadedVersionIds?: string[];
      error?: string;
    },
  ): void {
    const jobId =
      payload.jobId || `${payload.projectSlug}/${payload.episodeSlug}`;
    void sendBg({
      type: "HANDOFF_REPORT_JOB_STATUS",
      event: {
        jobId,
        projectSlug: payload.projectSlug,
        episodeSlug: payload.episodeSlug,
        episodeTitle: meta.episodeTitle,
        styleName: meta.styleName,
        styleShortName: meta.styleShortName,
        status,
        uploadedCount: meta.uploadedCount,
        uploadedLabels: meta.uploadedLabels,
        uploadedVersionIds: meta.uploadedVersionIds,
        error: meta.error,
        timestamp: new Date().toISOString(),
      },
    }).catch(() => {
      // Ignore reporting errors
    });
  }

  async function executeOnce(): Promise<void> {
    abortCurrentRun();
    const ctrl = new AbortController();
    activeRunAbort = ctrl;
    const signal = ctrl.signal;

    let displayLabel = episodeRef;
    let episodeTitle = payload.episodeSlug;
    let styleName = "";
    let styleShortName = "";
    let shouldAutoClose = payload.autoClose;

    try {
      // 1. Load episode prompt from local ChatBeat API or session job store via background worker
      hud.render({
        variant: "running",
        subtitle: displayLabel,
        message: "正在从 ChatBeat 读取风格提示词与歌词...",
        showAbort: true,
      });

      const loaded = await sendBg<HandoffLoadEpisodeResponse>({
        type: "HANDOFF_LOAD_EPISODE",
        projectSlug: payload.projectSlug,
        episodeSlug: payload.episodeSlug,
        jobId: payload.jobId,
        apiUrl: payload.apiUrl,
        webUrl: payload.webUrl,
      });
      if (signal.aborted) return;

      if (!loaded.ok) {
        reportJobStatus("error", {
          episodeTitle,
          styleName,
          styleShortName,
          error: loaded.error,
        });
        hud.render({
          variant: "error",
          subtitle: displayLabel,
          message: loaded.error,
          detail: "完整提示词已复制到剪贴板，也可直接粘贴生成。",
          showRetry: true,
          showOpenStudio: true,
        });
        return;
      }

      episodeTitle = loaded.title || payload.episodeSlug;
      styleName = loaded.styleName || "";
      styleShortName = loaded.styleShortName || loaded.styleName || "";
      shouldAutoClose = payload.autoClose || Boolean(loaded.autoClose);
      displayLabel = styleShortName
        ? `${episodeTitle} · ${styleShortName}`
        : `${episodeTitle} (${payload.episodeSlug})`;
      resolvedWebUrl = loaded.webUrl || resolvedWebUrl;
      resolvedApiUrl = loaded.apiUrl || resolvedApiUrl;

      reportJobStatus("running", {
        episodeTitle,
        styleName,
        styleShortName,
      });

      // 2. Wait for Flow Music composer editor to mount (up to 25s for background tabs)
      hud.render({
        variant: "running",
        subtitle: displayLabel,
        message: "正在等待 Flow Music 输入框加载就绪...",
        showAbort: true,
      });

      const editorReady = await waitForFlowMusicEditor(
        document,
        deps.editorTimeoutMs ?? 25_000,
        signal,
      );
      if (signal.aborted || (!editorReady.found && editorReady.aborted)) return;

      if (!editorReady.found) {
        const msg = editorReady.looksLoggedOut
          ? "检测到当前未登录 Flow Music，请先登录后点击「重试」。"
          : "等待 Flow Music 输入框超时，请确认页面已加载且已登录。";
        reportJobStatus("error", {
          episodeTitle,
          styleName,
          styleShortName,
          error: msg,
        });
        hud.render({
          variant: "error",
          subtitle: displayLabel,
          message: msg,
          detail: "已保留此标签页方便手动处理；完整提示词也已复制到剪贴板。",
          showRetry: true,
          showOpenStudio: true,
        });
        return;
      }

      // 3. Hydration-safe prompt injection & wait for Send button to become enabled
      hud.render({
        variant: "running",
        subtitle: displayLabel,
        message: "正在填入风格提示词与歌词并等待发送按钮就绪...",
        showAbort: true,
      });

      const prepared = await prepareFlowMusicComposer(document, loaded.promptText, {
        readyTimeoutMs: deps.sendReadyTimeoutMs ?? 15_000,
        signal,
      });
      if (signal.aborted || prepared.aborted) return;

      if (!prepared.ok) {
        const msg = prepared.error || "自动填入提示词失败。";
        reportJobStatus("error", {
          episodeTitle,
          styleName,
          styleShortName,
          error: msg,
        });
        hud.render({
          variant: "error",
          subtitle: displayLabel,
          message: msg,
          detail: "已保留此标签页方便手动处理，也可点击重试。",
          showRetry: true,
          showOpenStudio: true,
        });
        return;
      }

      if (!payload.autoRun) {
        hud.render({
          variant: "success",
          subtitle: displayLabel,
          message: "已自动填入提示词与歌词，请在页面确认后手动发送。",
          showOpenStudio: true,
        });
        return;
      }

      if (!(await sleep(200, signal))) return;

      // 4. Submit composer & strictly verify Flow Music accepted the request
      hud.render({
        variant: "running",
        subtitle: displayLabel,
        message: "正在发送生成请求并校验新对话启动...",
        showAbort: true,
      });

      let wasManualTakeover = false;
      const submitted = await submitFlowMusicComposerAndVerify(document, {
        verifyTimeoutMs: deps.submitVerifyTimeoutMs ?? 12_000,
        signal,
        getUrl: () => window.location.href,
      });
      if (signal.aborted || submitted.aborted) return;

      if (!submitted.ok) {
        // Never fall through to audio capture or steal focus; keep tab open, notify Studio,
        // and watch for manual Send so we seamlessly take over once the user clicks Send.
        wasManualTakeover = true;
        const reason = submitted.error || "未能确认自动发送成功";
        const notifyMsg = `${reason}；请切到此标签页手动点击发送（发送后将自动接管监听并回传）`;
        reportJobStatus("error", {
          episodeTitle,
          styleName,
          styleShortName,
          error: notifyMsg,
        });
        hud.render({
          variant: "aborted",
          subtitle: displayLabel,
          message: "未能自动发送，请点击页面发送按钮",
          detail: `${reason}。扩展已保持监听（不会误抓旧歌，也不会自动关闭此页）：你手动点发送后，会自动等待生成并回传到 ChatBeat。`,
          showAbort: true,
          showRetry: true,
          showOpenStudio: true,
        });

        const manualWait = await waitForManualFlowMusicSubmission(
          document,
          submitted.baseline,
          {
            timeoutMs: deps.manualSubmitTimeoutMs ?? 600_000,
            signal,
            getUrl: () => window.location.href,
          },
        );
        if (signal.aborted || manualWait.aborted) return;
        if (!manualWait.ok) {
          hud.render({
            variant: "error",
            subtitle: displayLabel,
            message: manualWait.error || "等待手动发送超时。",
            detail: "完整提示词已在剪贴板中，随时可手动发送或点击重试。",
            showRetry: true,
            showOpenStudio: true,
          });
          return;
        }

        reportJobStatus("running", {
          episodeTitle,
          styleName,
          styleShortName,
        });
      }

      // 5. Wait for newly generated song cards in main session (never #player / sidepanel)
      const startedAt = Date.now();
      const renderWaiting = () => {
        const secs = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
        hud.render({
          variant: "running",
          subtitle: displayLabel,
          message: `等待 Flow Music 生成音频（${secs}s）...`,
          detail:
            shouldAutoClose && !wasManualTakeover
              ? "通常需要 30~90 秒，生成并回填成功后将自动关闭此标签页。"
              : "通常需要 30~90 秒，生成完成后将自动回填到 ChatBeat（保留此标签页）。",
          showAbort: true,
        });
      };
      renderWaiting();
      elapsedTimer = window.setInterval(renderWaiting, 1000);

      const waitRes = await waitForNewFlowMusicAudio(document, {
        baselineKeys: submitted.baselineKeys,
        baselineTurn: submitted.baselineTurn,
        baselineSongIds: submitted.baseline.songIds,
        timeoutMs: deps.audioTimeoutMs ?? 240_000,
        settleMs: deps.audioSettleMs ?? 5_000,
        signal,
        getChatUrl: () => window.location.href,
      });
      stopElapsedTimer();

      if (signal.aborted || waitRes.aborted) return;

      if (!waitRes.ok || waitRes.tracks.length === 0) {
        const msg = waitRes.error || "未检测到新生成的音频。";
        reportJobStatus("error", {
          episodeTitle,
          styleName,
          styleShortName,
          error: msg,
        });
        hud.render({
          variant: "error",
          subtitle: displayLabel,
          message: msg,
          detail: "已保留此标签页；若页面已出音频，可打开扩展侧边栏一键抓取回填。",
          showRetry: true,
          showOpenStudio: true,
        });
        return;
      }

      // 6. Upload generated tracks back to ChatBeat
      const uploadedLabels: string[] = [];
      const uploadedVersionIds: string[] = [];
      let skippedDuplicateCount = 0;
      let anyActivated = false;
      let lastUploadError = "";

      for (let i = 0; i < waitRes.tracks.length; i++) {
        if (signal.aborted) return;
        const track = waitRes.tracks[i];
        hud.render({
          variant: "running",
          subtitle: displayLabel,
          message: `正在回填第 ${i + 1}/${waitRes.tracks.length} 首音频到 ChatBeat...`,
          showAbort: true,
        });

        const res = await uploadSingleTrack(
          track,
          {
            styleName,
            styleShortName,
            bpm: loaded.bpm,
            chatUrl: waitRes.chatUrl || window.location.href,
          },
          signal,
        );
        if (res.ok) {
          uploadedLabels.push(res.audioVersion.label);
          uploadedVersionIds.push(res.audioVersion.id);
          if (res.activated) anyActivated = true;
        } else if (res.skippedDuplicate) {
          skippedDuplicateCount += 1;
        } else {
          lastUploadError = res.error;
        }
      }

      if (uploadedLabels.length === 0) {
        if (skippedDuplicateCount > 0) {
          hud.render({
            variant: "success",
            subtitle: displayLabel,
            message: "检测到该曲目已回传过，已自动去重跳过。",
            showOpenStudio: true,
          });
          return;
        }
        const msg = lastUploadError || "检测到音频但回填失败。";
        reportJobStatus("error", {
          episodeTitle,
          styleName,
          styleShortName,
          error: msg,
        });
        hud.render({
          variant: "error",
          subtitle: displayLabel,
          message: msg,
          detail: "请确认本地 ChatBeat 服务正在运行，然后点击重试或在侧边栏回填。",
          showRetry: true,
          showOpenStudio: true,
        });
        return;
      }

      // 7. Best-effort auto-rename Flow Music side chat to "<episodeTitle> · <styleShortName>"
      const desiredSessionTitle = formatFlowMusicSessionTitle(
        episodeTitle,
        styleShortName,
      );
      if (desiredSessionTitle && !signal.aborted) {
        hud.render({
          variant: "running",
          subtitle: displayLabel,
          message: `已回填 ${uploadedLabels.length} 首，正在重命名对话为「${desiredSessionTitle}」...`,
          showAbort: true,
        });
        try {
          const renameRes = await renameFlowMusicSession(document, desiredSessionTitle, {
            timeoutMs: 5_000,
            signal,
          });
          if (!renameRes.ok && !signal.aborted) {
            console.warn("[ChatBeat] Flow Music 会话自动重命名跳过：", renameRes.error);
          }
        } catch (err) {
          console.warn("[ChatBeat] Flow Music 会话自动重命名异常：", err);
        }
      }
      if (signal.aborted) return;

      reportJobStatus("success", {
        episodeTitle,
        styleName,
        styleShortName,
        uploadedCount: uploadedLabels.length,
        uploadedLabels,
        uploadedVersionIds,
      });

      if (shouldAutoClose && !wasManualTakeover) {
        hud.render({
          variant: "success",
          subtitle: displayLabel,
          message: `已回填 ${uploadedLabels.length} 首配乐（${uploadedLabels.join("、")}）`,
          detail: "回传成功，1.5 秒后自动关闭此标签页...",
          showOpenStudio: true,
        });
        if (await sleep(1500, signal)) {
          void sendBg({ type: "HANDOFF_CLOSE_SELF_TAB" }).catch(() => {
            // Ignore close failure
          });
        }
        return;
      }

      hud.render({
        variant: "success",
        subtitle: displayLabel,
        message: `已回填 ${uploadedLabels.length} 首配乐（${uploadedLabels.join("、")}）`,
        detail: wasManualTakeover
          ? "手动发送接管成功，已为你保留当前标签页，点击下方返回 ChatBeat 试听。"
          : anyActivated
            ? "已自动设为当前剧集生效配乐，点击下方直接返回 ChatBeat 查看。"
            : "已追加为新配乐版本（未覆盖你当前选中的配乐），点击下方返回 ChatBeat 查看。",
        showOpenStudio: true,
      });
    } catch (err) {
      stopElapsedTimer();
      if (signal.aborted) return;
      const msg = `自动流程发生异常：${err instanceof Error ? err.message : String(err)}`;
      reportJobStatus("error", {
        episodeTitle,
        styleName,
        styleShortName,
        error: msg,
      });
      hud.render({
        variant: "error",
        subtitle: displayLabel,
        message: msg,
        detail: "已保留此标签页，可点击重试或手动操作。",
        showRetry: true,
        showOpenStudio: true,
      });
    } finally {
      stopElapsedTimer();
      if (activeRunAbort === ctrl) {
        activeRunAbort = null;
      }
    }
  }

  void executeOnce();
}
