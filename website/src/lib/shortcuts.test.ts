import { describe, expect, it } from "bun:test";
import {
  detectShortcutPlatform,
  formatShortcutToken,
  G_CHORD_ITEMS,
  parseShortcutToken,
  SHORTCUT_GROUPS,
  withShortcutTitle,
} from "./shortcuts";

describe("shortcuts formatting & registry", () => {
  it("detects macOS, Windows, and Linux platforms", () => {
    expect(detectShortcutPlatform("MacIntel")).toBe("mac");
    expect(detectShortcutPlatform("Win32")).toBe("windows");
    expect(detectShortcutPlatform("Linux x86_64")).toBe("linux");
  });

  it("formats canonical combos for macOS, Windows, and Linux", () => {
    expect(formatShortcutToken("mod+K", true)).toBe("⌘K");
    expect(formatShortcutToken("mod+K", false)).toBe("Ctrl+K");
    expect(formatShortcutToken("mod+B", true)).toBe("⌘B");
    expect(formatShortcutToken("mod+B", false)).toBe("Ctrl+B");
    expect(formatShortcutToken("mod+B", "linux")).toBe("Ctrl+B");

    expect(formatShortcutToken("alt+shift+T", true)).toBe("⌥⇧T");
    expect(formatShortcutToken("alt+shift+T", false)).toBe("Alt+Shift+T");
    expect(formatShortcutToken("alt+shift+T", "linux")).toBe("Alt+Shift+T");

    expect(formatShortcutToken("ctrl+shift+1~9", true)).toBe("⌃⇧1~9");
    expect(formatShortcutToken("ctrl+shift+1~9", false)).toBe(
      "Ctrl+Shift+1~9",
    );

    expect(formatShortcutToken("alt+1", true)).toBe("⌥1");
    expect(formatShortcutToken("alt+1", false)).toBe("Alt+1");

    expect(formatShortcutToken("mod+enter", "mac")).toBe("⌘⏎");
    expect(formatShortcutToken("mod+enter", "windows")).toBe("Ctrl+Enter");

    expect(withShortcutTitle("复位字幕", "shift+R", true)).toBe(
      "复位字幕 (⇧R)",
    );
    expect(withShortcutTitle("复位字幕", "shift+R", false)).toBe(
      "复位字幕 (Shift+R)",
    );
  });

  it("parses shortcut tokens into platform-aware icon/text parts", () => {
    expect(parseShortcutToken("shift+R", "mac")).toEqual([
      { icon: "shift", label: "⇧" },
      { label: "R" },
    ]);
    expect(parseShortcutToken("shift+R", "windows")).toEqual([
      { icon: "shift", label: "Shift" },
      { label: "R" },
    ]);
    expect(parseShortcutToken("mod+enter", "mac")).toEqual([
      { icon: "command", label: "⌘" },
      { icon: "enter", label: "⏎" },
    ]);
    expect(parseShortcutToken("Space", "mac")).toEqual([
      { icon: "space", label: "Space", showLabelWithIcon: true },
    ]);
    expect(parseShortcutToken("←", "linux")).toEqual([
      { icon: "arrow-left", label: "←" },
    ]);
  });

  it("registers all 5 groups with unique entry ids and complete G-chord items", () => {
    expect(SHORTCUT_GROUPS.map((g) => g.id)).toEqual([
      "global",
      "navigation",
      "episode-player",
      "episode-tabs",
      "pages",
    ]);

    const ids = SHORTCUT_GROUPS.flatMap((g) => g.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("command-palette");

    expect(G_CHORD_ITEMS.map((i) => i.key)).toEqual(["P", "H", "C", "M", "R", "E"]);
  });
});
