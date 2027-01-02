import {
  CHATBEAT_BRIDGE_SOURCE_EXT,
  CHATBEAT_BRIDGE_SOURCE_WEB,
  type FlowMusicBatchJobItem,
  type FlowMusicJobStatusEvent,
  type StudioBridgeFromExtMessage,
  type StudioBridgeToExtMessage,
} from "@chatbeat/shared";

let reqSeq = 0;

function nextRequestId(): string {
  reqSeq += 1;
  return `cb-req-${Date.now()}-${reqSeq}`;
}

function sendBridgeRequest<T extends StudioBridgeFromExtMessage>(
  payload: Omit<StudioBridgeToExtMessage, "source" | "requestId">,
  timeoutMs = 1500,
): Promise<T | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  const requestId = nextRequestId();

  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener("message", onMessage);
      resolve(null);
    }, timeoutMs);

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data as StudioBridgeFromExtMessage | undefined;
      if (
        !data ||
        typeof data !== "object" ||
        data.source !== CHATBEAT_BRIDGE_SOURCE_EXT ||
        !("requestId" in data) ||
        data.requestId !== requestId
      ) {
        return;
      }
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(data as T);
    };

    window.addEventListener("message", onMessage);
    window.postMessage(
      {
        ...payload,
        source: CHATBEAT_BRIDGE_SOURCE_WEB,
        requestId,
      } as StudioBridgeToExtMessage,
      window.location.origin,
    );
  });
}

export async function pingChatBeatExtension(
  timeoutMs = 500,
): Promise<{ installed: true; version: string } | { installed: false }> {
  const res = await sendBridgeRequest<
    Extract<StudioBridgeFromExtMessage, { type: "CHATBEAT_EXT_PONG" }>
  >({ type: "CHATBEAT_EXT_PING" }, timeoutMs);
  if (res && res.type === "CHATBEAT_EXT_PONG") {
    return { installed: true, version: res.version };
  }
  return { installed: false };
}

export async function launchFlowMusicJobsViaExtension(
  jobs: FlowMusicBatchJobItem[],
  staggerMs = 2500,
): Promise<
  | { ok: true; launchedCount: number }
  | { ok: false; extensionMissing?: boolean; error: string }
> {
  const res = await sendBridgeRequest<
    Extract<StudioBridgeFromExtMessage, { type: "CHATBEAT_EXT_LAUNCH_RESULT" }>
  >(
    {
      type: "CHATBEAT_EXT_LAUNCH_JOBS",
      jobs,
      staggerMs,
    } as Omit<StudioBridgeToExtMessage, "source" | "requestId">,
    2500,
  );
  if (!res) {
    return {
      ok: false,
      extensionMissing: true,
      error: "未检测到 ChatBeat Flow Music 浏览器扩展",
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      error: res.error || "扩展启动后台生成失败",
    };
  }
  return {
    ok: true,
    launchedCount: res.launchedCount ?? jobs.length,
  };
}

export async function focusFlowMusicTabViaExtension(
  tabId: number,
): Promise<{ ok: boolean; error?: string }> {
  const res = await sendBridgeRequest<
    Extract<StudioBridgeFromExtMessage, { type: "CHATBEAT_EXT_FOCUS_RESULT" }>
  >(
    {
      type: "CHATBEAT_EXT_FOCUS_TAB",
      tabId,
    } as Omit<StudioBridgeToExtMessage, "source" | "requestId">,
    1500,
  );
  if (!res) {
    return { ok: false, error: "未检测到浏览器扩展" };
  }
  return { ok: res.ok, error: res.error };
}

export function subscribeExtensionJobEvents(
  listener: (event: FlowMusicJobStatusEvent) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const onMessage = (event: MessageEvent) => {
    if (event.source !== window) return;
    const data = event.data as StudioBridgeFromExtMessage | undefined;
    if (
      !data ||
      typeof data !== "object" ||
      data.source !== CHATBEAT_BRIDGE_SOURCE_EXT ||
      data.type !== "CHATBEAT_EXT_JOB_EVENT"
    ) {
      return;
    }
    listener(data.event);
  };
  window.addEventListener("message", onMessage);
  return () => window.removeEventListener("message", onMessage);
}
