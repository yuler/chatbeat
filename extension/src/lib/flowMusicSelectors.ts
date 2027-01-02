import type { FlowMusicSelectorHealth } from "./types.ts";

export const FLOW_MUSIC_ORIGIN_RE = /^https:\/\/(?:www\.)?flowmusic\.app(?:\/|$)/i;

/**
 * Regions that NEVER contain newly generated session output:
 * - #player: global persistent bottom audio player (holds previously played song)
 * - [class*='sidepanel']: right-hand Library / Explore side panel
 * - nav / header / aside / footer / user turns
 */
export const FLOW_MUSIC_EXCLUDED_ANCESTOR_SELECTORS = [
  "#player",
  "[class*='sidepanel']",
  "nav",
  "header",
  "aside",
  "footer",
  "[role='navigation']",
  "[role='banner']",
  "[data-testid='user-message']",
  "[data-test-id='user-message']",
  "[data-message-role='user']",
  "[data-role='user']",
].join(", ");

export const FLOW_MUSIC_MAIN_ROOT_SELECTORS = [
  "main",
  "[role='main']",
] as const;

export const FLOW_MUSIC_MESSAGE_TURN_SELECTORS = [
  ".chat-history-part",
  ".render-group-clip",
  "button[aria-label='Copy message']",
  "[data-message-role='assistant']",
  "[data-role='assistant']",
  "[data-testid*='assistant']",
  "[data-test-id*='assistant']",
  "[data-testid*='message']",
  "[data-message-id]",
  "article",
].join(", ");

export const FLOW_MUSIC_SONG_CARD_SELECTOR = "[id^='song-']";

export const FLOW_MUSIC_EDITOR_SELECTORS = [
  "main textarea[aria-label='Chat message']:not([disabled])",
  "textarea[aria-label='Chat message']:not([disabled])",
  "main textarea[placeholder*='Message Producer' i]:not([disabled])",
  "textarea[placeholder*='Message Producer' i]:not([disabled])",
  "form textarea:not([disabled])",
  "textarea[placeholder*='song' i]:not([disabled])",
  "textarea[placeholder*='music' i]:not([disabled])",
  "textarea[placeholder*='prompt' i]:not([disabled])",
  "textarea[placeholder*='message' i]:not([disabled])",
  "textarea[placeholder*='ask' i]:not([disabled])",
  "textarea[placeholder*='describe' i]:not([disabled])",
  "main textarea:not([disabled])",
  "textarea:not([disabled])",
  "div[role='textbox'][contenteditable='true']",
  "[contenteditable='true'][data-placeholder]",
  "[contenteditable='true']",
] as const;

export const FLOW_MUSIC_COMPOSER_CONTAINER_SELECTORS = [
  "main:has(textarea[aria-label='Chat message'])",
  "form:has(textarea)",
  "form:has([contenteditable='true'])",
  "[data-testid*='composer']",
  "[data-test-id*='composer']",
  "[class*='composer']",
  "[class*='chat-input']",
  "[class*='prompt-input']",
  "[class*='rounded-prompt']",
] as const;

export const FLOW_MUSIC_SEND_BUTTON_SELECTORS = [
  "main button[aria-label='Send message']",
  "button[aria-label='Send message']",
  "form button[type='submit']",
  "button[data-testid*='send']",
  "button[data-test-id*='send']",
  "button[data-testid*='submit']",
  "button[aria-label*='Send' i]",
  "button[aria-label*='Submit' i]",
  "button[aria-label*='Generate' i]",
  "button[aria-label*='Create' i]",
  "button[aria-label*='发送']",
  "button[aria-label*='提交']",
  "button[type='submit']",
] as const;

export const FLOW_MUSIC_STOP_BUTTON_SELECTORS = [
  "button[data-testid*='stop']",
  "button[data-test-id*='stop']",
  "button[aria-label*='Stop' i]",
  "button[aria-label*='Cancel generation' i]",
  "button[aria-label*='Cancel' i]",
  "button[aria-label*='停止']",
] as const;

export const FLOW_MUSIC_NEW_CHAT_SELECTORS = [
  "button[aria-label='New side chat']",
  "button[aria-label*='New side chat' i]",
  "button[data-testid*='new-chat']",
  "a[data-testid*='new-chat']",
  "button[data-testid*='new-session']",
  "a[data-testid*='new-session']",
  "button[aria-label*='New chat' i]",
  "a[aria-label*='New chat' i]",
  "button[aria-label*='New session' i]",
  "a[aria-label*='New session' i]",
  "button[aria-label*='New song' i]",
  "a[aria-label*='New song' i]",
  "button[aria-label*='新对话']",
  "a[href='/create']",
  "a[href='/chat']",
  "a[href='/']",
] as const;

export const FLOW_MUSIC_AUDIO_DOWNLOAD_BUTTON_SELECTORS = [
  "a[download]",
  "button[aria-label*='Download' i]",
  "button[aria-label*='下载']",
  "button[title*='Download' i]",
  "a[href*='.mp3']",
  "a[href*='.m4a']",
  "a[href*='.wav']",
  "a[href*='media.flowmusic.app']",
] as const;

