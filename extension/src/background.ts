import {
  buildFlowMusicHandoffUrl,
  buildStudioEpisodeMusicUrl,
  composeMusicGenerationPrompt,
  getMusicStyleShortName,
  type FlowMusicBatchJobItem,
  type FlowMusicJobStatusEvent,
} from "@chatbeat/shared";
import { ChatBeatClient } from "./lib/api.ts";
import { formatAudioVersionNote } from "./lib/batchRunner.ts";
import {
  createTabSidePanelController,
  parseSidePanelPortTabId,
} from "./lib/sidePanelState.ts";
import { loadPrefs, savePrefs } from "./lib/storage.ts";
import {
  buildEpisodeTrackDedupKey,
  EpisodeTrackDeduplicator,
} from "./lib/trackDedup.ts";
import type {
  BackgroundHandoffMessage,
  HandoffLoadEpisodeResponse,
  HandoffUploadTrackResponse,
} from "./lib/types.ts";
import { EXTENSION_VERSION } from "./lib/version.ts";

const controller = createTabSidePanelController({
  sidePanel: chrome.sidePanel,
  storageSession: chrome.storage?.session,
});

const activePorts = new Map<number, chrome.runtime.Port>();

const JOB_STORAGE_KEY = "chatbeat_handoff_jobs_v1";
const NOTIF_STORAGE_KEY = "chatbeat_notif_targets_v1";
const UPLOADED_TRACKS_STORAGE_KEY = "chatbeat_uploaded_tracks_v1";

const trackDeduplicator = new EpisodeTrackDeduplicator();
let dedupHydrated = false;

async function ensureDedupHydrated(): Promise<void> {
  if (dedupHydrated) return;
  dedupHydrated = true;
  try {
    const stored = (await chrome.storage?.session?.get(UPLOADED_TRACKS_STORAGE_KEY))?.[
      UPLOADED_TRACKS_STORAGE_KEY
    ] as Record<string, number> | undefined;
    if (stored && typeof stored === "object") {
      trackDeduplicator.hydrate(stored);
    }
  } catch {
    // Ignore storage.session errors
  }
}

async function persistDedupSnapshot(): Promise<void> {
  try {
    await chrome.storage?.session?.set({
      [UPLOADED_TRACKS_STORAGE_KEY]: trackDeduplicator.snapshot(),
    });
  } catch {
    // Ignore storage.session errors
  }
}

interface NotificationTarget {
  kind: "studio" | "tab";
  projectSlug: string;
  episodeSlug: string;
  webUrl?: string;
  tabId?: number;
}

const memoryJobs = new Map<string, FlowMusicBatchJobItem>();
const memoryNotifTargets = new Map<string, NotificationTarget>();

async function saveJobToSession(job: FlowMusicBatchJobItem): Promise<void> {
  memoryJobs.set(job.jobId, job);
  try {
    const existing =
      (await chrome.storage?.session?.get(JOB_STORAGE_KEY))?.[JOB_STORAGE_KEY] ?? {};
    const next = { ...(existing as Record<string, FlowMusicBatchJobItem>), [job.jobId]: job };
    await chrome.storage?.session?.set({ [JOB_STORAGE_KEY]: next });
  } catch {
    // Ignore storage.session errors
  }
}

async function getJobFromSession(jobId: string): Promise<FlowMusicBatchJobItem | null> {
  const fromMem = memoryJobs.get(jobId);
  if (fromMem) return fromMem;
  try {
    const stored = (await chrome.storage?.session?.get(JOB_STORAGE_KEY))?.[
      JOB_STORAGE_KEY
    ] as Record<string, FlowMusicBatchJobItem> | undefined;
    const found = stored?.[jobId] ?? null;
    if (found) memoryJobs.set(jobId, found);
    return found;
  } catch {
    return null;
  }
}

async function removeJobFromSession(jobId: string): Promise<void> {
  memoryJobs.delete(jobId);
  try {
    const stored = (await chrome.storage?.session?.get(JOB_STORAGE_KEY))?.[
      JOB_STORAGE_KEY
    ] as Record<string, FlowMusicBatchJobItem> | undefined;
    if (!stored || !(jobId in stored)) return;
    const next = { ...stored };
    delete next[jobId];
    await chrome.storage?.session?.set({ [JOB_STORAGE_KEY]: next });
  } catch {
    // Ignore
  }
}

