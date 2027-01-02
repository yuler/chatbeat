import {
  getEffectDurationSec,
  getSceneIndexAtTime,
  getSortedScenes,
  type CameraEffectType,
  type ChatMessage,
  type EpisodeScript,
  type LyricStyle,
  type SceneTransition,
  type StripMotionPreset,
  type StripVfxBackdrop,
} from "@chatbeat/shared";

export type CueFilter = "all" | "message" | "effect" | "lyric";

export const CUE_FILTER_OPTIONS: ReadonlyArray<{ value: CueFilter; label: string }> = [
  { value: "all", label: "全部事件" },
  { value: "message", label: "仅气泡消息" },
  { value: "effect", label: "仅镜头特效" },
  { value: "lyric", label: "仅内心歌词" },
];

export const STRIP_MOTION_LABELS: Record<StripMotionPreset, string> = {
  auto: "自动",
  pop: "居中弹出",
  "clone-stack": "6行刷屏",
  "stamp-pile": "盖章叠满屏",
  "echo-trail": "三层重影",
  "pan-scan": "特写扫词",
  "wipe-reveal": "擦除显现",
  "wave-ribbon": "波浪丝带",
  "page-curl": "3D卷页",
  "whip-slide": "高速横甩",
  "diag-tilt": "斜切滑入",
  "mirror-tile": "倾斜平铺",
  "rgb-scream": "高音色散",
};

export const STRIP_VFX_LABELS: Record<StripVfxBackdrop, string> = {
  auto: "自动",
  none: "黑底",
  fire: "红火焰",
  hearts: "粉爱心",
  speedlines: "速度线",
  sparks: "电火花",
  impact: "冲击线",
};

export const EFFECT_LABELS: Record<CameraEffectType, string> = {
  "zoom-punch": "聚焦推镜",
  shake: "短促晃动",
  twist: "戏剧反转",
  glitch: "瞬时故障",
  heartbeat: "聚焦推镜",
  "beat-pulse": "短促晃动",
  flash: "短促晃动",
};

export const TRANSITION_LABELS: Record<SceneTransition, string> = {
  random: "随机",
  "slide-left": "微信推拉",
  "notif-drop": "消息横幅",
  "snap-cut": "干脆闪切",
  "slide-up": "抽屉上滑",
  none: "无切换",
  flip: "3D 翻页 (旧)",
  "zoom-in": "镜头闪切 (旧)",
  "slide-right": "右滑返回",
  fade: "淡入淡出",
};

export const LYRIC_STYLE_LABELS: Record<LyricStyle, string> = {
  auto: "自动",
  slam: "重击闪入",
  double: "双压 ×2",
  "pop-word": "逐词快闪",
  "kinetic-slide": "斜切滑入",
};

/** Max start-time gap for treating a lyric as the same beat as a chat message. */
export const LYRIC_MERGE_WINDOW_SEC = 0.35;

export interface CueItem {
  key: string;
  kind: "message" | "effect" | "lyric";
  sceneId?: string;
  senderId?: string;
  targetId: string;
  label: string;
  time: number;
  /** Lyric shown on this message row when text and timing match. */
  pairedLyricId?: string;
  lyricIntensity?: "normal" | "chorus" | "drop";
}

export interface TimelineGroup {
  sceneId: string;
  title: string;
  startTime: number;
  isFirst: boolean;
  cues: CueItem[];
}

export function summarizeMessage(msg: ChatMessage): string {
  switch (msg.type) {
    case "time-divider":
      return `⏰ ${msg.text}`;
    case "recall":
      return `↩ ${msg.text}`;
    case "text":
      return `${msg.text}${msg.rejected ? " [!]" : ""}`;
    case "image":
      return `🖼 ${msg.caption ?? msg.emojiSticker ?? "图片"}`;
    case "red-packet":
      return `🧧 红包: ${msg.title}`;
    case "transfer":
      return `💸 转账 ¥${msg.amount}`;
    case "voice":
      return `🎤 语音 ${msg.durationSec}" ${msg.transcript ?? ""}`;
  }
}