export const FLOW_MUSIC_SESSION_MENU_BUTTON_SELECTORS = [
  "main header button[aria-haspopup='menu']:has(svg[data-side-chat-chevron='true'])",
  "button[aria-haspopup='menu']:has(svg[data-side-chat-chevron='true'])",
  "main header button[aria-haspopup='menu'][aria-label$=' options']",
  "header button[aria-haspopup='menu'][aria-label$=' options']",
  "button[aria-haspopup='menu'][aria-label$=' options']",
] as const;

export interface ElementLike {
  disabled?: boolean;
  offsetParent?: unknown;
  tagName?: string;
  textContent?: string | null;
  value?: string;
  parentElement?: ElementLike | null;
  getAttribute?(name: string): string | null;
  matches?(selector: string): boolean;
  closest?(selector: string): unknown;
  click?(): void;
}

export interface QueryDocumentLike {
  querySelector(selector: string): unknown;
  querySelectorAll(selector: string): Iterable<ElementLike>;
}

const STOP_BUTTON_COMBINED_SELECTOR = FLOW_MUSIC_STOP_BUTTON_SELECTORS.join(", ");

export function isFlowMusicExcludedElement(el: ElementLike): boolean {
  try {
    return Boolean(el.closest?.(FLOW_MUSIC_EXCLUDED_ANCESTOR_SELECTORS));
  } catch {
    return false;
  }
}

/**
 * react-textarea-autosize mounts a hidden measurement <textarea> directly under <body>
 * (value="x", height=0, no placeholder/aria-label). Never treat it as the real composer.
 */
export function isHiddenAutosizeGhostTextarea(el: ElementLike): boolean {
  if (el.tagName?.toLowerCase() !== "textarea") return false;
  const hasLabel = Boolean(
    el.getAttribute?.("aria-label") || el.getAttribute?.("placeholder"),
  );
  if (hasLabel) return false;

  if (el.getAttribute?.("aria-hidden") === "true" || el.getAttribute?.("tabindex") === "-1") {
    return true;
  }

  const parentTag = el.parentElement?.tagName?.toLowerCase();
  if (parentTag === "body") {
    return true;
  }

  if (
    typeof globalThis.getComputedStyle === "function" &&
    typeof Element !== "undefined" &&
    el instanceof Element
  ) {
    const style = globalThis.getComputedStyle(el);
    if (
      style.visibility === "hidden" ||
      style.display === "none" ||
      style.height === "0px"
    ) {
      return true;
    }
  }

  return false;
}

export function isFlowMusicSendButtonDisabled(btn: ElementLike): boolean {
  if (btn.disabled) return true;
  if (btn.getAttribute?.("aria-disabled") === "true") return true;
  if (btn.matches?.(STOP_BUTTON_COMBINED_SELECTOR)) return true;
  const ariaLabel = (btn.getAttribute?.("aria-label") ?? "").toLowerCase();
  if (ariaLabel.includes("stop") || ariaLabel.includes("停止")) return true;
  return false;
}

export function isElementVisible(el: ElementLike): boolean {
  if (el.offsetParent === null) return false;
  if (el.disabled) return false;
  if (el.getAttribute?.("aria-disabled") === "true") return false;
  if (
    typeof globalThis.getComputedStyle === "function" &&
    typeof Element !== "undefined" &&
    el instanceof Element
  ) {
    const style = globalThis.getComputedStyle(el);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.opacity === "0"
    ) {
      return false;
    }
  }
  return true;
}

/** Visibility check that allows disabled buttons (for inspecting whether Send exists before enabling). */
export function isElementRendered(el: ElementLike): boolean {
  if (el.offsetParent === null) return false;
  if (
    typeof globalThis.getComputedStyle === "function" &&
    typeof Element !== "undefined" &&
    el instanceof Element
  ) {
    const style = globalThis.getComputedStyle(el);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.opacity === "0"
    ) {
      return false;
    }
  }
  return true;
}

export function hasVisibleStopButton(doc: QueryDocumentLike): boolean {
  for (const selector of FLOW_MUSIC_STOP_BUTTON_SELECTORS) {
    try {
      for (const btn of doc.querySelectorAll(selector)) {
        if (isFlowMusicExcludedElement(btn)) continue;
        if (isElementVisible(btn)) return true;
      }
    } catch {
      // Ignore selector errors
    }
  }
  return false;
}

export function findFlowMusicEditor<T extends ElementLike = HTMLElement>(
  doc: QueryDocumentLike,
): T | null {
  for (const selector of FLOW_MUSIC_EDITOR_SELECTORS) {
    try {
      const candidates = Array.from(doc.querySelectorAll(selector)) as T[];
      for (const el of candidates) {
        if (isHiddenAutosizeGhostTextarea(el)) continue;
        if (isFlowMusicExcludedElement(el)) continue;
        if (isElementRendered(el)) return el;
      }
    } catch {
      // Ignore unsupported selector syntax
    }
  }
  return null;
}

