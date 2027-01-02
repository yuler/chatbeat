import {
  findFlowMusicEditor,
  findFlowMusicNewChatButton,
  findFlowMusicSendButton,
  findFlowMusicSendButtonAny,
  findFlowMusicSessionMenuButton,
  FLOW_MUSIC_AUDIO_DOWNLOAD_BUTTON_SELECTORS,
  FLOW_MUSIC_EXCLUDED_ANCESTOR_SELECTORS,
  FLOW_MUSIC_MAIN_ROOT_SELECTORS,
  FLOW_MUSIC_MESSAGE_TURN_SELECTORS,
  FLOW_MUSIC_SONG_CARD_SELECTOR,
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
const SONG_CARD_ID_RE =
  /^song-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9_-]{8,})$/i;
const DURATION_MMSS_RE = /\b(\d{1,2}):(\d{2})\b/;
const GENERATING_CARD_TEXT_RE = /\b(?:generating|creating|loading|rendering|composing)\b|生成中|创作中/i;

export const FLOW_MUSIC_CLIP_CDN_BASE = "https://media.flowmusic.app/clips";

export function buildFlowMusicClipUrl(clipId: string): string {
  return `${FLOW_MUSIC_CLIP_CDN_BASE}/${encodeURIComponent(clipId)}.m4a`;
}

export function getFlowMusicChatRoot(doc: Document): ParentNode {
  for (const selector of FLOW_MUSIC_MAIN_ROOT_SELECTORS) {
    try {
      const main = doc.querySelector(selector);
      if (main) return main;
    } catch {
      // Ignore
    }
  }
  return doc.body ?? doc;
}