async function saveNotifTarget(notifId: string, target: NotificationTarget): Promise<void> {
  memoryNotifTargets.set(notifId, target);
  try {
    const existing =
      (await chrome.storage?.session?.get(NOTIF_STORAGE_KEY))?.[NOTIF_STORAGE_KEY] ?? {};
    const next = { ...(existing as Record<string, NotificationTarget>), [notifId]: target };
    await chrome.storage?.session?.set({ [NOTIF_STORAGE_KEY]: next });
  } catch {
    // Ignore
  }
}

async function getNotifTarget(notifId: string): Promise<NotificationTarget | null> {
  const fromMem = memoryNotifTargets.get(notifId);
  if (fromMem) return fromMem;
  try {
    const stored = (await chrome.storage?.session?.get(NOTIF_STORAGE_KEY))?.[
      NOTIF_STORAGE_KEY
    ] as Record<string, NotificationTarget> | undefined;
    return stored?.[notifId] ?? null;
  } catch {
    return null;
  }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function resolveApiClient(overrideApiUrl?: string): Promise<ChatBeatClient> {
  const prefs = await loadPrefs();
  const primary = new ChatBeatClient(prefs.apiUrl);
  if (!overrideApiUrl || overrideApiUrl === primary.apiUrl) {
    return primary;
  }
  if (await primary.health()) {
    return primary;
  }
  return new ChatBeatClient(overrideApiUrl);
}

async function broadcastJobEventToStudio(event: FlowMusicJobStatusEvent): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({
      url: ["http://localhost/*", "http://127.0.0.1/*"],
    });
    for (const tab of tabs) {
      if (typeof tab.id !== "number") continue;
      chrome.tabs.sendMessage(tab.id, { type: "STUDIO_JOB_EVENT", event }, () => {
        // Ignore tabs without studio bridge listener
        void chrome.runtime.lastError;
      });
    }
  } catch {
    // Ignore query errors
  }
}

async function fireNativeNotification(
  event: FlowMusicJobStatusEvent,
  webUrl?: string,
): Promise<void> {
  if (!chrome.notifications?.create) return;
  if (event.status !== "success" && event.status !== "error") return;

  const notifId = `chatbeat-job-${event.jobId}-${event.status}-${Date.now()}`;
  const styleLabel = event.styleShortName || event.styleName || "默认风格";
  const epLabel = event.episodeTitle || event.episodeSlug;

  const isSuccess = event.status === "success";
  const title = isSuccess
    ? `配乐已回传 · ${epLabel}`
    : `配乐生成失败 · ${epLabel}`;
  const message = isSuccess
    ? `「${styleLabel}」已回传 ${event.uploadedCount ?? 1} 首（${(event.uploadedLabels ?? []).join("、") || "新版本"}），点击返回试听`
    : `「${styleLabel}」${event.error || "生成未完成"}，点击切到该标签页处理`;

  await saveNotifTarget(notifId, {
    kind: isSuccess ? "studio" : "tab",
    projectSlug: event.projectSlug,
    episodeSlug: event.episodeSlug,
    webUrl,
    tabId: event.tabId,
  });

  try {
    chrome.notifications.create(notifId, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
      title,
      message,
      priority: isSuccess ? 1 : 2,
    });
  } catch {
    // Ignore OS notification errors
  }
}

