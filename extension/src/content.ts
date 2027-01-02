import {
  clickFlowMusicNewChat,
  mimeToExt,
  prepareFlowMusicComposer,
  renameFlowMusicSession,
  resolveSongCardSrcViaMutedPlay,
  scanFlowMusicAudioTracks,
  submitFlowMusicComposerAndVerify,
  waitForNewFlowMusicAudio,
} from "./lib/flowMusicAudio.ts";
import { maybeStartFlowMusicHandoff } from "./lib/flowMusicHandoffRunner.ts";
import {
  checkFlowMusicSelectorsHealth,
  FLOW_MUSIC_AUDIO_DOWNLOAD_BUTTON_SELECTORS,
  isElementVisible,
} from "./lib/flowMusicSelectors.ts";
import type { ContentMessage } from "./lib/types.ts";

type MessageHandler = (
  message: ContentMessage,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
) => boolean | void;

declare global {
  interface Window {
    __CHATBEAT_FLOWMUSIC_EXT_HANDLER__?: MessageHandler;
    __CHATBEAT_FLOWMUSIC_EXT_BOUND__?: boolean;
  }
}

let activeWaitAbort: AbortController | null = null;

async function fetchAudioAsBase64(
  src: string,
  fallbackFilename?: string,
): Promise<
  | { ok: true; base64: string; mimeType: string; filename: string; size: number }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch(src, { credentials: "include" });
    if (!res.ok) {
      return { ok: false, error: `读取音频失败 (HTTP ${res.status})` };
    }
    const blob = await res.blob();
    const mimeType = blob.type || "audio/mpeg";
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const base64 = btoa(binary);
    const filename =
      fallbackFilename && fallbackFilename.includes(".")
        ? fallbackFilename
        : `flowmusic.${mimeToExt(mimeType)}`;
    return {
      ok: true,
      base64,
      mimeType,
      filename,
      size: bytes.length,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function triggerDownloadButton(index: number): { ok: boolean; error?: string } {
  const selector = FLOW_MUSIC_AUDIO_DOWNLOAD_BUTTON_SELECTORS.join(", ");
  const buttons = Array.from(document.querySelectorAll(selector)).filter((el) =>
    isElementVisible(el),
  ) as HTMLElement[];
  const target = buttons[index] ?? buttons[0];
  if (!target) {
    return { ok: false, error: "未找到音频下载按钮。" };
  }
  target.click();
  return { ok: true };
}

const handler: MessageHandler = (message, _sender, sendResponse) => {
  if (!message || typeof message !== "object" || !("type" in message)) {
    return false;
  }

  switch (message.type) {
    case "HEALTH_CHECK": {
      sendResponse(checkFlowMusicSelectorsHealth(document, window.location.href));
      return false;
    }

    case "START_NEW_CHAT": {
      sendResponse(clickFlowMusicNewChat(document));
      return false;
    }

    case "INJECT_COMPOSER": {
      void prepareFlowMusicComposer(document, message.text, {
        readyTimeoutMs: message.waitForSendReadyMs ?? 15_000,
      }).then(sendResponse);
      return true;
    }

    case "SUBMIT_COMPOSER": {
      void submitFlowMusicComposerAndVerify(document, {
        verifyTimeoutMs: message.verifyTimeoutMs ?? 12_000,
        getUrl: () => window.location.href,
      }).then((res) => {
        sendResponse({
          ok: res.ok,
          verified: res.verified,
          method: res.method,
          baselineTurn: res.baselineTurn,
          baselineKeys: res.baselineKeys,
          error: res.error,
        });
      });
      return true;
    }

    case "SCAN_AUDIO_TRACKS": {
      const tracks = scanFlowMusicAudioTracks(document, {
        latestGroupOnly: message.mode !== "all",
      });
      sendResponse({ ok: true, tracks, chatUrl: window.location.href });
      return false;
    }

    case "WAIT_FOR_NEW_AUDIO": {
      if (activeWaitAbort) {
        activeWaitAbort.abort();
      }
      const ctrl = new AbortController();
      activeWaitAbort = ctrl;
      void waitForNewFlowMusicAudio(document, {
        baselineKeys: message.baselineKeys,
        baselineTurn: message.baselineTurn,
        baselineSongIds: message.baselineTurn?.songIds,
        timeoutMs: message.timeoutMs,
        settleMs: message.settleMs ?? 5_000,
        signal: ctrl.signal,
        getChatUrl: () => window.location.href,
      }).then((res) => {
        if (activeWaitAbort === ctrl) {
          activeWaitAbort = null;
        }
        sendResponse(res);
      });
      return true;
    }

    case "ABORT_WAIT_AUDIO": {
      if (activeWaitAbort) {
        activeWaitAbort.abort();
        activeWaitAbort = null;
      }
      sendResponse({ ok: true });
      return false;
    }

    case "FETCH_AUDIO_AS_BASE64": {
      void fetchAudioAsBase64(message.src, message.filename).then(sendResponse);
      return true;
    }

    case "RESOLVE_SONG_TRACK_SRC": {
      void resolveSongCardSrcViaMutedPlay(document, message.clipId).then((src) => {
        sendResponse({ ok: Boolean(src), src: src ?? undefined });
      });
      return true;
    }

    case "RENAME_SESSION": {
      void renameFlowMusicSession(document, message.title).then(sendResponse);
      return true;
    }

    case "TRIGGER_AUDIO_DOWNLOAD": {
      sendResponse(triggerDownloadButton(message.downloadButtonIndex));
      return false;
    }

    default:
      return false;
  }
};

window.__CHATBEAT_FLOWMUSIC_EXT_HANDLER__ = handler;

if (!window.__CHATBEAT_FLOWMUSIC_EXT_BOUND__) {
  window.__CHATBEAT_FLOWMUSIC_EXT_BOUND__ = true;
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const active = window.__CHATBEAT_FLOWMUSIC_EXT_HANDLER__;
    if (!active) return false;
    return active(msg as ContentMessage, sender, sendResponse);
  });
}

// Auto-trigger 1-round generation & backfill when opened via ChatBeat Studio handoff hash.
maybeStartFlowMusicHandoff({ fetchAudioAsBase64 });
