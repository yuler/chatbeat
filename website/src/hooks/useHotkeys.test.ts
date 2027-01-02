import { describe, expect, it } from "bun:test";
import {
  hasOpenBusinessModalDialog,
  isEditableTarget,
  type KeyboardEventLike,
  matchesHotkey,
} from "./useHotkeys";
import {
  getCommandPaletteOpen,
  openCommandPalette,
  resetShortcutStore,
  setCommandPaletteOpen,
  toggleCommandPaletteOpen,
} from "./useShortcutStore";

function makeEvent(partial: Partial<KeyboardEventLike>): KeyboardEventLike {
  return {
    key: "",
    code: "",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...partial,
  };
}

describe("isEditableTarget", () => {
  it("treats text inputs, textareas, selects, and contentEditable as editable", () => {
    expect(isEditableTarget({ tagName: "INPUT", type: "text" })).toBe(true);
    expect(isEditableTarget({ tagName: "INPUT", type: "search" })).toBe(true);
    expect(isEditableTarget({ tagName: "INPUT" })).toBe(true);
    expect(isEditableTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isEditableTarget({ tagName: "SELECT" })).toBe(true);
    expect(
      isEditableTarget({ tagName: "DIV", isContentEditable: true }),
    ).toBe(true);
    expect(
      isEditableTarget({
        tagName: "SPAN",
        closest: (selector: string) =>
          selector === "[contenteditable='true']" ? ({} as Element) : null,
      }),
    ).toBe(true);
  });

  it("does not treat range sliders, checkboxes, radios, or buttons as editable", () => {
    expect(isEditableTarget({ tagName: "INPUT", type: "range" })).toBe(false);
    expect(isEditableTarget({ tagName: "INPUT", type: "checkbox" })).toBe(
      false,
    );
    expect(isEditableTarget({ tagName: "INPUT", type: "radio" })).toBe(false);
    expect(isEditableTarget({ tagName: "INPUT", type: "button" })).toBe(false);
    expect(isEditableTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});

describe("matchesHotkey", () => {
  it("matches single keys case-insensitively and respects shift/noModifiers", () => {
    expect(
      matchesHotkey(
        { key: "n", noModifiers: true, shift: false },
        makeEvent({ key: "n" }),
      ),
    ).toBe(true);
    expect(
      matchesHotkey(
        { key: "n", noModifiers: true, shift: false },
        makeEvent({ key: "N", shiftKey: true }),
      ),
    ).toBe(false);
    expect(
      matchesHotkey(
        { key: "n", noModifiers: true, shift: true },
        makeEvent({ key: "N", shiftKey: true }),
      ),
    ).toBe(true);
    expect(
      matchesHotkey(
        { key: "n", noModifiers: true, shift: false },
        makeEvent({ key: "n", metaKey: true }),
      ),
    ).toBe(false);
  });

  it("matches physical codes for macOS Alt/Shift combos and rejects accidental Cmd/Ctrl", () => {
    // Option+Shift+T on macOS emits a dead/special event.key, so code must match.
    expect(
      matchesHotkey(
        { code: "KeyT", alt: true, shift: true, ctrl: false, meta: false },
        makeEvent({ key: "ˇ", code: "KeyT", altKey: true, shiftKey: true }),
      ),
    ).toBe(true);

    // Digit1 without modifiers must not match Cmd+1 or Ctrl+1.
    expect(
      matchesHotkey(
        { code: "Digit1", noModifiers: true, shift: false },
        makeEvent({ key: "1", code: "Digit1" }),
      ),
    ).toBe(true);
    expect(
      matchesHotkey(
        { code: "Digit1", noModifiers: true, shift: false },
        makeEvent({ key: "1", code: "Digit1", metaKey: true }),
      ),
    ).toBe(false);

    // Ctrl+Shift+1 must reject Meta+Ctrl+Shift+1.
    expect(
      matchesHotkey(
        { code: "Digit1", ctrl: true, shift: true, alt: false, meta: false },
        makeEvent({
          key: "!",
          code: "Digit1",
          ctrlKey: true,
          shiftKey: true,
        }),
      ),
    ).toBe(true);
    expect(
      matchesHotkey(
        { code: "Digit1", ctrl: true, shift: true, alt: false, meta: false },
        makeEvent({
          key: "!",
          code: "Digit1",
          ctrlKey: true,
          shiftKey: true,
          metaKey: true,
        }),
      ),
    ).toBe(false);
  });

  it("matches mod combos on both macOS (Meta) and Windows/Linux (Ctrl)", () => {
    expect(
      matchesHotkey(
        { key: "Enter", mod: true },
        makeEvent({ key: "Enter", metaKey: true }),
      ),
    ).toBe(true);
    expect(
      matchesHotkey(
        { key: "Enter", mod: true },
        makeEvent({ key: "Enter", ctrlKey: true }),
      ),
    ).toBe(true);
    expect(
      matchesHotkey({ key: "Enter", mod: true }, makeEvent({ key: "Enter" })),
    ).toBe(false);
  });
});

describe("hasOpenBusinessModalDialog", () => {
  const makeFakeEl = (attrs: Record<string, string>) => ({
    hasAttribute: (name: string) => Object.prototype.hasOwnProperty.call(attrs, name),
    closest: (selector: string) => {
      if (
        selector.includes("data-command-palette") &&
        Object.prototype.hasOwnProperty.call(attrs, "data-command-palette")
      ) {
        return {};
      }
      if (
        selector.includes("data-shortcut-help") &&
        Object.prototype.hasOwnProperty.call(attrs, "data-shortcut-help")
      ) {
        return {};
      }
      return null;
    },
  });

  const withFakeDialogs = (
    dialogs: Array<ReturnType<typeof makeFakeEl>>,
    fn: () => void,
  ) => {
    const prev = globalThis.document;
    (globalThis as unknown as { document: unknown }).document = {
      querySelectorAll: () => dialogs,
    };
    try {
      fn();
    } finally {
      (globalThis as unknown as { document: unknown }).document = prev;
    }
  };

  it("ignores command palette and shortcut help dialogs", () => {
    withFakeDialogs(
      [
        makeFakeEl({ "data-command-palette": "true" }),
        makeFakeEl({ "data-shortcut-help": "true" }),
      ],
      () => {
        expect(hasOpenBusinessModalDialog()).toBe(false);
      },
    );
  });

  it("detects business modal dialogs even alongside command/help dialogs", () => {
    withFakeDialogs(
      [
        makeFakeEl({ "data-shortcut-help": "true" }),
        makeFakeEl({ "data-slot": "dialog-content" }),
      ],
      () => {
        expect(hasOpenBusinessModalDialog()).toBe(true);
      },
    );
  });
});

describe("commandPalette store", () => {
  it("opens, toggles, closes, and resets cleanly", () => {
    resetShortcutStore();
    expect(getCommandPaletteOpen()).toBe(false);
    openCommandPalette();
    expect(getCommandPaletteOpen()).toBe(true);
    toggleCommandPaletteOpen();
    expect(getCommandPaletteOpen()).toBe(false);
    setCommandPaletteOpen(true);
    expect(getCommandPaletteOpen()).toBe(true);
    resetShortcutStore();
    expect(getCommandPaletteOpen()).toBe(false);
  });
});