async function handleHandoffLoadEpisode(
  msg: Extract<BackgroundHandoffMessage, { type: "HANDOFF_LOAD_EPISODE" }>,
): Promise<HandoffLoadEpisodeResponse> {
  try {
    const prefs = await loadPrefs();
    const client = await resolveApiClient(msg.apiUrl);

    if (msg.jobId) {
      const job = await getJobFromSession(msg.jobId);
      if (job) {
        const webUrl = job.webUrl || msg.webUrl || prefs.webUrl;
        await savePrefs({
          selectedProjectSlug: job.projectSlug,
          selectedEpisodeSlug: job.episodeSlug,
          ...(webUrl ? { webUrl } : {}),
        });
        return {
          ok: true,
          title: job.episodeTitle || job.episodeSlug,
          promptText: job.promptText,
          styleName: job.styleName,
          styleShortName: job.styleShortName || getMusicStyleShortName(job.styleName),
          bpm: job.bpm,
          webUrl,
          apiUrl: job.apiUrl || client.apiUrl,
          autoClose: job.autoClose ?? true,
        };
      }
    }

    const script = await client.getScript(msg.projectSlug, msg.episodeSlug);

    const promptText = composeMusicGenerationPrompt(
      script.musicPrompt?.prompt ?? "",
      script.musicPrompt?.lyrics ?? "",
    );
    if (!promptText) {
      return {
        ok: false,
        error: "该剧集尚未填写风格提示词或歌词，请先在 ChatBeat Studio 中配置。",
      };
    }

    const webUrl = msg.webUrl || prefs.webUrl;
    await savePrefs({
      selectedProjectSlug: msg.projectSlug,
      selectedEpisodeSlug: msg.episodeSlug,
      ...(msg.webUrl ? { webUrl: msg.webUrl } : {}),
    });

    const styleName = script.musicPrompt?.style ?? "";
    return {
      ok: true,
      title: script.title || msg.episodeSlug,
      promptText,
      styleName,
      styleShortName: getMusicStyleShortName(styleName),
      bpm: script.musicPrompt?.bpm,
      webUrl,
      apiUrl: client.apiUrl,
      autoClose: false,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: `无法连接本地 ChatBeat 服务读取剧集（${detail}），请确认 mise run dev 已启动。`,
    };
  }
}