export function normalizeCueText(text: string): string {
  return text
    .replace(/\*\*/g, "")
    .replace(/[，。！？、,.!?:：；;“”"'‘’（）()【】\[\]\s]/g, "")
    .toLowerCase();
}

function messageMatchText(msg: ChatMessage): string | null {
  switch (msg.type) {
    case "text":
      return msg.text;
    case "voice":
      return msg.transcript ?? null;
    case "recall":
      return msg.text;
    default:
      return null;
  }
}

function lyricLabel(text: string, intensity?: string): string {
  const prefix = intensity === "chorus" || intensity === "drop" ? "🔥 " : "";
  return `${prefix}${text}`;
}

/**
 * Build a time-ordered cue list for playback follow and j/k jumps.
 * Scene cuts are omitted here; they become group headers in `buildTimelineGroups`.
 * When `filter` is `all`, a lyric merges into a message only if both the text
 * (ignoring `**` and punctuation) and the start time match.
 */
export function buildCueList(script: EpisodeScript, filter: CueFilter): CueItem[] {
  const items: CueItem[] = [];
  const usedLyricIds = new Set<string>();
  const mergeLyrics = filter === "all";

  if (filter === "all" || filter === "message") {
    for (const scene of script.scenes) {
      for (const msg of scene.messages) {
        const cue: CueItem = {
          key: `msg:${scene.id}:${msg.id}`,
          kind: "message",
          sceneId: scene.id,
          senderId: "senderId" in msg ? msg.senderId : undefined,
          targetId: msg.id,
          label: summarizeMessage(msg),
          time: msg.time,
        };

        if (mergeLyrics) {
          const source = messageMatchText(msg);
          const normalized = source ? normalizeCueText(source) : "";
          if (normalized) {
            let best: (typeof script.lyrics)[number] | null = null;
            let bestDelta = Number.POSITIVE_INFINITY;
            for (const lyric of script.lyrics) {
              if (usedLyricIds.has(lyric.id)) continue;
              const delta = Math.abs(lyric.startTime - msg.time);
              if (delta > LYRIC_MERGE_WINDOW_SEC) continue;
              if (normalizeCueText(lyric.text) !== normalized) continue;
              if (delta < bestDelta) {
                best = lyric;
                bestDelta = delta;
              }
            }
            if (best) {
              usedLyricIds.add(best.id);
              cue.pairedLyricId = best.id;
              cue.lyricIntensity = best.intensity;
              if (best.intensity === "chorus" || best.intensity === "drop") {
                cue.label = `🔥 ${cue.label}`;
              }
            }
          }
        }

        items.push(cue);
      }
    }
  }

  if (filter === "all" || filter === "effect") {
    for (const effect of script.effects ?? []) {
      const dur = getEffectDurationSec(effect);
      items.push({
        key: `effect:${effect.id}`,
        kind: "effect",
        targetId: effect.id,
        label: `✨ ${EFFECT_LABELS[effect.type] ?? effect.type} (${dur}s)`,
        time: effect.startTime,
      });
    }
  }

  if (filter === "all" || filter === "lyric") {
    for (const lyric of script.lyrics) {
      if (mergeLyrics && usedLyricIds.has(lyric.id)) continue;
      items.push({
        key: `lyric:${lyric.id}`,
        kind: "lyric",
        targetId: lyric.id,
        label: lyricLabel(lyric.text, lyric.intensity),
        time: lyric.startTime,
        lyricIntensity: lyric.intensity,
      });
    }
  }

  return items.sort((a, b) => a.time - b.time || a.key.localeCompare(b.key));
}

export function buildTimelineGroups(
  script: EpisodeScript,
  filter: CueFilter,
): TimelineGroup[] {
  const scenes = getSortedScenes(script);
  const cues = buildCueList(script, filter);
  if (scenes.length === 0) {
    return cues.length === 0
      ? []
      : [
          {
            sceneId: "__ungrouped__",
            title: "未分场景",
            startTime: cues[0]?.time ?? 0,
            isFirst: true,
            cues,
          },
        ];
  }

  const groups: TimelineGroup[] = scenes.map((scene, index) => ({
    sceneId: scene.id,
    title: scene.title,
    startTime: scene.startTime,
    isFirst: index === 0,
    cues: [],
  }));

  for (const cue of cues) {
    const sceneIndex = cue.sceneId
      ? scenes.findIndex((scene) => scene.id === cue.sceneId)
      : getSceneIndexAtTime(scenes, cue.time);
    const group = groups[sceneIndex >= 0 ? sceneIndex : 0];
    group?.cues.push(cue);
  }

  return groups.filter((group) => filter === "all" || group.cues.length > 0);
}

export function flattenTimelineGroups(groups: TimelineGroup[]): CueItem[] {
  return groups.flatMap((group) => group.cues);
}
