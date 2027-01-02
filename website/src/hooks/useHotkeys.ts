import { useEffect, useRef } from "react";

export type HotkeyScope = "global" | "page" | "dialog";

export interface HotkeyBinding {
  /** Key match (e.g. "Escape", "?", " ", "ArrowLeft") or predicate. */
  key?: string | ((event: KeyboardEvent) => boolean);
  /** Physical KeyboardEvent.code match (e.g. "Digit1", "BracketLeft", "KeyT") for reliable Alt/Shift combos on macOS. */
  code?: string;
  handler: (event: KeyboardEvent) => void;
  /** Default: true. Set false to temporarily disable this binding. */
  enabled?: boolean;
  /** Default: false. When false, ignores events originating inside text inputs/textarea/select/contentEditable. */
  allowInInput?: boolean;
  /** Default: false. When true, calls event.preventDefault() before handler. */
  preventDefault?: boolean;
  /** Require Cmd (Mac) / Ctrl (Win/Linux) modifier. */
  mod?: boolean;
  /** Require explicit Ctrl modifier (even on macOS, e.g. Ctrl+Shift+1~9). */
  ctrl?: boolean;
  /** Require explicit Meta modifier. Set false to forbid Meta. */
  meta?: boolean;
  /** Require Alt / Option modifier. Set false to forbid Alt. */
  alt?: boolean;
  /** Require Shift modifier. Set false to forbid Shift. */
  shift?: boolean;
  /** When true, requires no Cmd/Ctrl/Alt modifiers (Shift still allowed unless shift === false). */
  noModifiers?: boolean;
}

export interface UseHotkeysOptions {
  /**
   * Scope controls overlay suppression:
   * - "dialog": always active even when a modal dialog or menu is open.
   * - "global" | "page": automatically paused while any modal dialog or popup menu is open.
   */
  scope?: HotkeyScope;
  /** Default: true. Disable all bindings in this call. */
  enabled?: boolean;
}

const NON_TEXT_INPUT_TYPES = new Set([
  "range",
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "image",
  "file",
  "color",
]);

export interface EditableTargetLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => Element | null;
}

export function isEditableTarget(target: EventTarget | EditableTargetLike | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as EditableTargetLike;
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const inputType = typeof el.type === "string" ? el.type.toLowerCase() : "text";
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  if (el.isContentEditable) return true;
  if (typeof el.closest === "function") {
    return Boolean(el.closest("[contenteditable='true']"));
  }
  return false;
}

export function hasOpenModalDialog(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      "[role='dialog'], [role='alertdialog'], [data-slot='dialog-content'], [data-slot='alert-dialog-content']",
    ),
  );
}

/**
 * Returns true when a business modal dialog (create/edit/export/confirm/rename/etc.)
 * is open, ignoring the command palette itself and the shortcut help dialog.
 */
export function hasOpenBusinessModalDialog(): boolean {
  if (typeof document === "undefined") return false;
  const dialogs = document.querySelectorAll(
    "[role='dialog'], [role='alertdialog'], [data-slot='dialog-content'], [data-slot='alert-dialog-content']",
  );
  for (const el of dialogs) {
    if (
      el.hasAttribute("data-command-palette") ||
      el.hasAttribute("data-shortcut-help") ||
      el.closest("[data-command-palette], [data-shortcut-help]")
    ) {
      continue;
    }
    return true;
  }
  return false;
}

export function hasOpenFloatingMenu(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      "[data-slot='select-content'], [data-slot='dropdown-menu-content'], [data-slot='project-switcher-popover'], [role='menu'], [role='listbox']",
    ),
  );
}

export interface KeyboardEventLike {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export function matchesHotkey(
  binding: Omit<HotkeyBinding, "handler">,
  event: KeyboardEventLike,
): boolean {
  if (binding.mod && !(event.metaKey || event.ctrlKey)) return false;
  if (binding.ctrl !== undefined && event.ctrlKey !== binding.ctrl) {
    return false;
  }
  if (binding.meta !== undefined && event.metaKey !== binding.meta) {
    return false;
  }
  if (binding.alt !== undefined && event.altKey !== binding.alt) {
    return false;
  }
  if (binding.shift !== undefined && event.shiftKey !== binding.shift) {
    return false;
  }
  if (
    binding.noModifiers &&
    (event.metaKey || event.ctrlKey || event.altKey)
  ) {
    return false;
  }
  // If mod is not requested and no explicit ctrl/meta rule is used, avoid matching Cmd/Ctrl combos when matching by code.
  if (
    binding.code &&
    !binding.mod &&
    binding.ctrl === undefined &&
    binding.meta === undefined &&
    (event.metaKey || event.ctrlKey)
  ) {
    return false;
  }

  if (binding.code) {
    return event.code === binding.code;
  }
  if (typeof binding.key === "function") {
    return binding.key(event as KeyboardEvent);
  }
  if (typeof binding.key === "string") {
    if (binding.key.length === 1 && binding.key !== "?" && binding.key !== " ") {
      return event.key.toLowerCase() === binding.key.toLowerCase();
    }
    return event.key === binding.key;
  }
  return false;
}

/**
 * Unified keyboard shortcut listener with scope-aware modal, popup, IME, & input guards.
 */
export function useHotkeys(
  bindings: readonly HotkeyBinding[],
  options: UseHotkeysOptions = {},
): void {
  const { scope = "global", enabled = true } = options;
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (scope !== "dialog" && (hasOpenModalDialog() || hasOpenFloatingMenu())) {
        return;
      }

      const editable = isEditableTarget(event.target);
      for (const binding of bindingsRef.current) {
        if (binding.enabled === false) continue;
        if (editable && !binding.allowInInput) continue;
        if (!matchesHotkey(binding, event)) continue;
        if (binding.preventDefault) {
          event.preventDefault();
        }
        binding.handler(event);
        return;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [scope, enabled]);
}
