import {
  findFlowMusicEditor,
  findFlowMusicNewChatButton,
  findFlowMusicSendButton,
  FLOW_MUSIC_AUDIO_DOWNLOAD_BUTTON_SELECTORS,
  FLOW_MUSIC_EXCLUDED_ANCESTOR_SELECTORS,
  FLOW_MUSIC_MESSAGE_TURN_SELECTORS,
  hasVisibleStopButton,
  isElementVisible,
} from "./flowMusicSelectors.ts";
import type {
  DetectedAudioTrack,
  ResponseTurnSnapshot,
  WaitForAudioResult,
} from "./types.ts";

const AUDIO_EXT_RE = /\.(mp3|wav|m4a|aac|ogg|flac|webm)(?:$|[?#])/i;
const FLOW_MEDIA_HOST_RE = /media\.flowmusic\.app/i;

function getAllMessageTurns(doc: Document): Element[] {
  try {
    return Array.from(doc.querySelectorAll(FLOW_MUSIC_MESSAGE_TURN_SELECTORS));
  } catch {
    return [];
  }
}

function getTurnKey(el: Element, index: number): string {
  const id =
    el.getAttribute("data-message-id") ||
    el.getAttribute("data-response-id") ||
    el.id ||
    "";
  return id ? `id:${id}` : `idx:${index}`;
}

export function captureResponseTurnSnapshot(doc: Document): ResponseTurnSnapshot {
  const turns = getAllMessageTurns(doc);
  if (turns.length === 0) {
    return { turnCount: 0, lastTurnKey: "" };
  }
  const lastIdx = turns.length - 1;
  return {
    turnCount: turns.length,
    lastTurnKey: getTurnKey(turns[lastIdx], lastIdx),
  };
}

export function canonicalizeAudioUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("blob:") || trimmed.startsWith("data:")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    return `${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return trimmed;
  }
}

export function mimeToExt(mimeType: string): string {
  const clean = mimeType.toLowerCase().split(";")[0].trim();
  if (clean.includes("wav")) return "wav";
  if (clean.includes("mp4") || clean.includes("m4a")) return "m4a";
  if (clean.includes("aac")) return "aac";
  if (clean.includes("ogg")) return "ogg";
  if (clean.includes("flac")) return "flac";
  if (clean.includes("webm")) return "webm";
  return "mp3";
}

function inferFilenameFromUrl(url: string, fallbackIndex: number, mimeType: string): string {
  try {
    if (!url.startsWith("blob:") && !url.startsWith("data:")) {
      const parsed = new URL(url);
      const seg = parsed.pathname.split("/").filter(Boolean).pop() ?? "";
      if (AUDIO_EXT_RE.test(seg)) {
        return decodeURIComponent(seg);
      }
    }
  } catch {
    // Fallback below
  }
  return `flowmusic-${fallbackIndex + 1}.${mimeToExt(mimeType)}`;
}

function collectElementsDeep(root: ParentNode): Element[] {
  const result: Element[] = [];
  const stack: ParentNode[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    const children = Array.from(current.querySelectorAll("*"));
    for (const el of children) {
      result.push(el);
      const shadow = (el as HTMLElement).shadowRoot;
      if (shadow) {
        stack.push(shadow);
      }
    }
  }
  return result;
}

function isInExcludedArea(el: Element): boolean {
  try {
    return Boolean(el.closest(FLOW_MUSIC_EXCLUDED_ANCESTOR_SELECTORS));
  } catch {
    return false;
  }
}

function findNearbyTitle(el: Element): string | undefined {
  const container =
    el.closest("[data-message-id], [class*='song'], [class*='track'], article, section") ??
    el.parentElement;
  if (!container) return undefined;
  const heading = container.querySelector("h1, h2, h3, h4, [class*='title']");
  const text = heading?.textContent?.trim();
  return text && text.length <= 80 ? text : undefined;
}

/**
 * Scans Flow Music page (or specific turn root) for generated audio elements,
 * media.flowmusic.app / audio download links, or song-card download buttons.
 */
export function scanFlowMusicAudioTracks(
  doc: Document,
  scopeRoot?: ParentNode,
): DetectedAudioTrack[] {
  const tracks: DetectedAudioTrack[] = [];
  const seenKeys = new Set<string>();
  const roots: ParentNode[] = scopeRoot ? [scopeRoot] : [doc.body ?? doc];

  let trackCounter = 0;

  for (const root of roots) {
    const elements = collectElementsDeep(root);

    // 1. Direct <audio> elements (and nested <source>)
    for (const el of elements) {
      if (el.tagName.toLowerCase() !== "audio") continue;
      if (isInExcludedArea(el)) continue;

      const audioEl = el as HTMLAudioElement;
      const sourceEl = audioEl.querySelector("source[src]");
      const rawSrc =
        audioEl.currentSrc ||
        audioEl.getAttribute("src") ||
        sourceEl?.getAttribute("src") ||
        "";
      const canonical = canonicalizeAudioUrl(rawSrc);
      if (!canonical || seenKeys.has(canonical)) continue;
      seenKeys.add(canonical);

      const mimeType =
        sourceEl?.getAttribute("type") ||
        (canonical.toLowerCase().includes(".wav") ? "audio/wav" : "audio/mpeg");
      const dur =
        Number.isFinite(audioEl.duration) && audioEl.duration > 0
          ? Math.round(audioEl.duration * 10) / 10
          : undefined;

      tracks.push({
        key: canonical,
        src: rawSrc,
        filename: inferFilenameFromUrl(rawSrc, trackCounter, mimeType),
        mimeType,
        durationSec: dur,
        title: findNearbyTitle(el),
      });
      trackCounter += 1;
    }

    // 2. Direct audio download/media <a href> links (including media.flowmusic.app)
    for (const el of elements) {
      if (el.tagName.toLowerCase() !== "a") continue;
      if (isInExcludedArea(el)) continue;
      const href = el.getAttribute("href")?.trim() ?? "";
      if (!href) continue;
      const hasAudioExt = AUDIO_EXT_RE.test(href);
      const isFlowMedia = FLOW_MEDIA_HOST_RE.test(href) && !/\.(png|jpg|jpeg|webp|gif|svg)(?:$|[?#])/i.test(href);
      const isDownloadLink = el.hasAttribute("download");
      if (!hasAudioExt && !isFlowMedia && !isDownloadLink) continue;

      const canonical = canonicalizeAudioUrl(href);
      if (!canonical || seenKeys.has(canonical)) continue;
      seenKeys.add(canonical);

      const mimeType = href.toLowerCase().includes(".wav") ? "audio/wav" : "audio/mpeg";
      const dlAttr = el.getAttribute("download")?.trim();
      tracks.push({
        key: canonical,
        src: href,
        filename: dlAttr || inferFilenameFromUrl(href, trackCounter, mimeType),
        mimeType,
        title: findNearbyTitle(el),
      });
      trackCounter += 1;
    }
  }

  // 3. Fallback: detect explicit Download buttons inside song/audio cards
  if (tracks.length === 0) {
    const dlSelector = FLOW_MUSIC_AUDIO_DOWNLOAD_BUTTON_SELECTORS.join(", ");
    let btnIdx = 0;
    for (const root of roots) {
      const buttons = Array.from(root.querySelectorAll(dlSelector));
      for (const btn of buttons) {
        if (isInExcludedArea(btn)) continue;
        if (!isElementVisible(btn)) continue;
        const label =
          `${btn.getAttribute("aria-label") ?? ""} ${btn.getAttribute("title") ?? ""} ${btn.textContent ?? ""}`.toLowerCase();
        const looksLikeAudio =
          label.includes("mp3") ||
          label.includes("wav") ||
          label.includes("audio") ||
          label.includes("music") ||
          label.includes("song") ||
          label.includes("track") ||
          label.includes("download") ||
          label.includes("下载");
        if (!looksLikeAudio) continue;

        const key = `download-btn:${btnIdx}:${label.slice(0, 40)}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        tracks.push({
          key,
          src: "",
          filename: `flowmusic-${trackCounter + 1}.mp3`,
          mimeType: "audio/mpeg",
          requiresDownloadClick: true,
          downloadButtonIndex: btnIdx,
          title: findNearbyTitle(btn),
        });
        btnIdx += 1;
        trackCounter += 1;
      }
    }
  }

  return tracks;
}

