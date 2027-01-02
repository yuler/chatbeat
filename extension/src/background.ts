import {
  buildStudioEpisodeMusicUrl,
  composeMusicGenerationPrompt,
} from "@chatbeat/shared";
import { ChatBeatClient } from "./lib/api.ts";
import { formatAudioVersionNote } from "./lib/batchRunner.ts";
import {
  createTabSidePanelController,
  parseSidePanelPortTabId,
} from "./lib/sidePanelState.ts";
import { loadPrefs, savePrefs } from "./lib/storage.ts";
import type {
  BackgroundHandoffMessage,
  HandoffLoadEpisodeResponse,
  HandoffUploadTrackResponse,
} from "./lib/types.ts";

const controller = createTabSidePanelController({
  sidePanel: chrome.sidePanel,
  storageSession: chrome.storage?.session,
});

const activePorts = new Map<number, chrome.runtime.Port>();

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

async function handleHandoffLoadEpisode(
  msg: Extract<BackgroundHandoffMessage, { type: "HANDOFF_LOAD_EPISODE" }>,
): Promise<HandoffLoadEpisodeResponse> {
  try {
    const prefs = await loadPrefs();
    const client = await resolveApiClient(msg.apiUrl);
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

    return {
      ok: true,
      title: script.title || msg.episodeSlug,
      promptText,
      styleName: script.musicPrompt?.style ?? "",
      bpm: script.musicPrompt?.bpm,
      webUrl,
      apiUrl: client.apiUrl,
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
    const note = formatAudioVersionNote({
      styleName: msg.styleName,
      chatUrl: msg.chatUrl,
    });

    const uploaded = await client.uploadAudioVersion({
      projectSlug: msg.projectSlug,
      episodeSlug: msg.episodeSlug,
      bytes,
      filename,
      mimeType,
      style: msg.styleName || undefined,
      bpm: msg.bpm,
      note,
      durationSec: msg.track.durationSec,
      activate: "auto",
    });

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
    const existing = tabs.find(
      (t) => typeof t.id === "number" && t.url?.includes(episodePathFragment),
    );
    if (existing && typeof existing.id === "number") {
      await chrome.tabs.update(existing.id, { active: true });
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

chrome.runtime.onMessage.addListener((rawMsg, _sender, sendResponse) => {
  if (!rawMsg || typeof rawMsg !== "object" || !("type" in rawMsg)) {
    return false;
  }
  const msg = rawMsg as BackgroundHandoffMessage;
  switch (msg.type) {
    case "HANDOFF_LOAD_EPISODE":
      void handleHandoffLoadEpisode(msg).then(sendResponse);
      return true;
    case "HANDOFF_UPLOAD_TRACK":
      void handleHandoffUploadTrack(msg).then(sendResponse);
      return true;
    case "HANDOFF_OPEN_STUDIO":
      void handleHandoffOpenStudio(msg).then(sendResponse);
      return true;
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