async function handleHandoffUploadTrack(
  msg: Extract<BackgroundHandoffMessage, { type: "HANDOFF_UPLOAD_TRACK" }>,
): Promise<HandoffUploadTrackResponse> {
  await ensureDedupHydrated();
  const dedupKey = buildEpisodeTrackDedupKey(
    msg.projectSlug,
    msg.episodeSlug,
    msg.track,
  );
  if (!trackDeduplicator.tryClaim(dedupKey)) {
    return {
      ok: false,
      skippedDuplicate: true,
      error: "该曲目已由其他标签页回传或正在上传中，已自动去重跳过。",
    };
  }

  let succeeded = false;
  try {
    let bytes: Uint8Array | null = null;
    let mimeType = msg.mimeType || msg.track.mimeType || "audio/mpeg";
    let filename = msg.filename || msg.track.filename || "flowmusic.mp3";

    if (msg.base64) {
      bytes = base64ToUint8Array(msg.base64);
    } else if (
      msg.track.src.startsWith("https://") ||
      msg.track.src.startsWith("http://")
    ) {
      try {
        const res = await fetch(msg.track.src);
        if (res.ok) {
          const blob = await res.blob();
          const arr = new Uint8Array(await blob.arrayBuffer());
          if (arr.length > 0) {
            bytes = arr;
            mimeType = blob.type || mimeType;
          }
        }
      } catch {
        // Fallback to content-script fetch below
      }
      if (!bytes) {
        return {
          ok: false,
          error: "需要从页面上下文拉取音频流",
          needsContentFetch: true,
        };
      }
    } else {
      return {
        ok: false,
        error: "需要从页面上下文拉取本地/Blob 音频",
        needsContentFetch: true,
      };
    }

    if (!bytes || bytes.length === 0) {
      return { ok: false, error: "音频内容为空，回填失败。" };
    }

    const client = await resolveApiClient(msg.apiUrl);
    const shortStyle =
      msg.styleShortName?.trim() || getMusicStyleShortName(msg.styleName);
    const note = formatAudioVersionNote({
      styleName: msg.styleName || shortStyle,
      chatUrl: msg.chatUrl,
    });

    const uploaded = await client.uploadAudioVersion({
      projectSlug: msg.projectSlug,
      episodeSlug: msg.episodeSlug,
      bytes,
      filename,
      mimeType,
      style: shortStyle || msg.styleName || undefined,
      bpm: msg.bpm,
      note,
      durationSec: msg.track.durationSec,
      activate: "auto",
    });

    succeeded = true;
    trackDeduplicator.markUploaded(dedupKey);
    await persistDedupSnapshot();

    return {
      ok: true,
      audioVersion: uploaded.audioVersion,
      activated: uploaded.activated,
    };
  } catch (err) {
    return {
      ok: false,
      error: `回填音频到 ChatBeat 失败：${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    if (!succeeded) {
      trackDeduplicator.releaseClaim(dedupKey);
    }
  }
}

async function handleHandoffOpenStudio(
  msg: Extract<BackgroundHandoffMessage, { type: "HANDOFF_OPEN_STUDIO" }>,
): Promise<{ ok: boolean }> {
  const prefs = await loadPrefs();
  const baseUrl = msg.webUrl || prefs.webUrl;
  const targetUrl = buildStudioEpisodeMusicUrl(
    baseUrl,
    msg.projectSlug,
    msg.episodeSlug,
  );
  const episodePathFragment = `/projects/${encodeURIComponent(msg.projectSlug)}/episodes/${encodeURIComponent(msg.episodeSlug)}`;

  try {
    const originPattern = `${new URL(targetUrl).origin}/*`;
    const tabs = await chrome.tabs.query({ url: originPattern });
    const existing =
      tabs.find(
        (t) => typeof t.id === "number" && t.url?.includes(episodePathFragment),
      ) ?? tabs.find((t) => typeof t.id === "number");
    if (existing && typeof existing.id === "number") {
      await chrome.tabs.update(existing.id, {
        active: true,
        ...(existing.url?.includes(episodePathFragment) ? {} : { url: targetUrl }),
      });
      if (typeof existing.windowId === "number") {
        await chrome.windows.update(existing.windowId, { focused: true });
      }
      return { ok: true };
    }
  } catch {
    // Fallback to opening a new tab below
  }

  await chrome.tabs.create({ url: targetUrl });
  return { ok: true };
}

async function handleFocusTab(tabId: number): Promise<{ ok: boolean; error?: string }> {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab || typeof tab.id !== "number") {
      return { ok: false, error: "该 Flow Music 标签页已关闭" };
    }
    await chrome.tabs.update(tab.id, { active: true });
    if (typeof tab.windowId === "number") {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "该 Flow Music 标签页已关闭或不可用" };
  }
}

async function handleStudioLaunchJobs(
  msg: Extract<BackgroundHandoffMessage, { type: "STUDIO_LAUNCH_JOBS" }>,
): Promise<{ ok: boolean; launchedCount?: number; error?: string }> {
  const jobs = Array.isArray(msg.jobs) ? msg.jobs : [];
  if (jobs.length === 0) {
    return { ok: false, error: "未选择任何音乐风格" };
  }

  const staggerMs = Math.max(0, Math.min(8000, msg.staggerMs ?? 2500));

  for (const job of jobs) {
    await saveJobToSession(job);
    await broadcastJobEventToStudio({
      jobId: job.jobId,
      projectSlug: job.projectSlug,
      episodeSlug: job.episodeSlug,
      episodeTitle: job.episodeTitle,
      styleName: job.styleName,
      styleShortName: job.styleShortName || getMusicStyleShortName(job.styleName),
      status: "queued",
      timestamp: new Date().toISOString(),
    });
  }

  // Launch tabs in background staggered by staggerMs so Flow Music does not rate-limit bursts
  void (async () => {
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      if (i > 0 && staggerMs > 0) {
        await new Promise((r) => setTimeout(r, staggerMs));
      }
      const url = buildFlowMusicHandoffUrl({
        projectSlug: job.projectSlug,
        episodeSlug: job.episodeSlug,
        jobId: job.jobId,
        webUrl: job.webUrl,
        apiUrl: job.apiUrl,
        autoRun: true,
        autoClose: job.autoClose ?? true,
      });
      try {
        const created = await chrome.tabs.create({ url, active: false });
        await broadcastJobEventToStudio({
          jobId: job.jobId,
          projectSlug: job.projectSlug,
          episodeSlug: job.episodeSlug,
          episodeTitle: job.episodeTitle,
          styleName: job.styleName,
          styleShortName: job.styleShortName || getMusicStyleShortName(job.styleName),
          status: "running",
          tabId: created.id,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        await broadcastJobEventToStudio({
          jobId: job.jobId,
          projectSlug: job.projectSlug,
          episodeSlug: job.episodeSlug,
          episodeTitle: job.episodeTitle,
          styleName: job.styleName,
          styleShortName: job.styleShortName || getMusicStyleShortName(job.styleName),
          status: "error",
          error: `无法创建后台标签页：${err instanceof Error ? err.message : String(err)}`,
          timestamp: new Date().toISOString(),
        });
      }
    }
  })();

  return { ok: true, launchedCount: jobs.length };
}

chrome.runtime.onInstalled.addListener(() => {
  void controller.init();
});

chrome.runtime.onStartup.addListener(() => {
  void controller.init();
});

chrome.action.onClicked.addListener((tab) => {
  if (typeof tab.id !== "number") return;
  controller.toggleForTab(tab.id);
});

chrome.notifications?.onClicked?.addListener((notifId) => {
  void (async () => {
    const target = await getNotifTarget(notifId);
    chrome.notifications.clear(notifId);
    if (!target) return;
    if (target.kind === "tab" && typeof target.tabId === "number") {
      const focused = await handleFocusTab(target.tabId);
      if (focused.ok) return;
    }
    await handleHandoffOpenStudio({
      type: "HANDOFF_OPEN_STUDIO",
      projectSlug: target.projectSlug,
      episodeSlug: target.episodeSlug,
      webUrl: target.webUrl,
    });
  })();
});

chrome.runtime.onMessage.addListener((rawMsg, sender, sendResponse) => {
  if (!rawMsg || typeof rawMsg !== "object" || !("type" in rawMsg)) {
    return false;
  }
  const msg = rawMsg as BackgroundHandoffMessage;
  switch (msg.type) {
    case "STUDIO_PING":
      sendResponse({ ok: true, version: EXTENSION_VERSION });
      return false;
    case "STUDIO_LAUNCH_JOBS":
      void handleStudioLaunchJobs(msg).then(sendResponse);
      return true;
    case "STUDIO_FOCUS_TAB":
      void handleFocusTab(msg.tabId).then(sendResponse);
      return true;
    case "HANDOFF_LOAD_EPISODE":
      void handleHandoffLoadEpisode(msg).then(sendResponse);
      return true;
    case "HANDOFF_UPLOAD_TRACK":
      void handleHandoffUploadTrack(msg).then(sendResponse);
      return true;
    case "HANDOFF_OPEN_STUDIO":
      void handleHandoffOpenStudio(msg).then(sendResponse);
      return true;
    case "HANDOFF_CLOSE_SELF_TAB": {
      const tabId = sender.tab?.id;
      if (typeof tabId === "number") {
        void chrome.tabs.remove(tabId).then(
          () => sendResponse({ ok: true }),
          () => sendResponse({ ok: false }),
        );
        return true;
      }
      sendResponse({ ok: false });
      return false;
    }
    case "HANDOFF_REPORT_JOB_STATUS": {
      const enriched: FlowMusicJobStatusEvent = {
        ...msg.event,
        tabId: sender.tab?.id ?? msg.event.tabId,
      };
      void (async () => {
        const job = enriched.jobId ? await getJobFromSession(enriched.jobId) : null;
        await broadcastJobEventToStudio(enriched);
        await fireNativeNotification(enriched, job?.webUrl);
        if (enriched.status === "success" && enriched.jobId) {
          await removeJobFromSession(enriched.jobId);
        }
        sendResponse({ ok: true });
      })();
      return true;
    }
    default:
      return false;
  }
});

chrome.runtime.onConnect.addListener((port) => {
  const tabId = parseSidePanelPortTabId(port.name);
  if (tabId === null) return;

  activePorts.set(tabId, port);
  controller.handlePortConnect(tabId);

  port.onDisconnect.addListener(() => {
    if (activePorts.get(tabId) === port) {
      activePorts.delete(tabId);
      controller.handlePortDisconnect(tabId);
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  activePorts.delete(tabId);
  controller.handleTabRemoved(tabId);
});

void controller.init();