function dispatchInputEvent(doc: Document, target: Element, text: string): void {
  const InputEventCtor = doc.defaultView?.InputEvent ?? globalThis.InputEvent;
  if (typeof InputEventCtor === "function") {
    target.dispatchEvent(
      new InputEventCtor("input", { bubbles: true, inputType: "insertText", data: text }),
    );
    return;
  }
  const EventCtor = doc.defaultView?.Event ?? Event;
  target.dispatchEvent(new EventCtor("input", { bubbles: true }));
}

function setReactTextareaValue(doc: Document, ta: HTMLTextAreaElement, text: string): void {
  const viewProto = doc.defaultView?.HTMLTextAreaElement?.prototype;
  const nativeSetter =
    (viewProto && Object.getOwnPropertyDescriptor(viewProto, "value")?.set) ||
    (typeof HTMLTextAreaElement !== "undefined" &&
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set);
  if (nativeSetter) {
    nativeSetter.call(ta, text);
  } else {
    ta.value = text;
  }
}

export function injectTextIntoFlowMusicComposer(
  doc: Document,
  text: string,
): { ok: boolean; error?: string } {
  const editor = findFlowMusicEditor<HTMLElement>(doc);
  if (!editor) {
    return { ok: false, error: "未找到 Flow Music 输入框，请确认已进入对话创作页面。" };
  }

  editor.focus();

  if (editor.tagName.toLowerCase() === "textarea") {
    const ta = editor as HTMLTextAreaElement;
    setReactTextareaValue(doc, ta, text);
    dispatchInputEvent(doc, ta, text);
    const EventCtor = doc.defaultView?.Event ?? Event;
    ta.dispatchEvent(new EventCtor("change", { bubbles: true }));
    return { ok: true };
  }

  try {
    const selection = doc.getSelection?.();
    if (selection) {
      const range = doc.createRange();
      range.selectNodeContents(editor);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    if (typeof doc.execCommand === "function") {
      doc.execCommand("delete", false);
      const inserted = doc.execCommand("insertText", false, text);
      if (inserted && (editor.textContent?.trim().length ?? 0) > 0) {
        dispatchInputEvent(doc, editor, text);
        return { ok: true };
      }
    }
  } catch {
    // Fallback to DOM paragraph replacement
  }

  editor.innerHTML = "";
  const lines = text.split("\n");
  for (const line of lines) {
    const p = doc.createElement("p");
    if (line.length > 0) {
      p.textContent = line;
    } else {
      p.appendChild(doc.createElement("br"));
    }
    editor.appendChild(p);
  }
  dispatchInputEvent(doc, editor, text);
  return { ok: true };
}

export function submitFlowMusicComposer(doc: Document): {
  ok: boolean;
  baselineTurn: ResponseTurnSnapshot;
  baselineKeys: string[];
  error?: string;
} {
  const baselineTurn = captureResponseTurnSnapshot(doc);
  const baselineKeys = scanFlowMusicAudioTracks(doc).map((t) => t.key);

  const sendBtn = findFlowMusicSendButton<HTMLElement>(doc);
  if (sendBtn) {
    sendBtn.click();
    return { ok: true, baselineTurn, baselineKeys };
  }

  // Fallback: press Enter inside the focused editor
  const editor = findFlowMusicEditor<HTMLElement>(doc);
  if (editor) {
    editor.focus();
    const KeyEventCtor = doc.defaultView?.KeyboardEvent ?? KeyboardEvent;
    editor.dispatchEvent(
      new KeyEventCtor("keydown", {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        bubbles: true,
        cancelable: true,
      }),
    );
    return { ok: true, baselineTurn, baselineKeys };
  }

  return {
    ok: false,
    baselineTurn,
    baselineKeys,
    error: "未找到可用的提交按钮（请确认输入框内已有内容且未在生成中）。",
  };
}

export function clickFlowMusicNewChat(doc: Document): {
  ok: boolean;
  method: "button" | "needs-navigation";
} {
  const btn = findFlowMusicNewChatButton<HTMLElement>(doc);
  if (btn) {
    btn.click();
    return { ok: true, method: "button" };
  }
  return { ok: false, method: "needs-navigation" };
}

export interface WaitForAudioOptions {
  baselineKeys: string[];
  baselineTurn: ResponseTurnSnapshot;
  timeoutMs?: number;
  settleMs?: number;
  signal?: AbortSignal;
  getChatUrl?: () => string;
}

export async function waitForNewFlowMusicAudio(
  doc: Document,
  options: WaitForAudioOptions,
): Promise<WaitForAudioResult> {
  const timeoutMs = options.timeoutMs ?? 180_000;
  const settleMs = options.settleMs ?? 2_000;
  const baselineSet = new Set(options.baselineKeys);
  const startedAt = Date.now();
  const chatUrl = () => options.getChatUrl?.() ?? doc.location?.href ?? "";

  const findNewTracks = (): DetectedAudioTrack[] => {
    const found: DetectedAudioTrack[] = [];
    const seen = new Set<string>();
    for (const track of scanFlowMusicAudioTracks(doc)) {
      if (baselineSet.has(track.key) || seen.has(track.key)) continue;
      seen.add(track.key);
      found.push(track);
    }
    return found;
  };

  let settleTimer: ReturnType<typeof setTimeout> | null = null;

  return new Promise<WaitForAudioResult>((resolve) => {
    let finished = false;

    const cleanup = () => {
      if (settleTimer) clearTimeout(settleTimer);
      clearInterval(pollId);
      clearTimeout(timeoutId);
      observer?.disconnect();
      options.signal?.removeEventListener("abort", onAbort);
    };

    const finish = (result: WaitForAudioResult) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(result);
    };

    const onAbort = () => {
      finish({ ok: false, tracks: [], chatUrl: chatUrl(), aborted: true, error: "已取消等待。" });
    };

    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    options.signal?.addEventListener("abort", onAbort);

    const evaluate = () => {
      if (finished) return;
      const generating = hasVisibleStopButton(doc);
      const newTracks = findNewTracks();

      if (newTracks.length > 0 && !generating) {
        if (!settleTimer) {
          settleTimer = setTimeout(() => {
            const finalTracks = findNewTracks();
            finish({
              ok: finalTracks.length > 0,
              tracks: finalTracks,
              chatUrl: chatUrl(),
              error: finalTracks.length > 0 ? undefined : "音频元素在稳定期内消失。",
            });
          }, settleMs);
        }
      } else if (settleTimer && generating) {
        clearTimeout(settleTimer);
        settleTimer = null;
      }
    };

    const observer =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => evaluate())
        : null;

    if (observer && doc.body) {
      observer.observe(doc.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["src", "href", "disabled", "aria-disabled", "aria-label"],
      });
    }

    const pollId = setInterval(() => {
      if (Date.now() - startedAt >= timeoutMs) {
        finish({
          ok: false,
          tracks: [],
          chatUrl: chatUrl(),
          error: `等待音频生成超时（>${Math.round(timeoutMs / 1000)}s）。你可以点击「抓取本页音频回填」手动回填。`,
        });
        return;
      }
      evaluate();
    }, 1000);

    const timeoutId = setTimeout(() => {
      finish({
        ok: false,
        tracks: [],
        chatUrl: chatUrl(),
        error: `等待音频生成超时（>${Math.round(timeoutMs / 1000)}s）。`,
      });
    }, timeoutMs + 500);

    evaluate();
  });
}
