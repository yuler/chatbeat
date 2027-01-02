import {
  CHATBEAT_BRIDGE_SOURCE_EXT,
  CHATBEAT_BRIDGE_SOURCE_WEB,
  type FlowMusicJobStatusEvent,
  type StudioBridgeFromExtMessage,
  type StudioBridgeToExtMessage,
} from "@chatbeat/shared";
import { EXTENSION_VERSION } from "./lib/version.ts";

function postToPage(msg: StudioBridgeFromExtMessage): void {
  try {
    window.postMessage(msg, window.location.origin);
  } catch {
    // Ignore if window origin unavailable
  }
}

function sendRuntimeMessage<T>(payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(response as T);
      });
    } catch (err) {
      reject(err);
    }
  });
}

window.addEventListener("message", (event) => {
  if (event.source !== window) return;
  const data = event.data as StudioBridgeToExtMessage | undefined;
  if (!data || typeof data !== "object" || data.source !== CHATBEAT_BRIDGE_SOURCE_WEB) {
    return;
  }

  switch (data.type) {
    case "CHATBEAT_EXT_PING": {
      postToPage({
        source: CHATBEAT_BRIDGE_SOURCE_EXT,
        requestId: data.requestId,
        type: "CHATBEAT_EXT_PONG",
        version: EXTENSION_VERSION,
      });
      break;
    }

    case "CHATBEAT_EXT_LAUNCH_JOBS": {
      void sendRuntimeMessage<{ ok: boolean; launchedCount?: number; error?: string }>({
        type: "STUDIO_LAUNCH_JOBS",
        jobs: data.jobs,
        staggerMs: data.staggerMs,
      })
        .then((res) => {
          postToPage({
            source: CHATBEAT_BRIDGE_SOURCE_EXT,
            requestId: data.requestId,
            type: "CHATBEAT_EXT_LAUNCH_RESULT",
            ok: Boolean(res?.ok),
            launchedCount: res?.launchedCount,
            error: res?.error,
          });
        })
        .catch((err) => {
          postToPage({
            source: CHATBEAT_BRIDGE_SOURCE_EXT,
            requestId: data.requestId,
            type: "CHATBEAT_EXT_LAUNCH_RESULT",
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        });
      break;
    }

    case "CHATBEAT_EXT_FOCUS_TAB": {
      void sendRuntimeMessage<{ ok: boolean; error?: string }>({
        type: "STUDIO_FOCUS_TAB",
        tabId: data.tabId,
      })
        .then((res) => {
          postToPage({
            source: CHATBEAT_BRIDGE_SOURCE_EXT,
            requestId: data.requestId,
            type: "CHATBEAT_EXT_FOCUS_RESULT",
            ok: Boolean(res?.ok),
            error: res?.error,
          });
        })
        .catch((err) => {
          postToPage({
            source: CHATBEAT_BRIDGE_SOURCE_EXT,
            requestId: data.requestId,
            type: "CHATBEAT_EXT_FOCUS_RESULT",
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        });
      break;
    }
  }
});

chrome.runtime.onMessage.addListener((rawMsg) => {
  if (!rawMsg || typeof rawMsg !== "object") return false;
  const msg = rawMsg as { type?: string; event?: FlowMusicJobStatusEvent };
  if (msg.type === "STUDIO_JOB_EVENT" && msg.event) {
    postToPage({
      source: CHATBEAT_BRIDGE_SOURCE_EXT,
      type: "CHATBEAT_EXT_JOB_EVENT",
      event: msg.event,
    });
  }
  return false;
});
