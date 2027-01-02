export * from "./schema";
export * from "./viralDirector";
export * from "./musicPresets";
export * from "./flowMusicHandoff";
export * from "./version";

import type {
  CameraEffect,
  CameraEffectType,
  Character,
  ChatMessage,
  ChatScene,
  EpisodeScript,
  FeaturedCameraEffectType,
  FeaturedSceneTransition,
  LyricAnimationStyle,
  LyricLine,
  LyricPosition,
  Participant,
  SceneTransition,
} from "./schema";

export const FEATURED_SCENE_TRANSITIONS: readonly FeaturedSceneTransition[] = [
  "slide-left",
  "notif-drop",
  "snap-cut",
  "slide-up",
];

export const FEATURED_LYRIC_STYLES: readonly LyricAnimationStyle[] = [
  "slam",
  "double",
  "pop-word",
  "kinetic-slide",
];

export const FEATURED_CAMERA_EFFECTS: readonly FeaturedCameraEffectType[] = [
  "zoom-punch",
  "shake",
  "twist",
  "glitch",
];

export function normalizeCameraEffectType(
  type: CameraEffectType,
): FeaturedCameraEffectType {
  if (type === "flash" || type === "beat-pulse") return "shake";
  if (type === "heartbeat") return "zoom-punch";
  return type;
}

export const DEFAULT_LYRIC_POSITION: LyricPosition = {
  x: 50,
  y: 78,
};

export const DEFAULT_EFFECT_DURATIONS: Record<FeaturedCameraEffectType, number> = {
  "zoom-punch": 1.1,
  shake: 0.5,
  twist: 1.0,
  glitch: 0.5,
};

