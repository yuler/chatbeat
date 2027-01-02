import { describe, expect, it } from "bun:test";
import {
  locateScriptJsonTarget,
  parseJsonSyntaxError,
} from "./scriptJsonLocator";

const SAMPLE_SCRIPT = {
  slug: "demo-ep",
  title: "测试剧集",
  durationSec: 30,
  fps: 30,
  width: 1080,
  height: 1920,
  participants: {},
  scenes: [
    {
      id: "s1",
      title: "客厅",
      startTime: 0,
      messages: [
        { id: "m1", type: "text", senderId: "a", text: '别提 "id": "m2" 了', time: 1.2 },
        { id: "m2", type: "text", senderId: "b", text: "错别字测试", time: 3.4 },
      ],
    },
    {
      id: "s2",
      title: "车上",
      startTime: 10,
      messages: [
        { id: "m2", type: "text", senderId: "a", text: "同 id 在第二个场景", time: 11.0 },
      ],
    },
  ],
  lyrics: [
    { id: "l1", text: "错别字测试", startTime: 3.4, endTime: 5.0 },
    { id: "l2", text: "第二句歌词", startTime: 12.0, endTime: 14.0 },
  ],
  effects: [
    { id: "e1", type: "zoom-punch", startTime: 3.4 },
  ],
};

const FORMATTED = JSON.stringify(SAMPLE_SCRIPT, null, 2);

describe("locateScriptJsonTarget", () => {
  it("locates a scene object block by sceneId", () => {
    const res = locateScriptJsonTarget(FORMATTED, {
      kind: "scene",
      sceneId: "s2",
      title: "车上",
    });
    expect(res.paired).toBeNull();
    expect(res.primary).not.toBeNull();
    const slice = FORMATTED.slice(res.primary!.from, res.primary!.to);
    expect(JSON.parse(slice).id).toBe("s2");
    expect(JSON.parse(slice).title).toBe("车上");
  });

  it("locates a message in the exact scene without being fooled by strings containing id", () => {
    const res1 = locateScriptJsonTarget(FORMATTED, {
      kind: "message",
      sceneId: "s1",
      messageId: "m2",
    });
    expect(res1.primary).not.toBeNull();
    expect(JSON.parse(FORMATTED.slice(res1.primary!.from, res1.primary!.to)).text).toBe(
      "错别字测试",
    );

    const res2 = locateScriptJsonTarget(FORMATTED, {
      kind: "message",
      sceneId: "s2",
      messageId: "m2",
    });
    expect(res2.primary).not.toBeNull();
    expect(JSON.parse(FORMATTED.slice(res2.primary!.from, res2.primary!.to)).text).toBe(
      "同 id 在第二个场景",
    );
  });

  it("locates both primary message and paired lyric for 词曲同句", () => {
    const res = locateScriptJsonTarget(FORMATTED, {
      kind: "message",
      sceneId: "s1",
      messageId: "m2",
      pairedLyricId: "l1",
    });
    expect(res.primary).not.toBeNull();
    expect(res.paired).not.toBeNull();
    expect(JSON.parse(FORMATTED.slice(res.primary!.from, res.primary!.to)).id).toBe("m2");
    expect(JSON.parse(FORMATTED.slice(res.paired!.from, res.paired!.to)).id).toBe("l1");
    expect(res.paired!.kind).toBe("lyric");
  });

  it("locates standalone lyrics and camera effects", () => {
    const lyricRes = locateScriptJsonTarget(FORMATTED, {
      kind: "lyric",
      lyricId: "l2",
    });
    expect(lyricRes.primary).not.toBeNull();
    expect(JSON.parse(FORMATTED.slice(lyricRes.primary!.from, lyricRes.primary!.to)).text).toBe(
      "第二句歌词",
    );

    const effectRes = locateScriptJsonTarget(FORMATTED, {
      kind: "effect",
      effectId: "e1",
    });
    expect(effectRes.primary).not.toBeNull();
    expect(
      JSON.parse(FORMATTED.slice(effectRes.primary!.from, effectRes.primary!.to)).type,
    ).toBe("zoom-punch");
  });

  it("still locates valid items when another part of the JSON has a syntax error", () => {
    const broken = FORMATTED.replace('"第二句歌词"', '"第二句歌词",');
    const res = locateScriptJsonTarget(broken, {
      kind: "message",
      sceneId: "s1",
      messageId: "m2",
    });
    expect(res.primary).not.toBeNull();
    expect(broken.slice(res.primary!.from, res.primary!.to)).toContain("错别字测试");
  });
});

describe("parseJsonSyntaxError", () => {
  it("returns null for valid JSON", () => {
    expect(parseJsonSyntaxError(FORMATTED)).toBeNull();
  });

  it("returns line number for broken JSON", () => {
    const broken = '{\n  "title": "ok",\n  "bad": ,\n  "fps": 30\n}';
    const err = parseJsonSyntaxError(broken);
    expect(err).not.toBeNull();
    expect(err!.line).toBe(3);
  });
});
