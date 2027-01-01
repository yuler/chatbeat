import { describe, expect, test } from "bun:test";
import {
  buildSidePanelPath,
  buildSidePanelPortName,
  createTabSidePanelController,
  parseBoundTabIdFromSearch,
  parseSidePanelPortTabId,
} from "../src/lib/sidePanelState.ts";

describe("sidePanelState", () => {
  test("parses port name and search tabId", () => {
    expect(buildSidePanelPath(42)).toBe("popup.html?tabId=42");
    expect(parseSidePanelPortTabId(buildSidePanelPortName(42))).toBe(42);
    expect(parseSidePanelPortTabId("other:42")).toBeNull();
    expect(parseBoundTabIdFromSearch("?tabId=15")).toBe(15);
    expect(parseBoundTabIdFromSearch("?tabId=abc")).toBeNull();
  });

  test("toggles per-tab side panel open/close and persists open tabs", async () => {
    const store: Record<string, unknown> = {};
    const calls: string[] = [];

    const controller = createTabSidePanelController({
      sidePanel: {
        setPanelBehavior: async () => {
          calls.push("setPanelBehavior");
        },
        setOptions: async (opts) => {
          calls.push(`setOptions:${opts.tabId ?? "global"}:${opts.enabled}`);
        },
        open: async (opts) => {
          calls.push(`open:${opts.tabId}`);
        },
      },
      storageSession: {
        get: async () => store,
        set: async (items) => {
          Object.assign(store, items);
        },
      },
    });

    await controller.init();
    expect(controller.isOpen(7)).toBe(false);
    expect(controller.toggleForTab(7)).toBe("opened");
    expect(controller.isOpen(7)).toBe(true);
    expect(calls).toContain("open:7");

    expect(controller.toggleForTab(7)).toBe("closed");
    expect(controller.isOpen(7)).toBe(false);

    controller.handlePortConnect(9);
    expect(controller.isOpen(9)).toBe(true);
    controller.handleTabRemoved(9);
    expect(controller.isOpen(9)).toBe(false);
  });
});