function hashString32(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export type ResolvedSceneTransition = Exclude<SceneTransition, "random">;

/**
 * Smoothly maps legacy flashy transitions ("flip", "zoom-in") to their modern
 * polished counterparts ("notif-drop", "snap-cut") at render time.
 */
export function normalizeSceneTransition(
  mode: ResolvedSceneTransition,
): ResolvedSceneTransition {
  if (mode === "flip") return "notif-drop";
  if (mode === "zoom-in") return "snap-cut";
  return mode;
}

/**
 * Deterministically resolves the kinetic animation style for every lyric line.
 * - Explicit `line.style` (other than "auto") is always respected.
 * - Auto mode weights candidates by `intensity` and avoids repeating the previous line's style.
 */
export function resolveLyricStyles(
  lyrics: LyricLine[],
  episodeSlug = "",
): Record<string, LyricAnimationStyle> {
  const result: Record<string, LyricAnimationStyle> = {};
  let prevStyle: LyricAnimationStyle | null = null;

  for (let i = 0; i < lyrics.length; i++) {
    const line = lyrics[i];
    let resolved: LyricAnimationStyle;

    if (line.style && line.style !== "auto") {
      resolved = line.style;
    } else {
      const intensity = line.intensity ?? "normal";
      const basePool: readonly LyricAnimationStyle[] =
        intensity === "drop"
          ? ["double", "slam", "pop-word"]
          : intensity === "chorus"
            ? ["slam", "double", "pop-word", "kinetic-slide"]
            : ["kinetic-slide", "pop-word", "slam", "double"];

      const candidates = basePool.filter((s) => s !== prevStyle);
      const pool = candidates.length > 0 ? candidates : basePool;
      const hash = hashString32(`${episodeSlug}:lyric:${line.id}:${i}`);
      resolved = pool[hash % pool.length];
    }

    result[line.id] = resolved;
    prevStyle = resolved;
  }

  return result;
}

/**
 * Deterministically resolves every scene's effective transition.
 * - First scene is always "none".
 * - "random" (or undefined) picks from FEATURED_SCENE_TRANSITIONS using scene id, index,
 *   episode slug, and optional transitionSeed, avoiding repeating the previous scene's style.
 */
export function resolveSceneTransitions(
  scenes: ChatScene[],
  episodeSlug = "",
): Record<string, ResolvedSceneTransition> {
  const sorted = [...scenes].sort((a, b) => a.startTime - b.startTime);
  const result: Record<string, ResolvedSceneTransition> = {};
  let prevResolved: ResolvedSceneTransition | null = null;

  for (let i = 0; i < sorted.length; i++) {
    const scene = sorted[i];
    if (i === 0) {
      result[scene.id] = "none";
      prevResolved = "none";
      continue;
    }

    const raw = scene.transition;
    let resolved: ResolvedSceneTransition;
    if (raw && raw !== "random") {
      resolved = raw;
    } else {
      const candidates = FEATURED_SCENE_TRANSITIONS.filter(
        (t) => t !== prevResolved,
      );
      const pool =
        candidates.length > 0 ? candidates : FEATURED_SCENE_TRANSITIONS;
      const seed = scene.transitionSeed ?? 0;
      const hash = hashString32(`${episodeSlug}:${scene.id}:${i}:${seed}`);
      resolved = pool[hash % pool.length];
    }

    result[scene.id] = resolved;
    prevResolved = resolved;
  }

  return result;
}

/**
 * Returns the next transitionSeed for a scene that guarantees a different
 * resolved transition style from its current one.
 */
export function getNextTransitionSeed(
  scenes: ChatScene[],
  sceneId: string,
  episodeSlug = "",
): number {
  const currentMap = resolveSceneTransitions(scenes, episodeSlug);
  const currentStyle = currentMap[sceneId];
  const target = scenes.find((s) => s.id === sceneId);
  const baseSeed = target?.transitionSeed ?? 0;

  for (let step = 1; step <= 16; step++) {
    const nextSeed = baseSeed + step;
    const trialScenes = scenes.map((s) =>
      s.id === sceneId
        ? { ...s, transition: "random" as const, transitionSeed: nextSeed }
        : s,
    );
    const nextStyle = resolveSceneTransitions(trialScenes, episodeSlug)[sceneId];
    if (nextStyle !== currentStyle) {
      return nextSeed;
    }
  }
  return baseSeed + 1;
}

export function getSortedScenes(script: EpisodeScript): ChatScene[] {
  return [...script.scenes].sort((a, b) => a.startTime - b.startTime);
}

export function getSceneIndexAtTime(scenes: ChatScene[], timeSec: number): number {
  let idx = 0;
  for (let i = 0; i < scenes.length; i++) {
    if (timeSec >= scenes[i].startTime) {
      idx = i;
    }
  }
  return idx;
}

export function getVisibleMessages(scene: ChatScene, timeSec: number): ChatMessage[] {
  const recalledIds = new Set<string>();
  for (const msg of scene.messages) {
    if (msg.type === "recall" && msg.targetMessageId && timeSec >= msg.time) {
      recalledIds.add(msg.targetMessageId);
    }
  }

  return scene.messages.filter((msg) => {
    if (timeSec < msg.time) return false;
    if (recalledIds.has(msg.id)) return false;
    return true;
  });
}

export function getActiveTypingLabel(scene: ChatScene, timeSec: number): string | null {
  if (!scene.typingSpans) return null;
  for (const span of scene.typingSpans) {
    if (timeSec >= span.startTime && timeSec < span.endTime) {
      return span.label ?? "对方正在输入...";
    }
  }
  return null;
}

export function getActiveLyric(lyrics: LyricLine[], timeSec: number): LyricLine | null {
  for (const line of lyrics) {
    if (timeSec >= line.startTime && timeSec < line.endTime) {
      return line;
    }
  }
  return null;
}

export const DEFAULT_EFFECT_DURATION_SEC = 3;

export function getEffectDurationSec(effect: CameraEffect): number {
  if (effect.durationSec !== undefined) return effect.durationSec;
  const normalized = normalizeCameraEffectType(effect.type);
  return DEFAULT_EFFECT_DURATIONS[normalized] ?? DEFAULT_EFFECT_DURATION_SEC;
}

export function getActiveEffects(
  effects: CameraEffect[] | undefined,
  timeSec: number,
): Array<{ effect: CameraEffect; elapsed: number; duration: number; progress: number }> {
  if (!effects || effects.length === 0) return [];
  const active: Array<{
    effect: CameraEffect;
    elapsed: number;
    duration: number;
    progress: number;
  }> = [];
  for (const effect of effects) {
    const duration = getEffectDurationSec(effect);
    if (duration <= 0) continue;
    const elapsed = timeSec - effect.startTime;
    if (elapsed >= 0 && elapsed < duration) {
      active.push({
        effect,
        elapsed,
        duration,
        progress: elapsed / duration,
      });
    }
  }
  return active;
}

export function formatSec(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${secs.toFixed(2).padStart(5, "0")}`;
}

export function slugify(input: string, fallback = "item"): string {
  const ascii = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ascii || fallback;
}

export function resolveParticipants(
  participants: Record<string, Participant>,
  characters?: Character[],
  charactersBaseUrl?: string,
): Record<string, Participant> {
  if (!characters || characters.length === 0) {
    return participants;
  }

  const charMap = new Map<string, Character>();
  for (const ch of characters) {
    charMap.set(ch.id, ch);
  }

  const resolved: Record<string, Participant> = {};
  for (const [key, participant] of Object.entries(participants)) {
    const linked = participant.characterId
      ? charMap.get(participant.characterId)
      : undefined;

    if (!linked) {
      resolved[key] = {
        ...participant,
        name: participant.nameOverride?.trim() || participant.name,
      };
      continue;
    }

    let resolvedAvatar = participant.avatar;
    if (!resolvedAvatar && linked.avatar) {
      if (
        linked.avatar.startsWith("http") ||
        linked.avatar.startsWith("/") ||
        linked.avatar.startsWith("data:") ||
        linked.avatar.startsWith("blob:")
      ) {
        resolvedAvatar = linked.avatar;
      } else if (charactersBaseUrl) {
        const base = charactersBaseUrl.replace(/\/+$/, "");
        resolvedAvatar = `${base}/${linked.avatar}`;
      } else {
        resolvedAvatar = linked.avatar;
      }
    }

    resolved[key] = {
      ...participant,
      name: participant.nameOverride?.trim() || linked.nickname || participant.name,
      avatar: resolvedAvatar,
      avatarColor: linked.avatarColor ?? participant.avatarColor,
      avatarText: linked.avatarText ?? participant.avatarText,
      isSelf:
        participant.isSelf !== undefined ? participant.isSelf : linked.isSelf,
    };
  }

  return resolved;
}

export function createStarterEpisodeScript(
  slug: string,
  title: string,
  theme: "light" | "dark" = "light",
  projectCharacters?: Character[],
): EpisodeScript {
  const chars = projectCharacters ?? [];
  const participants: Record<string, Participant> = {};

  let selfParticipantId = "me";
  let otherParticipantId = "other";
  let otherName = "对方";

  if (chars.length > 0) {
    const selfChar = chars.find((c) => c.isSelf);
    const otherChar = chars.find((c) => c.id !== selfChar?.id);

    for (const ch of chars) {
      participants[ch.id] = {
        id: ch.id,
        characterId: ch.id,
        name: ch.nickname,
        avatarColor: ch.avatarColor,
        avatarText: ch.avatarText,
        isSelf: ch.id === selfChar?.id,
      };
    }

    if (selfChar) {
      selfParticipantId = selfChar.id;
    } else {
      participants.me = {
        id: "me",
        name: "我",
        avatarColor: "#07C160",
        avatarText: "我",
        isSelf: true,
      };
      selfParticipantId = "me";
    }

    if (otherChar) {
      otherParticipantId = otherChar.id;
      otherName = otherChar.nickname;
    } else {
      participants.other = {
        id: "other",
        name: "对方",
        avatarColor: "#27272A",
        avatarText: "Ta",
      };
      otherParticipantId = "other";
      otherName = "对方";
    }
  } else {
    participants.me = {
      id: "me",
      name: "我",
      avatarColor: "#07C160",
      avatarText: "我",
      isSelf: true,
    };
    participants.other = {
      id: "other",
      name: "对方",
      avatarColor: "#27272A",
      avatarText: "Ta",
    };
  }

  return {
    slug,
    title,
    theme,
    fps: 30,
    width: 1080,
    height: 1920,
    durationSec: 12,
    soundEffects: true,
    participants,
    scenes: [
      {
        id: "scene-1",
        title: otherName,
        unreadCount: 1,
        statusTime: "21:30",
        battery: 82,
        startTime: 0,
        transition: "none",
        typingSpans: [
          {
            id: "typing-1",
            startTime: 0.3,
            endTime: 1.2,
            label: "对方正在输入...",
          },
        ],
        messages: [
          {
            id: "m1",
            type: "time-divider",
            time: 0.1,
            text: "21:30",
          },
          {
            id: "m2",
            type: "text",
            senderId: otherParticipantId,
            time: 1.3,
            text: "在吗？有个事想跟你说",
          },
          {
            id: "m3",
            type: "text",
            senderId: selfParticipantId,
            time: 3.5,
            text: "在的，怎么啦？",
          },
        ],
      },
    ],
    lyrics: [
      {
        id: "l1",
        startTime: 1.3,
        endTime: 3.4,
        text: "每次收到「在吗」心跳就漏一拍",
        intensity: "normal",
      },
      {
        id: "l2",
        startTime: 3.5,
        endTime: 6.5,
        text: "表面波澜不惊，内心已经写完三套预案",
        intensity: "chorus",
      },
    ],
  };
}
