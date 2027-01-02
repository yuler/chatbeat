import { describe, expect, test } from "bun:test";
import {
  buildFlowMusicHandoffUrl,
  buildStudioEpisodeMusicUrl,
  FLOW_MUSIC_NEW_SESSION_URL,
  parseFlowMusicHandoffHash,
} from "@chatbeat/shared";
import { Window } from "happy-dom";
import { waitForFlowMusicEditor } from "../src/lib/flowMusicHandoffRunner.ts";

describe("flowMusicHandoff URL & hash parser", () => {
  test("builds Flow Music new session URL with hash payload and parses it back", () => {
    const url = buildFlowMusicHandoffUrl({
      projectSlug: "demo",
      episodeSlug: "christmas-return",
      webUrl: "http://localhost:5173/projects/demo/episodes/christmas-return",
    });

    expect(url.startsWith(`${FLOW_MUSIC_NEW_SESSION_URL}#`)).toBe(true);
    const parsedUrl = new URL(url);
    expect(parsedUrl.origin).toBe("https://www.flowmusic.app");
    expect(parsedUrl.pathname).toBe("/session");
    expect(parsedUrl.searchParams.get("side")).toBe("1");

    const payload = parseFlowMusicHandoffHash(parsedUrl.hash);
    expect(payload).toEqual({
      projectSlug: "demo",
      episodeSlug: "christmas-return",
      jobId: undefined,
      webUrl: "http://localhost:5173",
      apiUrl: undefined,
      autoRun: true,
      autoClose: false,
    });
  });

  test("preserves jobId and autoClose flags in handoff hash", () => {
    const url = buildFlowMusicHandoffUrl({
      projectSlug: "demo",
      episodeSlug: "ep-1",
      jobId: "job-abc-123",
      autoClose: true,
    });
    const payload = parseFlowMusicHandoffHash(new URL(url).hash);
    expect(payload).toEqual({
      projectSlug: "demo",
      episodeSlug: "ep-1",
      jobId: "job-abc-123",
      webUrl: undefined,
      apiUrl: undefined,
      autoRun: true,
      autoClose: true,
    });
  });

  test("respects autorun=0 and rejects missing or non-chatbeat hashes", () => {
    const url = buildFlowMusicHandoffUrl({
      projectSlug: "demo",
      episodeSlug: "ep-1",
      autoRun: false,
    });
    const payload = parseFlowMusicHandoffHash(new URL(url).hash);
    expect(payload?.autoRun).toBe(false);

    expect(parseFlowMusicHandoffHash("")).toBeNull();
    expect(parseFlowMusicHandoffHash("#foo=bar")).toBeNull();
    expect(parseFlowMusicHandoffHash("#cb=1&project=demo")).toBeNull();
  });

  test("sanitizes non-http(s) web/api URLs to prevent javascript: injection", () => {
    const payload = parseFlowMusicHandoffHash(
      "#cb=1&project=demo&episode=ep-1&web=javascript:alert(1)&api=data:text/html,x",
    );
    expect(payload).toEqual({
      projectSlug: "demo",
      episodeSlug: "ep-1",
      jobId: undefined,
      webUrl: undefined,
      apiUrl: undefined,
      autoRun: true,
      autoClose: false,
    });

    expect(buildStudioEpisodeMusicUrl("javascript:alert(1)", "demo", "ep-1")).toBe(
      "http://localhost:5173/projects/demo/episodes/ep-1?tab=music-prompt",
    );
  });

  test("waitForFlowMusicEditor resolves when textarea mounts asynchronously", async () => {
    const win = new Window({ url: FLOW_MUSIC_NEW_SESSION_URL });
    const doc = win.document as unknown as Document;

    // Make happy-dom global window timers available for waitForFlowMusicEditor
    const prevWin = globalThis.window;
    (globalThis as unknown as { window: typeof win }).window = win;
    try {
      setTimeout(() => {
        win.document.body.innerHTML = `<form><textarea placeholder="Describe your song..."></textarea></form>`;
      }, 60);

      const res = await waitForFlowMusicEditor(doc, 1000);
      expect(res.found).toBe(true);
    } finally {
      (globalThis as unknown as { window: typeof prevWin }).window = prevWin;
    }
  });

  test("waitForFlowMusicEditor flags login page when editor never appears", async () => {
    const win = new Window({ url: FLOW_MUSIC_NEW_SESSION_URL });
    win.document.body.innerHTML = `<main><button>Sign in with Google</button></main>`;
    const doc = win.document as unknown as Document;

    const prevWin = globalThis.window;
    (globalThis as unknown as { window: typeof win }).window = win;
    try {
      const res = await waitForFlowMusicEditor(doc, 80);
      expect(res.found).toBe(false);
      if (!res.found) {
        expect(res.looksLoggedOut).toBe(true);
      }
    } finally {
      (globalThis as unknown as { window: typeof prevWin }).window = prevWin;
    }
  });
});
