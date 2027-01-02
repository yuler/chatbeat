import { describe, expect, it } from "bun:test";
import type { EpisodeScript } from "@chatbeat/shared";
import {
  buildCueList,
  buildTimelineGroups,
  flattenTimelineGroups,
  normalizeCueText,
} from "./timelineCues";

function script(partial: Partial<EpisodeScript> & Pick<EpisodeScript, "scenes" | "lyrics">): EpisodeScript {
  return {
    slug: "demo",
    title: "Demo",
    durationSec: 20,
    fps: 30,
    width: 1080,
    height: 1920,
    participants: {},
    effects: [],
    ...partial,
  } as EpisodeScript;
}

describe("normalizeCueText", () => {
  it("ignores highlight markers and punctuation", () => {
    expect(normalizeCueText("最近咋样啊，**忙什么呢**")).toBe(
      normalizeCueText("最近咋样啊，忙什么呢?"),
    );
  });
});

describe("buildCueList merge", () => {
  const base = script({
    scenes: [
      {
        id: "s1",
        title: "开场",
        startTime: 0,
        messages: [
          {
            id: "m1",
            type: "text",
            senderId: "a",
            text: "最近咋样啊，忙什么呢?",
            time: 0.7,
          },
          {
            id: "m2",
            type: "text",
            senderId: "a",
            text: "他们放圣诞节的假，放了一周，今天返工",
            time: 7.5,
          },
        ],
      },
    ],
    lyrics: [
      {
        id: "l1",
        startTime: 0.7,
        endTime: 2.8,
        text: "最近咋样啊，**忙什么呢**",
      },
      {
        id: "l2",
        startTime: 7.4,
        endTime: 9.5,
        text: "他们放**圣诞节的假**",
      },
      {
        id: "l3",
        startTime: 9.6,
        endTime: 12.8,
        text: "放了一周，**今天返工**",
      },
    ],
  });

  it("merges a lyric into the matching message and keeps unmatched lyrics", () => {
    const cues = buildCueList(base, "all");
    expect(cues.map((cue) => cue.key)).toEqual([
      "msg:s1:m1",
      "lyric:l2",
      "msg:s1:m2",
      "lyric:l3",
    ]);
    expect(cues[0]?.pairedLyricId).toBe("l1");
  });

  it("keeps lyrics separate when the lyric filter is active", () => {
    const cues = buildCueList(base, "lyric");
    expect(cues.map((cue) => cue.targetId)).toEqual(["l1", "l2", "l3"]);
  });

  it("does not merge when the start times are too far apart", () => {
    const far = script({
      scenes: base.scenes,
      lyrics: [
        {
          id: "l1",
          startTime: 2,
          endTime: 3,
          text: "最近咋样啊，**忙什么呢**",
        },
      ],
    });
    const cues = buildCueList(far, "all");
    expect(cues.some((cue) => cue.key === "lyric:l1")).toBe(true);
    expect(cues.find((cue) => cue.targetId === "m1")?.pairedLyricId).toBeUndefined();
  });
});

describe("buildTimelineGroups", () => {
  it("places effects into the scene that is active at their start time", () => {
    const grouped = buildTimelineGroups(
      script({
        scenes: [
          {
            id: "s1",
            title: "一",
            startTime: 0,
            messages: [
              { id: "m1", type: "text", senderId: "a", text: "你好", time: 1 },
            ],
          },
          {
            id: "s2",
            title: "二",
            startTime: 10,
            messages: [
              { id: "m2", type: "text", senderId: "a", text: "再见", time: 11 },
            ],
          },
        ],
        lyrics: [],
        effects: [{ id: "e1", type: "shake", startTime: 10.2 }],
      }),
      "all",
    );

    expect(grouped).toHaveLength(2);
    expect(grouped[1]?.cues.map((cue) => cue.key)).toEqual([
      "effect:e1",
      "msg:s2:m2",
    ]);
    expect(flattenTimelineGroups(grouped).map((cue) => cue.key)).toEqual([
      "msg:s1:m1",
      "effect:e1",
      "msg:s2:m2",
    ]);
  });
});