function getAllMessageTurns(doc: Document): Element[] {
  const root = getFlowMusicChatRoot(doc);
  try {
    return Array.from(root.querySelectorAll(FLOW_MUSIC_MESSAGE_TURN_SELECTORS)).filter(
      (el) => !isInExcludedArea(el),
    );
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

export function extractSongCardClipId(el: Element): string | null {
  const id = el.id?.trim() ?? "";
  if (!id) return null;
  const match = SONG_CARD_ID_RE.exec(id);
  return match ? match[1] : null;
}

export function getAllSongCardIds(doc: Document, scopeRoot?: ParentNode): string[] {
  const root = scopeRoot ?? getFlowMusicChatRoot(doc);
  const ids: string[] = [];
  const seen = new Set<string>();
  try {
    for (const el of Array.from(root.querySelectorAll(FLOW_MUSIC_SONG_CARD_SELECTOR))) {
      if (isInExcludedArea(el)) continue;
      const clipId = extractSongCardClipId(el);
      if (!clipId || seen.has(clipId)) continue;
      seen.add(clipId);
      ids.push(clipId);
    }
  } catch {
    // Ignore
  }
  return ids;
}

export function captureResponseTurnSnapshot(
  doc: Document,
  getUrl?: () => string,
): ResponseTurnSnapshot {
  const turns = getAllMessageTurns(doc);
  const songIds = getAllSongCardIds(doc);
  const url = getUrl?.() ?? doc.location?.href ?? "";
  if (turns.length === 0) {
    return { turnCount: 0, lastTurnKey: "", url, songIds };
  }
  const lastIdx = turns.length - 1;
  return {
    turnCount: turns.length,
    lastTurnKey: getTurnKey(turns[lastIdx], lastIdx),
    url,
    songIds,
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

export function extractClipIdFromUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    const match = /\/clips\/([0-9a-f-]{8,})\.(?:m4a|mp3|wav|ogg|aac|flac|webm)$/i.exec(
      parsed.pathname,
    );
    return match ? match[1] : null;
  } catch {
    return null;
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
    el.closest("[id^='song-'], [data-message-id], [class*='song'], [class*='track'], article, section") ??
    el.parentElement;
  if (!container) return undefined;
  const heading = container.querySelector("h1, h2, h3, h4, [class*='title']");
  const text = heading?.textContent?.trim();
  return text && text.length <= 80 ? text : undefined;
}

function parseDurationFromText(text: string | null | undefined): number | undefined {
  if (!text) return undefined;
  const match = DURATION_MMSS_RE.exec(text);
  if (!match) return undefined;
  const mins = Number(match[1]);
  const secs = Number(match[2]);
  if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60) return undefined;
  const total = mins * 60 + secs;
  return total > 0 ? total : undefined;
}

interface ParsedSongCard {
  clipId: string;
  ready: boolean;
  track: DetectedAudioTrack;
}

function parseSongCardElement(card: Element): ParsedSongCard | null {
  const clipId = extractSongCardClipId(card);
  if (!clipId) return null;

  const playBtn = card.querySelector<HTMLElement>(
    "button[aria-label^='Play ' i], button[aria-label^='Pause ' i], [role='button'][aria-label^='Play ' i], [role='button'][aria-label^='Pause ' i]",
  );
  const playAria = playBtn?.getAttribute("aria-label")?.trim() ?? "";
  const titleFromAria = playAria.replace(/^(?:Play|Pause)\s+/i, "").trim();
  const title = titleFromAria || findNearbyTitle(card) || undefined;

  const durationSec =
    parseDurationFromText(playBtn?.textContent) ??
    parseDurationFromText(card.textContent);

  const busy =
    card.getAttribute("aria-busy") === "true" ||
    Boolean(card.querySelector("[aria-busy='true']"));
  const playDisabled =
    !playBtn ||
    Boolean((playBtn as HTMLButtonElement).disabled) ||
    playBtn.getAttribute("aria-disabled") === "true";
  const cardText = (card.textContent ?? "").trim();
  const looksGenerating = !durationSec && GENERATING_CARD_TEXT_RE.test(cardText);

  const ready = !busy && !playDisabled && !looksGenerating;
  const src = buildFlowMusicClipUrl(clipId);

  return {
    clipId,
    ready,
    track: {
      key: `song:${clipId}`,
      clipId,
      source: "song-card",
      src,
      filename: `${clipId}.m4a`,
      mimeType: "audio/mp4",
      durationSec,
      title,
    },
  };
}

export interface ScanAudioTracksOptions {
  scopeRoot?: ParentNode;
  /** When true, prefer only the last .render-group-clip in main (for manual side-panel capture). */
  latestGroupOnly?: boolean;
  /** When true, ignore song cards that are still generating (Play disabled / aria-busy). */
  includeOnlyReadySongCards?: boolean;
}

function resolveSongCardScanRoots(doc: Document, options: ScanAudioTracksOptions): ParentNode[] {
  const baseRoot = options.scopeRoot ?? getFlowMusicChatRoot(doc);
  if (options.latestGroupOnly) {
    try {
      const groups = Array.from(baseRoot.querySelectorAll(".render-group-clip")).filter(
        (g) => !isInExcludedArea(g) && Boolean(g.querySelector(FLOW_MUSIC_SONG_CARD_SELECTOR)),
      );
      if (groups.length > 0) {
        return [groups[groups.length - 1]];
      }
    } catch {
      // Fall through to baseRoot
    }
  }
  return [baseRoot];
}

function scanParsedSongCards(doc: Document, options: ScanAudioTracksOptions = {}): ParsedSongCard[] {
  const roots = resolveSongCardScanRoots(doc, options);
  const parsed: ParsedSongCard[] = [];
  const seen = new Set<string>();

  for (const root of roots) {
    try {
      for (const card of Array.from(root.querySelectorAll(FLOW_MUSIC_SONG_CARD_SELECTOR))) {
        if (isInExcludedArea(card)) continue;
        const item = parseSongCardElement(card);
        if (!item || seen.has(item.clipId)) continue;
        seen.add(item.clipId);
        parsed.push(item);
      }
    } catch {
      // Ignore
    }
  }
  return parsed;
}

/**
 * Scans Flow Music main chat session (never #player or sidepanel Library) for:
 * 1. Real Flow Music song cards (div#song-<uuid> inside main / .render-group-clip)
 * 2. Scoped <audio> elements inside chat root (excluding global #player & bare body <audio>)
 * 3. Direct media.flowmusic.app / audio download links inside chat root
 * 4. Fallback explicit download buttons inside chat root
 */
export function scanFlowMusicAudioTracks(
  doc: Document,
  scopeRootOrOptions?: ParentNode | ScanAudioTracksOptions,
): DetectedAudioTrack[] {
  const options: ScanAudioTracksOptions =
    scopeRootOrOptions && "querySelectorAll" in scopeRootOrOptions
      ? { scopeRoot: scopeRootOrOptions }
      : (scopeRootOrOptions as ScanAudioTracksOptions | undefined) ?? {};

  const tracks: DetectedAudioTrack[] = [];
  const seenKeys = new Set<string>();

  // 1. Primary on real Flow Music: div#song-<uuid> cards inside main chat
  const songCards = scanParsedSongCards(doc, options);
  if (songCards.length > 0) {
    for (const item of songCards) {
      if (options.includeOnlyReadySongCards && !item.ready) continue;
      if (seenKeys.has(item.track.key)) continue;
      seenKeys.add(item.track.key);
      tracks.push(item.track);
    }
    return tracks;
  }

  const chatRoot = options.scopeRoot ?? getFlowMusicChatRoot(doc);
  const hasDedicatedMain = Boolean(
    !options.scopeRoot &&
      FLOW_MUSIC_MAIN_ROOT_SELECTORS.some((sel) => {
        try {
          return Boolean(doc.querySelector(sel));
        } catch {
          return false;
        }
      }),
  );

  const elements = collectElementsDeep(chatRoot);
  let trackCounter = 0;

  // 2. Scoped <audio> elements inside chat root
  for (const el of elements) {
    if (el.tagName.toLowerCase() !== "audio") continue;
    if (isInExcludedArea(el)) continue;
    // Skip bare detached/global player <audio> mounted directly under <body> when no main exists
    if (!hasDedicatedMain && el.parentElement === doc.body && doc.querySelector("#player")) {
      continue;
    }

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
      (canonical.toLowerCase().includes(".wav")
        ? "audio/wav"
        : canonical.toLowerCase().includes(".m4a")
          ? "audio/mp4"
          : "audio/mpeg");
    const dur =
      Number.isFinite(audioEl.duration) && audioEl.duration > 0
        ? Math.round(audioEl.duration * 10) / 10
        : undefined;
    const clipId = extractClipIdFromUrl(rawSrc) ?? undefined;

    tracks.push({
      key: clipId ? `song:${clipId}` : canonical,
      clipId,
      source: "audio-element",
      src: rawSrc,
      filename: inferFilenameFromUrl(rawSrc, trackCounter, mimeType),
      mimeType,
      durationSec: dur,
      title: findNearbyTitle(el),
    });
    trackCounter += 1;
  }

  // 3. Direct audio download/media <a href> links inside chat root
  for (const el of elements) {
    if (el.tagName.toLowerCase() !== "a") continue;
    if (isInExcludedArea(el)) continue;
    const href = el.getAttribute("href")?.trim() ?? "";
    if (!href) continue;
    const hasAudioExt = AUDIO_EXT_RE.test(href);
    const isFlowMedia =
      FLOW_MEDIA_HOST_RE.test(href) &&
      !/\.(png|jpg|jpeg|webp|gif|svg)(?:$|[?#])/i.test(href);
    const isDownloadLink = el.hasAttribute("download");
    if (!hasAudioExt && !isFlowMedia && !isDownloadLink) continue;

    const canonical = canonicalizeAudioUrl(href);
    if (!canonical || seenKeys.has(canonical)) continue;
    seenKeys.add(canonical);

    const mimeType = href.toLowerCase().includes(".wav")
      ? "audio/wav"
      : href.toLowerCase().includes(".m4a")
        ? "audio/mp4"
        : "audio/mpeg";
    const dlAttr = el.getAttribute("download")?.trim();
    const clipId = extractClipIdFromUrl(href) ?? undefined;
    tracks.push({
      key: clipId ? `song:${clipId}` : canonical,
      clipId,
      source: "media-link",
      src: href,
      filename: dlAttr || inferFilenameFromUrl(href, trackCounter, mimeType),
      mimeType,
      title: findNearbyTitle(el),
    });
    trackCounter += 1;
  }

  // 4. Fallback: detect explicit Download buttons inside chat root
  if (tracks.length === 0) {
    const dlSelector = FLOW_MUSIC_AUDIO_DOWNLOAD_BUTTON_SELECTORS.join(", ");
    let btnIdx = 0;
    const buttons = Array.from(chatRoot.querySelectorAll(dlSelector));
    for (const btn of buttons) {
      if (isInExcludedArea(btn)) continue;
      if (!isElementVisible(btn)) continue;
      const label =
        `${btn.getAttribute("aria-label") ?? ""} ${btn.getAttribute("title") ?? ""} ${btn.textContent ?? ""}`.toLowerCase();
      const looksLikeAudio =
        label.includes("mp3") ||
        label.includes("m4a") ||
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
        source: "download-button",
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

  return tracks;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve(true);
    }, ms);
    const onAbort = () => {
      cleanup();
      resolve(false);
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function dispatchInputEvent(
  doc: Document,
  target: Element,
  text: string,
  inputType: "insertText" | "deleteContentBackward" = "insertText",
): void {
  const InputEventCtor = doc.defaultView?.InputEvent ?? globalThis.InputEvent;
  if (typeof InputEventCtor === "function") {
    target.dispatchEvent(
      new InputEventCtor("input", {
        bubbles: true,
        composed: true,
        inputType,
        data: inputType === "insertText" ? text : null,
      }),
    );
    return;
  }
  const EventCtor = doc.defaultView?.Event ?? Event;
  target.dispatchEvent(new EventCtor("input", { bubbles: true, composed: true }));
}

function writeNativeTextareaValue(doc: Document, ta: HTMLTextAreaElement, text: string): void {
  const prevValue = ta.value;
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

  // Also reset _valueTracker when accessible (same-world / unit tests).
  const tracker = (
    ta as HTMLTextAreaElement & { _valueTracker?: { setValue?: (v: string) => void } }
  )._valueTracker;
  if (tracker && typeof tracker.setValue === "function") {
    tracker.setValue(prevValue === text ? "" : prevValue);
  }
}

export function getFlowMusicEditorText(doc: Document): string {
  const editor = findFlowMusicEditor<HTMLElement>(doc);
  if (!editor) return "";
  if (editor.tagName.toLowerCase() === "textarea") {
    return ((editor as HTMLTextAreaElement).value ?? "").trim();
  }
  return (editor.textContent ?? "").trim();
}

export function injectTextIntoFlowMusicComposer(
  doc: Document,
  text: string,
  options?: { forceResetTracker?: boolean; tryExecCommand?: boolean },
): { ok: boolean; error?: string } {
  const editor = findFlowMusicEditor<HTMLElement>(doc);
  if (!editor) {
    return { ok: false, error: "未找到 Flow Music 输入框，请确认已进入对话创作页面。" };
  }

  editor.focus();

  if (editor.tagName.toLowerCase() === "textarea") {
    const ta = editor as HTMLTextAreaElement;
    const EventCtor = doc.defaultView?.Event ?? Event;

    // Chrome extension content scripts run in an Isolated World and cannot read React's
    // main-world `_valueTracker`. If `ta.value` already equals `text` (e.g. written before
    // Next.js finished hydrating), React's main-world tracker caches `text` and ignores
    // subsequent `input` events with the same value. Writing "" + input first forces React's
    // main-world tracker to transition to "", guaranteeing the real `text` input triggers onChange.
    if (options?.forceResetTracker || ta.value === text) {
      writeNativeTextareaValue(doc, ta, "");
      dispatchInputEvent(doc, ta, "", "deleteContentBackward");
    }

    if (options?.tryExecCommand && typeof doc.execCommand === "function") {
      try {
        ta.select();
        const inserted = doc.execCommand("insertText", false, text);
        if (inserted && ta.value === text) {
          dispatchInputEvent(doc, ta, text, "insertText");
          ta.dispatchEvent(new EventCtor("change", { bubbles: true, composed: true }));
          return { ok: true };
        }
      } catch {
        // Fall through to native setter
      }
    }

    writeNativeTextareaValue(doc, ta, text);
    dispatchInputEvent(doc, ta, text, "insertText");
    ta.dispatchEvent(new EventCtor("change", { bubbles: true, composed: true }));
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

/**
 * Hydration-safe composer preparation:
 * Injects text and waits until Flow Music's Send button actually becomes enabled
 * (re-injecting if Next.js hydration finished after our initial write).
 */
export async function prepareFlowMusicComposer(
  doc: Document,
  text: string,
  options?: {
    readyTimeoutMs?: number;
    pollIntervalMs?: number;
    signal?: AbortSignal;
  },
): Promise<{ ok: boolean; sendButtonReady: boolean; aborted?: boolean; error?: string }> {
  const first = injectTextIntoFlowMusicComposer(doc, text);
  if (!first.ok) {
    return { ok: false, sendButtonReady: false, error: first.error };
  }

  const readyTimeoutMs = options?.readyTimeoutMs ?? 15_000;
  const pollIntervalMs = options?.pollIntervalMs ?? 200;

  if (findFlowMusicSendButton(doc)) {
    return { ok: true, sendButtonReady: true };
  }

  const startedAt = Date.now();
  let lastReinjectAt = startedAt;
  let reinjectCount = 0;

  while (Date.now() - startedAt < readyTimeoutMs) {
    const ok = await sleepAbortable(pollIntervalMs, options?.signal);
    if (!ok) {
      return { ok: false, sendButtonReady: false, aborted: true, error: "已取消操作。" };
    }
    if (findFlowMusicSendButton(doc)) {
      return { ok: true, sendButtonReady: true };
    }

    // Re-trigger React controlled input periodically while waiting for Next.js hydration.
    // Force tracker reset ("", input -> text, input) to break Isolated-World _valueTracker staleness.
    const now = Date.now();
    if (now - lastReinjectAt >= 750) {
      lastReinjectAt = now;
      reinjectCount += 1;
      const sendAny = findFlowMusicSendButtonAny(doc);
      if (sendAny || getFlowMusicEditorText(doc).length === 0) {
        injectTextIntoFlowMusicComposer(doc, text, {
          forceResetTracker: true,
          tryExecCommand: reinjectCount >= 3 && reinjectCount % 2 === 1,
        });
        if (findFlowMusicSendButton(doc)) {
          return { ok: true, sendButtonReady: true };
        }
      }
    }
  }

  return {
    ok: true,
    sendButtonReady: Boolean(findFlowMusicSendButton(doc)),
  };
}

export interface SubmissionBaseline {
  url: string;
  turn: ResponseTurnSnapshot;
  audioKeys: string[];
  songIds: string[];
  editorTextLength: number;
  promptSnippet: string;
  snippetAlreadyInChat: boolean;
}

function extractPromptSnippet(text: string): string {
  const firstLine =
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length >= 6) ?? "";
  return firstLine.slice(0, 28);
}

function isSnippetPresentInChatMain(doc: Document, snippet: string): boolean {
  if (!snippet) return false;
  const root = getFlowMusicChatRoot(doc);
  try {
    const nodes = Array.from(root.querySelectorAll("p, span, div, pre, li"));
    for (const el of nodes) {
      if (isInExcludedArea(el)) continue;
      if (el.closest("textarea, input, [contenteditable='true'], [class*='rounded-prompt']")) {
        continue;
      }
      if (el.querySelector("textarea, [contenteditable='true']")) continue;
      const txt = el.textContent ?? "";
      if (txt.includes(snippet)) return true;
    }
  } catch {
    // Ignore
  }
  return false;
}

export function captureSubmissionBaseline(
  doc: Document,
  getUrl?: () => string,
): SubmissionBaseline {
  const url = getUrl?.() ?? doc.location?.href ?? "";
  const turn = captureResponseTurnSnapshot(doc, () => url);
  const songIds = turn.songIds ?? getAllSongCardIds(doc);
  const audioKeys = scanFlowMusicAudioTracks(doc).map((t) => t.key);
  const editorText = getFlowMusicEditorText(doc);
  const promptSnippet = extractPromptSnippet(editorText);
  const snippetAlreadyInChat = isSnippetPresentInChatMain(doc, promptSnippet);
  return {
    url,
    turn,
    audioKeys,
    songIds,
    editorTextLength: editorText.length,
    promptSnippet,
    snippetAlreadyInChat,
  };
}

export function isFlowMusicSessionUrlChanged(beforeUrl: string, afterUrl: string): boolean {
  if (!beforeUrl || !afterUrl || beforeUrl === afterUrl) return false;
  try {
    const prev = new URL(beforeUrl);
    const next = new URL(afterUrl);
    return prev.pathname !== next.pathname;
  } catch {
    return beforeUrl !== afterUrl;
  }
}

export function hasSubmissionEvidence(
  doc: Document,
  baseline: SubmissionBaseline,
  getUrl?: () => string,
): boolean {
  const currentUrl = getUrl?.() ?? doc.location?.href ?? "";
  if (isFlowMusicSessionUrlChanged(baseline.url, currentUrl)) {
    return true;
  }

  const baselineSongSet = new Set(baseline.songIds);
  const currentSongIds = getAllSongCardIds(doc);
  if (currentSongIds.some((id) => !baselineSongSet.has(id))) {
    return true;
  }

  const currentTurn = captureResponseTurnSnapshot(doc, () => currentUrl);
  const turnChanged =
    currentTurn.turnCount > baseline.turn.turnCount ||
    (currentTurn.lastTurnKey !== "" && currentTurn.lastTurnKey !== baseline.turn.lastTurnKey);
  const generating = hasVisibleStopButton(doc);

  const currentEditorLen = getFlowMusicEditorText(doc).length;
  const editorCleared =
    baseline.editorTextLength > 0 &&
    (currentEditorLen === 0 || currentEditorLen < Math.min(20, baseline.editorTextLength * 0.2));

  const snippetAppeared =
    Boolean(baseline.promptSnippet) &&
    !baseline.snippetAlreadyInChat &&
    isSnippetPresentInChatMain(doc, baseline.promptSnippet);

  if (editorCleared && (turnChanged || generating || snippetAppeared)) {
    return true;
  }
  if (turnChanged && generating) {
    return true;
  }

  return false;
}

function triggerFullButtonClick(doc: Document, btn: HTMLElement): void {
  const view = doc.defaultView;
  const PointerCtor = view?.PointerEvent ?? globalThis.PointerEvent;
  const MouseCtor = view?.MouseEvent ?? globalThis.MouseEvent;
  try {
    if (typeof PointerCtor === "function") {
      btn.dispatchEvent(new PointerCtor("pointerdown", { bubbles: true, cancelable: true, composed: true }));
    }
    if (typeof MouseCtor === "function") {
      btn.dispatchEvent(new MouseCtor("mousedown", { bubbles: true, cancelable: true, composed: true }));
    }
    if (typeof PointerCtor === "function") {
      btn.dispatchEvent(new PointerCtor("pointerup", { bubbles: true, cancelable: true, composed: true }));
    }
    if (typeof MouseCtor === "function") {
      btn.dispatchEvent(new MouseCtor("mouseup", { bubbles: true, cancelable: true, composed: true }));
    }
  } catch {
    // Ignore synthetic pointer/mouse errors in minimal DOMs
  }
  btn.click();
}

function dispatchEnterSequence(doc: Document, editor: HTMLElement): void {
  editor.focus();
  const KeyEventCtor = doc.defaultView?.KeyboardEvent ?? KeyboardEvent;
  for (const eventType of ["keydown", "keypress", "keyup"] as const) {
    editor.dispatchEvent(
      new KeyEventCtor(eventType, {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    );
  }
}

export function submitFlowMusicComposer(doc: Document): {
  ok: boolean;
  baselineTurn: ResponseTurnSnapshot;
  baselineKeys: string[];
  method?: "button" | "enter";
  error?: string;
} {
  const baseline = captureSubmissionBaseline(doc);

  const sendBtn = findFlowMusicSendButton<HTMLElement>(doc);
  if (sendBtn) {
    triggerFullButtonClick(doc, sendBtn);
    return {
      ok: true,
      baselineTurn: baseline.turn,
      baselineKeys: baseline.audioKeys,
      method: "button",
    };
  }

  // Fallback: press Enter inside the focused editor only if no disabled Send button is blocking us
  const disabledSendBtn = findFlowMusicSendButtonAny<HTMLElement>(doc);
  if (disabledSendBtn) {
    return {
      ok: false,
      baselineTurn: baseline.turn,
      baselineKeys: baseline.audioKeys,
      error: "发送按钮仍处于禁用状态，Flow Music 尚未识别输入内容。",
    };
  }

  const editor = findFlowMusicEditor<HTMLElement>(doc);
  if (editor) {
    dispatchEnterSequence(doc, editor);
    return {
      ok: true,
      baselineTurn: baseline.turn,
      baselineKeys: baseline.audioKeys,
      method: "enter",
    };
  }

  return {
    ok: false,
    baselineTurn: baseline.turn,
    baselineKeys: baseline.audioKeys,
    error: "未找到可用的提交按钮（请确认输入框内已有内容且未在生成中）。",
  };
}

export interface VerifiedSubmitResult {
  ok: boolean;
  verified: boolean;
  aborted?: boolean;
  method?: "button" | "enter";
  baseline: SubmissionBaseline;
  baselineTurn: ResponseTurnSnapshot;
  baselineKeys: string[];
  error?: string;
}

/**
 * Clicks Send (retrying up to 3 attempts if a background tab or mid-hydration click was dropped)
 * and strictly verifies that Flow Music actually accepted the prompt (URL changed / editor cleared
 * + turn, user bubble, or generating state).
 */
export async function submitFlowMusicComposerAndVerify(
  doc: Document,
  options?: {
    verifyTimeoutMs?: number;
    pollIntervalMs?: number;
    retryIntervalMs?: number;
    maxAttempts?: number;
    signal?: AbortSignal;
    getUrl?: () => string;
  },
): Promise<VerifiedSubmitResult> {
  const getUrl = options?.getUrl ?? (() => doc.location?.href ?? "");
  const baseline = captureSubmissionBaseline(doc, getUrl);
  const verifyTimeoutMs = options?.verifyTimeoutMs ?? 12_000;
  const pollIntervalMs = options?.pollIntervalMs ?? 200;
  const retryIntervalMs = options?.retryIntervalMs ?? 2_500;
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 3);

  let method: "button" | "enter" | undefined;
  let attempts = 0;
  let lastAttemptAt = 0;
  let lastBlockReason = "";

  const tryTriggerSubmit = (attemptIndex: number): boolean => {
    const sendBtn = findFlowMusicSendButton<HTMLElement>(doc);
    if (sendBtn) {
      triggerFullButtonClick(doc, sendBtn);
      method = "button";
      lastBlockReason = "";
      return true;
    }

    const disabledSend = findFlowMusicSendButtonAny<HTMLElement>(doc);
    if (disabledSend) {
      const currentText = getFlowMusicEditorText(doc);
      if (currentText.length > 0) {
        // Attempt to bust React's main-world _valueTracker and re-enable the Send button
        injectTextIntoFlowMusicComposer(doc, currentText, {
          forceResetTracker: true,
          tryExecCommand: attemptIndex >= 2,
        });
        const enabledNow = findFlowMusicSendButton<HTMLElement>(doc);
        if (enabledNow) {
          triggerFullButtonClick(doc, enabledNow);
          method = "button";
          lastBlockReason = "";
          return true;
        }
      }
      lastBlockReason = "「Send message」按钮仍为禁用状态（React 状态未同步）";
      return false;
    }

    const editor = findFlowMusicEditor<HTMLElement>(doc);
    if (editor) {
      dispatchEnterSequence(doc, editor);
      method = "enter";
      lastBlockReason = "";
      return true;
    }

    lastBlockReason = "未找到发送按钮或输入框";
    return false;
  };

  attempts = 1;
  lastAttemptAt = Date.now();
  const firstTriggered = tryTriggerSubmit(attempts);

  if (!firstTriggered && findFlowMusicSendButtonAny(doc) && maxAttempts === 1) {
    return {
      ok: false,
      verified: false,
      baseline,
      baselineTurn: baseline.turn,
      baselineKeys: baseline.audioKeys,
      error: `已填入提示词，但${lastBlockReason}，未能自动发送。`,
    };
  }

  const deadline = Date.now() + verifyTimeoutMs;
  while (Date.now() <= deadline) {
    if (options?.signal?.aborted) {
      return {
        ok: false,
        verified: false,
        aborted: true,
        method,
        baseline,
        baselineTurn: baseline.turn,
        baselineKeys: baseline.audioKeys,
        error: "已取消发送。",
      };
    }
    if (hasSubmissionEvidence(doc, baseline, getUrl)) {
      return {
        ok: true,
        verified: true,
        method,
        baseline,
        baselineTurn: baseline.turn,
        baselineKeys: baseline.audioKeys,
      };
    }

    const now = Date.now();
    const editorStillHasText = getFlowMusicEditorText(doc).length > 0;
    if (
      attempts < maxAttempts &&
      editorStillHasText &&
      now - lastAttemptAt >= retryIntervalMs
    ) {
      attempts += 1;
      lastAttemptAt = now;
      const triggered = tryTriggerSubmit(attempts);
      // On the final attempt, if Send button was enabled and clicked earlier without effect,
      // also dispatch Enter inside the editor as a secondary signal.
      if (!triggered || attempts === maxAttempts) {
        const editor = findFlowMusicEditor<HTMLElement>(doc);
        const sendAny = findFlowMusicSendButtonAny<HTMLButtonElement>(doc);
        if (editor && !(sendAny && (sendAny.disabled || sendAny.getAttribute("aria-disabled") === "true"))) {
          dispatchEnterSequence(doc, editor);
        }
      }
    }

    const ok = await sleepAbortable(pollIntervalMs, options?.signal);
    if (!ok) {
      return {
        ok: false,
        verified: false,
        aborted: true,
        method,
        baseline,
        baselineTurn: baseline.turn,
        baselineKeys: baseline.audioKeys,
        error: "已取消发送。",
      };
    }
  }

  const reasonSuffix = lastBlockReason
    ? `（原因：${lastBlockReason}）`
    : "（已点击发送但未检测到新对话或输入框清空）";

  return {
    ok: false,
    verified: false,
    method,
    baseline,
    baselineTurn: baseline.turn,
    baselineKeys: baseline.audioKeys,
    error: `未能确认 Flow Music 已发出请求${reasonSuffix}，已中止自动抓歌以防误抓旧曲。`,
  };
}

/**
 * Keeps watching the tab after auto-submit failure until the user manually clicks Send.
 */
export async function waitForManualFlowMusicSubmission(
  doc: Document,
  baseline: SubmissionBaseline,
  options?: {
    timeoutMs?: number;
    pollIntervalMs?: number;
    signal?: AbortSignal;
    getUrl?: () => string;
  },
): Promise<{ ok: boolean; aborted?: boolean; error?: string }> {
  const getUrl = options?.getUrl ?? (() => doc.location?.href ?? "");
  const timeoutMs = options?.timeoutMs ?? 600_000;
  const pollIntervalMs = options?.pollIntervalMs ?? 400;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: { ok: boolean; aborted?: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      clearInterval(pollId);
      clearTimeout(timeoutId);
      observer?.disconnect();
      options?.signal?.removeEventListener("abort", onAbort);
      resolve(res);
    };

    const onAbort = () => finish({ ok: false, aborted: true, error: "已取消等待手动发送。" });
    if (options?.signal?.aborted) {
      onAbort();
      return;
    }
    options?.signal?.addEventListener("abort", onAbort, { once: true });

    const check = () => {
      if (settled) return;
      if (hasSubmissionEvidence(doc, baseline, getUrl)) {
        finish({ ok: true });
      }
    };

    const observer =
      typeof MutationObserver !== "undefined" ? new MutationObserver(() => check()) : null;
    if (observer && doc.body) {
      observer.observe(doc.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["disabled", "aria-disabled", "aria-label", "id"],
      });
    }

    const pollId = setInterval(check, pollIntervalMs);
    const timeoutId = setTimeout(
      () => finish({ ok: false, error: "等待手动发送超时。" }),
      timeoutMs,
    );

    check();
  });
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

export function formatFlowMusicSessionTitle(
  episodeTitle?: string | null,
  styleShortName?: string | null,
): string {
  const ep = (episodeTitle ?? "").replace(/\s+/g, " ").trim();
  const style = (styleShortName ?? "").replace(/\s+/g, " ").trim();
  const combined = ep && style ? `${ep} · ${style}` : ep || style;
  return combined.slice(0, 80).trim();
}

export function readFlowMusicSessionTitle(doc: Document): string {
  const btn = findFlowMusicSessionMenuButton<HTMLElement>(doc);
  if (!btn) return "";
  const aria = (btn.getAttribute("aria-label") ?? "").trim();
  if (aria && /\s+options$/i.test(aria)) {
    return aria.replace(/\s+options$/i, "").trim();
  }
  const text = (btn.textContent ?? "").replace(/\s+/g, " ").trim();
  return text.replace(/^Producer\s*·\s*/i, "").trim();
}

function writeNativeInputValue(doc: Document, input: HTMLInputElement, text: string): void {
  const prevValue = input.value;
  const viewProto = doc.defaultView?.HTMLInputElement?.prototype;
  const nativeSetter =
    (viewProto && Object.getOwnPropertyDescriptor(viewProto, "value")?.set) ||
    (typeof HTMLInputElement !== "undefined" &&
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set);
  if (nativeSetter) {
    nativeSetter.call(input, text);
  } else {
    input.value = text;
  }

  const tracker = (
    input as HTMLInputElement & { _valueTracker?: { setValue?: (v: string) => void } }
  )._valueTracker;
  if (tracker && typeof tracker.setValue === "function") {
    tracker.setValue(prevValue === text ? "" : prevValue);
  }
}

function triggerRadixMenuOpen(doc: Document, trigger: HTMLElement): void {
  const view = doc.defaultView;
  const PointerCtor = view?.PointerEvent ?? globalThis.PointerEvent;
  const MouseCtor = view?.MouseEvent ?? globalThis.MouseEvent;
  trigger.focus();
  try {
    if (typeof PointerCtor === "function") {
      trigger.dispatchEvent(
        new PointerCtor("pointerdown", {
          bubbles: true,
          cancelable: true,
          composed: true,
          button: 0,
          buttons: 1,
          pointerType: "mouse",
        }),
      );
    }
    if (typeof MouseCtor === "function") {
      trigger.dispatchEvent(
        new MouseCtor("mousedown", {
          bubbles: true,
          cancelable: true,
          composed: true,
          button: 0,
          buttons: 1,
        }),
      );
    }
    if (typeof PointerCtor === "function") {
      trigger.dispatchEvent(
        new PointerCtor("pointerup", {
          bubbles: true,
          cancelable: true,
          composed: true,
          button: 0,
          pointerType: "mouse",
        }),
      );
    }
    if (typeof MouseCtor === "function") {
      trigger.dispatchEvent(
        new MouseCtor("mouseup", {
          bubbles: true,
          cancelable: true,
          composed: true,
          button: 0,
        }),
      );
    }
  } catch {
    // Ignore in minimal DOMs
  }
  trigger.click();
}

function findRenameMenuItem(doc: Document): HTMLElement | null {
  const menus = Array.from(doc.querySelectorAll<HTMLElement>("[role='menu']"));
  for (const menu of menus) {
    const items = Array.from(menu.querySelectorAll<HTMLElement>("[role='menuitem'], button"));
    for (const item of items) {
      const txt = (item.textContent ?? "").trim().toLowerCase();
      if (txt === "rename" || txt === "重命名" || txt.startsWith("rename")) {
        return item;
      }
    }
  }
  return null;
}

function findRenameDialogElements(doc: Document): {
  dialog: HTMLElement;
  input: HTMLInputElement;
  saveBtn: HTMLButtonElement | null;
  cancelBtn: HTMLButtonElement | null;
} | null {
  const dialogs = Array.from(doc.querySelectorAll<HTMLElement>("[role='dialog'], [role='alertdialog']"));
  for (const dialog of dialogs) {
    const input =
      dialog.querySelector<HTMLInputElement>("input[aria-label='Chat name']") ??
      dialog.querySelector<HTMLInputElement>("input[aria-label*='name' i]") ??
      dialog.querySelector<HTMLInputElement>("input:not([type='hidden'])");
    if (!input) continue;

    const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>("button"));
    const saveBtn =
      dialog.querySelector<HTMLButtonElement>("button[type='submit']") ??
      buttons.find((b) => /^(?:save|保存|confirm|确定)$/i.test((b.textContent ?? "").trim())) ??
      null;
    const cancelBtn =
      buttons.find((b) => /^(?:cancel|取消)$/i.test((b.textContent ?? "").trim())) ??
      null;

    return { dialog, input, saveBtn, cancelBtn };
  }
  return null;
}

function dismissLingeringRenameUi(doc: Document): void {
  try {
    const dialogState = findRenameDialogElements(doc);
    if (dialogState?.cancelBtn) {
      dialogState.cancelBtn.click();
    }
    const KeyEventCtor = doc.defaultView?.KeyboardEvent ?? KeyboardEvent;
    const target =
      doc.querySelector<HTMLElement>("[role='dialog'], [role='menu']") ?? doc.body;
    target?.dispatchEvent(
      new KeyEventCtor("keydown", {
        key: "Escape",
        code: "Escape",
        keyCode: 27,
        bubbles: true,
        cancelable: true,
      }),
    );
  } catch {
    // Ignore cleanup errors
  }
}

export interface RenameSessionResult {
  ok: boolean;
  skipped?: boolean;
  title?: string;
  error?: string;
}

/**
 * Best-effort auto-rename of the current Flow Music side chat via the header Radix menu:
 * Header identity button -> [role="menu"] "Rename" -> [role="dialog"] input[aria-label="Chat name"] -> Save.
 */
export async function renameFlowMusicSession(
  doc: Document,
  targetTitle: string,
  options?: { timeoutMs?: number; pollIntervalMs?: number; signal?: AbortSignal },
): Promise<RenameSessionResult> {
  const cleanTitle = targetTitle.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!cleanTitle) {
    return { ok: false, error: "目标对话名称为空。" };
  }

  const trigger = findFlowMusicSessionMenuButton<HTMLElement>(doc);
  if (!trigger) {
    return { ok: false, error: "未找到顶部对话菜单按钮。" };
  }

  const currentTitle = readFlowMusicSessionTitle(doc);
  if (currentTitle && currentTitle === cleanTitle) {
    return { ok: true, skipped: true, title: cleanTitle };
  }

  const timeoutMs = options?.timeoutMs ?? 5_000;
  const pollIntervalMs = options?.pollIntervalMs ?? 80;
  const deadline = Date.now() + timeoutMs;

  try {
    // 1. Open Radix dropdown menu
    triggerRadixMenuOpen(doc, trigger);
    let renameItem = findRenameMenuItem(doc);
    let triedKeyboardOpen = false;
    while (!renameItem && Date.now() < deadline) {
      if (!(await sleepAbortable(pollIntervalMs, options?.signal))) {
        dismissLingeringRenameUi(doc);
        return { ok: false, error: "已取消重命名。" };
      }
      renameItem = findRenameMenuItem(doc);
      if (!renameItem && !triedKeyboardOpen && Date.now() + timeoutMs - deadline >= 400) {
        triedKeyboardOpen = true;
        trigger.focus();
        const KeyEventCtor = doc.defaultView?.KeyboardEvent ?? KeyboardEvent;
        trigger.dispatchEvent(
          new KeyEventCtor("keydown", {
            key: "Enter",
            code: "Enter",
            keyCode: 13,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
    }

    if (!renameItem) {
      dismissLingeringRenameUi(doc);
      return { ok: false, error: "未检测到 Rename 菜单项。" };
    }

    // 2. Click "Rename" menuitem to open the dialog
    triggerFullButtonClick(doc, renameItem);
    let dialogUi = findRenameDialogElements(doc);
    while (!dialogUi && Date.now() < deadline) {
      if (!(await sleepAbortable(pollIntervalMs, options?.signal))) {
        dismissLingeringRenameUi(doc);
        return { ok: false, error: "已取消重命名。" };
      }
      dialogUi = findRenameDialogElements(doc);
    }

    if (!dialogUi) {
      dismissLingeringRenameUi(doc);
      return { ok: false, error: "未检测到重命名弹窗。" };
    }

    // 3. Fill input[aria-label="Chat name"] (Isolated-World React tracker safe)
    const { input, saveBtn } = dialogUi;
    const EventCtor = doc.defaultView?.Event ?? Event;
    input.focus();
    writeNativeInputValue(doc, input, "");
    dispatchInputEvent(doc, input, "", "deleteContentBackward");
    writeNativeInputValue(doc, input, cleanTitle);
    dispatchInputEvent(doc, input, cleanTitle, "insertText");
    input.dispatchEvent(new EventCtor("change", { bubbles: true, composed: true }));

    // Let React commit the updated value before clicking Save
    if (!(await sleepAbortable(Math.min(120, pollIntervalMs * 2), options?.signal))) {
      dismissLingeringRenameUi(doc);
      return { ok: false, error: "已取消重命名。" };
    }

    // 4. Submit via Save button (or Enter fallback)
    const latestDialogUi = findRenameDialogElements(doc);
    const activeSaveBtn = latestDialogUi?.saveBtn ?? saveBtn;
    if (activeSaveBtn && !activeSaveBtn.disabled) {
      triggerFullButtonClick(doc, activeSaveBtn);
    } else {
      dispatchEnterSequence(doc, input);
    }

    // 5. Wait for dialog to close (or header title to update) so save request completes before autoClose
    while (Date.now() < deadline) {
      const stillOpen = Boolean(findRenameDialogElements(doc));
      const updatedTitle = readFlowMusicSessionTitle(doc);
      if (!stillOpen || updatedTitle === cleanTitle) {
        return { ok: true, title: cleanTitle };
      }
      if (!(await sleepAbortable(pollIntervalMs, options?.signal))) {
        dismissLingeringRenameUi(doc);
        return { ok: false, error: "已取消重命名。" };
      }
    }

    dismissLingeringRenameUi(doc);
    return { ok: false, error: "保存重命名弹窗超时。" };
  } catch (err) {
    dismissLingeringRenameUi(doc);
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Fallback resolver used ONLY when direct https://media.flowmusic.app/clips/<clipId>.m4a
 * fails to fetch. Mutes the global <audio>, clicks Play on the specific song card,
 * observes the loaded clip src, pauses immediately, and restores mute state.
 */
export async function resolveSongCardSrcViaMutedPlay(
  doc: Document,
  clipId: string,
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<string | null> {
  const card = doc.getElementById(`song-${clipId}`);
  if (!card) return null;
  const playBtn = card.querySelector<HTMLElement>(
    "button[aria-label^='Play ' i], [role='button'][aria-label^='Play ' i]",
  );
  if (!playBtn) return null;

  const globalAudio = doc.querySelector<HTMLAudioElement>("audio");
  const prevMuted = globalAudio?.muted ?? false;
  const prevSrc = globalAudio?.currentSrc || globalAudio?.getAttribute("src") || "";

  const perf =
    typeof performance !== "undefined" && typeof performance.getEntriesByType === "function"
      ? performance
      : null;
  const prevResourceCount = perf ? perf.getEntriesByType("resource").length : 0;

  try {
    if (globalAudio) {
      globalAudio.muted = true;
    }
    playBtn.click();

    const deadline = Date.now() + (options?.timeoutMs ?? 4_000);
    while (Date.now() <= deadline) {
      const ok = await sleepAbortable(150, options?.signal);
      if (!ok) return null;

      const audioNow = doc.querySelector<HTMLAudioElement>("audio");
      if (audioNow) {
        audioNow.muted = true;
        const curSrc = audioNow.currentSrc || audioNow.getAttribute("src") || "";
        if (curSrc && (curSrc.includes(clipId) || (curSrc !== prevSrc && FLOW_MEDIA_HOST_RE.test(curSrc)))) {
          try {
            audioNow.pause();
          } catch {
            // Ignore pause error
          }
          return curSrc;
        }
      }

      if (perf) {
        const entries = perf.getEntriesByType("resource").slice(prevResourceCount);
        for (const entry of entries) {
          const name = entry.name || "";
          if (
            FLOW_MEDIA_HOST_RE.test(name) &&
            (name.includes(clipId) || AUDIO_EXT_RE.test(name))
          ) {
            return name;
          }
        }
      }
    }
  } finally {
    const audioAfter = doc.querySelector<HTMLAudioElement>("audio");
    if (audioAfter) {
      try {
        audioAfter.pause();
      } catch {
        // Ignore
      }
      audioAfter.muted = prevMuted;
    }
  }
  return null;
}

export interface WaitForAudioOptions {
  baselineKeys: string[];
  baselineTurn: ResponseTurnSnapshot;
  baselineSongIds?: string[];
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
  const settleMs = options.settleMs ?? 5_000;
  const baselineSet = new Set(options.baselineKeys);
  const baselineSongSet = new Set([
    ...(options.baselineSongIds ?? []),
    ...(options.baselineTurn?.songIds ?? []),
  ]);
  const startedAt = Date.now();
  const chatUrl = () => options.getChatUrl?.() ?? doc.location?.href ?? "";

  const inspectNewTracks = (): { readyTracks: DetectedAudioTrack[]; unreadySongCount: number } => {
    const parsedCards = scanParsedSongCards(doc);
    if (parsedCards.length > 0) {
      const readyTracks: DetectedAudioTrack[] = [];
      let unreadySongCount = 0;
      const seen = new Set<string>();
      for (const item of parsedCards) {
        if (baselineSongSet.has(item.clipId) || baselineSet.has(item.track.key)) continue;
        if (!item.ready) {
          unreadySongCount += 1;
          continue;
        }
        if (seen.has(item.track.key)) continue;
        seen.add(item.track.key);
        readyTracks.push(item.track);
      }
      return { readyTracks, unreadySongCount };
    }

    const readyTracks: DetectedAudioTrack[] = [];
    const seen = new Set<string>();
    for (const track of scanFlowMusicAudioTracks(doc, { includeOnlyReadySongCards: true })) {
      if (baselineSet.has(track.key)) continue;
      if (track.clipId && baselineSongSet.has(track.clipId)) continue;
      if (seen.has(track.key)) continue;
      seen.add(track.key);
      readyTracks.push(track);
    }
    return { readyTracks, unreadySongCount: 0 };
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
      const { readyTracks, unreadySongCount } = inspectNewTracks();

      if (readyTracks.length > 0 && !generating && unreadySongCount === 0) {
        if (!settleTimer) {
          settleTimer = setTimeout(() => {
            const finalState = inspectNewTracks();
            if (hasVisibleStopButton(doc) || finalState.unreadySongCount > 0) {
              settleTimer = null;
              return;
            }
            finish({
              ok: finalState.readyTracks.length > 0,
              tracks: finalState.readyTracks,
              chatUrl: chatUrl(),
              error: finalState.readyTracks.length > 0 ? undefined : "音频元素在稳定期内消失。",
            });
          }, settleMs);
        }
      } else if (settleTimer && (generating || unreadySongCount > 0)) {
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
        attributeFilter: ["id", "src", "href", "disabled", "aria-disabled", "aria-label", "aria-busy"],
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