/**
 * Finds an enabled, clickable Send button (never returns disabled buttons or excluded-region buttons).
 */
export function findFlowMusicSendButton<T extends ElementLike = HTMLElement>(
  doc: QueryDocumentLike,
): T | null {
  let hiddenFallback: T | null = null;
  for (const selector of FLOW_MUSIC_SEND_BUTTON_SELECTORS) {
    try {
      const candidates = Array.from(doc.querySelectorAll(selector)) as T[];
      for (const btn of candidates) {
        if (isFlowMusicExcludedElement(btn)) continue;
        if (isFlowMusicSendButtonDisabled(btn)) continue;
        if (isElementRendered(btn)) return btn;
        if (!hiddenFallback) hiddenFallback = btn;
      }
    } catch {
      // Ignore unsupported selector syntax
    }
  }
  return hiddenFallback;
}

/**
 * Finds the Send button even if it is currently disabled (useful to wait for React state to enable it).
 */
export function findFlowMusicSendButtonAny<T extends ElementLike = HTMLElement>(
  doc: QueryDocumentLike,
): T | null {
  for (const selector of FLOW_MUSIC_SEND_BUTTON_SELECTORS) {
    try {
      const candidates = Array.from(doc.querySelectorAll(selector)) as T[];
      for (const btn of candidates) {
        if (isFlowMusicExcludedElement(btn)) continue;
        if (btn.matches?.(STOP_BUTTON_COMBINED_SELECTOR)) continue;
        if (isElementRendered(btn)) return btn;
      }
    } catch {
      // Ignore unsupported selector syntax
    }
  }
  return null;
}

export function findFlowMusicNewChatButton<T extends ElementLike = HTMLElement>(
  doc: QueryDocumentLike,
): T | null {
  for (const selector of FLOW_MUSIC_NEW_CHAT_SELECTORS) {
    try {
      const candidates = Array.from(doc.querySelectorAll(selector)) as T[];
      for (const btn of candidates) {
        if (!isElementVisible(btn)) continue;
        if (selector === "a[href='/']") {
          const text = `${btn.getAttribute?.("aria-label") ?? ""} ${btn.textContent ?? ""}`.toLowerCase();
          if (
            !text.includes("new") &&
            !text.includes("create") &&
            !text.includes("新")
          ) {
            continue;
          }
        }
        return btn;
      }
    } catch {
      // Ignore unsupported selector syntax
    }
  }

  // Text fallback for sidebar "New Chat" / "New Session" buttons
  try {
    const buttons = Array.from(doc.querySelectorAll("button, a")) as T[];
    for (const btn of buttons) {
      if (!isElementVisible(btn)) continue;
      const text = (btn.textContent ?? "").trim().toLowerCase();
      if (
        text === "new chat" ||
        text === "new session" ||
        text === "new side chat" ||
        text === "new song" ||
        text === "新对话"
      ) {
        return btn;
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

export function findFlowMusicSessionMenuButton<T extends ElementLike = HTMLElement>(
  doc: QueryDocumentLike,
): T | null {
  for (const selector of FLOW_MUSIC_SESSION_MENU_BUTTON_SELECTORS) {
    try {
      const candidates = Array.from(doc.querySelectorAll(selector)) as T[];
      for (const btn of candidates) {
        if (isElementRendered(btn)) return btn;
      }
    } catch {
      // Ignore unsupported :has() selector in older environments
    }
  }

  // Fallback without :has(): find svg[data-side-chat-chevron="true"] and climb to its button
  try {
    const chevrons = Array.from(doc.querySelectorAll("svg[data-side-chat-chevron='true']"));
    for (const svg of chevrons) {
      const btn = svg.closest?.("button[aria-haspopup='menu']") as T | null | undefined;
      if (btn && isElementRendered(btn)) return btn;
    }
  } catch {
    // Ignore
  }

  return null;
}

export function checkFlowMusicSelectorsHealth(
  doc: QueryDocumentLike,
  currentUrl: string,
): FlowMusicSelectorHealth {
  const isFlowMusicPage = FLOW_MUSIC_ORIGIN_RE.test(currentUrl);
  const editorFound = Boolean(findFlowMusicEditor(doc));
  const composerAreaFound =
    editorFound ||
    FLOW_MUSIC_COMPOSER_CONTAINER_SELECTORS.some((sel) => {
      try {
        return Boolean(doc.querySelector(sel));
      } catch {
        return false;
      }
    });

  const warnings: string[] = [];
  if (!isFlowMusicPage) {
    warnings.push("当前标签页不是 www.flowmusic.app，请打开 Google Flow Music 网页后使用。");
  } else if (!editorFound) {
    warnings.push("未检测到 Flow Music 输入框，请确认已登录并进入创作/对话页面。");
  }

  return {
    ok: warnings.length === 0,
    isFlowMusicPage,
    editorFound,
    composerAreaFound,
    chatUrl: currentUrl,
    warnings,
  };
}
