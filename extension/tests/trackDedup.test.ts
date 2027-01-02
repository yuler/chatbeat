import { describe, expect, test } from "bun:test";
import {
  buildEpisodeTrackDedupKey,
  EpisodeTrackDeduplicator,
} from "../src/lib/trackDedup.ts";

describe("EpisodeTrackDeduplicator", () => {
  test("normalizes clip identity across clipId and signed clip URLs", () => {
    const k1 = buildEpisodeTrackDedupKey("nicetuan", "this-week-meetup", {
      key: "song:bb337068-1708-4799-b5b5-9b6f14b9065e",
      clipId: "bb337068-1708-4799-b5b5-9b6f14b9065e",
      src: "https://media.flowmusic.app/clips/bb337068-1708-4799-b5b5-9b6f14b9065e.m4a",
    });
    const k2 = buildEpisodeTrackDedupKey("nicetuan", "this-week-meetup", {
      key: "https://media.flowmusic.app/clips/bb337068-1708-4799-b5b5-9b6f14b9065e.m4a?sig=xyz",
      src: "https://media.flowmusic.app/clips/bb337068-1708-4799-b5b5-9b6f14b9065e.m4a?sig=xyz",
    });
    expect(k1).toBe(k2);
  });

  test("prevents concurrent and duplicate uploads across tabs while allowing retry on release", () => {
    const dedup = new EpisodeTrackDeduplicator(60_000);
    const key = buildEpisodeTrackDedupKey("nicetuan", "this-week-meetup", {
      key: "song:bb337068-1708-4799-b5b5-9b6f14b9065e",
      clipId: "bb337068-1708-4799-b5b5-9b6f14b9065e",
      src: "https://media.flowmusic.app/clips/bb337068-1708-4799-b5b5-9b6f14b9065e.m4a",
    });

    // Tab 1 claims -> Tab 2 blocked while in-flight
    expect(dedup.tryClaim(key, 1000)).toBe(true);
    expect(dedup.tryClaim(key, 1100)).toBe(false);

    // If Tab 1 needs retry (e.g. needsContentFetch), releaseClaim allows re-claim
    dedup.releaseClaim(key);
    expect(dedup.tryClaim(key, 1200)).toBe(true);

    // Once uploaded, subsequent attempts are deduplicated
    dedup.markUploaded(key, 1300);
    expect(dedup.tryClaim(key, 1400)).toBe(false);

    // Snapshot & hydrate preserves uploaded state across service worker restarts
    const snap = dedup.snapshot(1500);
    const restored = new EpisodeTrackDeduplicator(60_000);
    restored.hydrate(snap, 1600);
    expect(restored.tryClaim(key, 1700)).toBe(false);
  });
});
