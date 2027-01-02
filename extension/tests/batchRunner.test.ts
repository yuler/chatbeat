import { describe, expect, test } from "bun:test";
import { formatAudioVersionNote, runMusicBatchLoop } from "../src/lib/batchRunner.ts";
import type { BatchPauseDecision, BatchStepProgress } from "../src/lib/types.ts";

describe("batchRunner", () => {
  test("formatAudioVersionNote includes style, timestamp, and chat URL", () => {
    const note = formatAudioVersionNote({
      styleName: "极简重拍 · 复合和声说唱",
      chatUrl: "https://www.flowmusic.app/chat/abc123",
      now: new Date(2027, 0, 1, 16, 30),
    });
    expect(note).toBe(
      "极简重拍 · 复合和声说唱 · 2027-01-01 16:30 · https://www.flowmusic.app/chat/abc123",
    );
  });

  test("runs 3 rounds sequentially and handles pause -> retry and pause -> skip", async () => {
    let attemptOnRound2 = 0;
    const progressLog: BatchStepProgress[] = [];
    const decisions: BatchPauseDecision[] = ["retry", "skip"];
    let decisionIdx = 0;

    const summary = await runMusicBatchLoop({
      totalRounds: 3,
      autoNewChat: true,
      styleName: "Pop-Rap",
      stepDelayMs: 0,
      startNewChat: async () => {},
      injectPrompt: async () => {},
      submitComposer: async () => ({
        baselineTurn: { turnCount: 0, lastTurnKey: "" },
        baselineKeys: [],
      }),
      waitForAudio: async () => {
        attemptOnRound2 += 1;
        if (attemptOnRound2 === 1) {
          return {
            ok: true,
            chatUrl: "https://www.flowmusic.app/chat/r1",
            tracks: [
              { key: "k1", src: "https://media.flowmusic.app/1.mp3", filename: "1.mp3", mimeType: "audio/mpeg" },
              { key: "k2", src: "https://media.flowmusic.app/2.mp3", filename: "2.mp3", mimeType: "audio/mpeg" },
            ],
          };
        }
        if (attemptOnRound2 === 2) {
          return { ok: false, chatUrl: "", tracks: [], error: "timeout" };
        }
        if (attemptOnRound2 === 3) {
          return {
            ok: true,
            chatUrl: "https://www.flowmusic.app/chat/r2",
            tracks: [{ key: "k3", src: "https://media.flowmusic.app/3.mp3", filename: "3.mp3", mimeType: "audio/mpeg" }],
          };
        }
        return { ok: false, chatUrl: "", tracks: [], error: "rate limited" };
      },
      uploadTracks: async (tracks) => tracks.length,
      onProgress: (p) => progressLog.push(p),
      onPauseForDecision: async () => decisions[decisionIdx++] ?? "abort",
    });

    expect(summary.aborted).toBe(false);
    expect(summary.completedRounds).toBe(2);
    expect(summary.skippedRounds).toBe(1);
    expect(summary.uploadedTracks).toBe(3);
    expect(progressLog.some((p) => p.phase === "paused")).toBe(true);
    expect(progressLog.at(-1)?.phase).toBe("done");
  });

  test("best-effort renameSession failure never pauses or fails a completed round", async () => {
    let renameCalls = 0;
    const summary = await runMusicBatchLoop({
      totalRounds: 1,
      autoNewChat: false,
      styleName: "Pop-Rap",
      stepDelayMs: 0,
      startNewChat: async () => {},
      injectPrompt: async () => {},
      submitComposer: async () => ({
        baselineTurn: { turnCount: 0, lastTurnKey: "" },
        baselineKeys: [],
      }),
      waitForAudio: async () => ({
        ok: true,
        chatUrl: "https://www.flowmusic.app/session/abc?side=1",
        tracks: [{ key: "song:abc", clipId: "abc", src: "https://media.flowmusic.app/clips/abc.m4a", filename: "abc.m4a", mimeType: "audio/mp4" }],
      }),
      uploadTracks: async (tracks) => tracks.length,
      renameSession: async () => {
        renameCalls += 1;
        throw new Error("rename UI changed");
      },
      onProgress: () => {},
      onPauseForDecision: async () => "abort",
    });

    expect(renameCalls).toBe(1);
    expect(summary.aborted).toBe(false);
    expect(summary.completedRounds).toBe(1);
    expect(summary.uploadedTracks).toBe(1);
  });
});
