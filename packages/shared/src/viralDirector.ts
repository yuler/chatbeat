import type {
  ChatMessage,
  ChatScene,
  EpisodeScript,
  FeaturedMemeMotion,
  FeaturedStripMotionPreset,
  FeaturedStripVfxBackdrop,
  LyricLine,
  MemeAsset,
  MemePlacement,
  MessageEnergy,
  MessageMood,
  StageMode,
} from "./schema";

export const FEATURED_STRIP_MOTIONS: readonly FeaturedStripMotionPreset[] = [
  "pop",
  "clone-stack",
  "stamp-pile",
  "echo-trail",
  "pan-scan",
  "wipe-reveal",
  "wave-ribbon",
  "page-curl",
  "whip-slide",
  "diag-tilt",
  "mirror-tile",
  "rgb-scream",
];

export const FEATURED_STRIP_VFX: readonly FeaturedStripVfxBackdrop[] = [
  "none",
  "fire",
  "hearts",
  "speedlines",
  "sparks",
  "impact",
];

export const FEATURED_MEME_MOTIONS: readonly FeaturedMemeMotion[] = [
  "bounce",
  "wobble",
  "slam",
  "spin-in",
  "pulse",
  "shake",
];

export const BUILTIN_MEME_PACK: readonly MemeAsset[] = [
  {
    id: "angry-fire",
    name: "暴走血压飙升",
    src: "memes/angry-fire.png",
    mood: "angry",
    tags: ["暴怒", "血压高", "发火", "滚", "神经病"],
    builtin: true,
  },
  {
    id: "beg-kneel",
    name: "滑跪求原谅",
    src: "memes/beg-kneel.png",
    mood: "beg",
    tags: ["求饶", "跪了", "错了", "原谅", "卑微"],
    builtin: true,
  },
  {
    id: "shock-jaw",
    name: "瞳孔地震裂开",
    src: "memes/shock-jaw.png",
    mood: "shock",
    tags: ["震惊", "离谱", "啊", "问号", "裂开"],
    builtin: true,
  },
  {
    id: "speechless-cat",
    name: "淡定无语猫",
    src: "memes/speechless-cat.png",
    mood: "speechless",
    tags: ["无语", "你看又急", "行吧", "冷漠", "沉默"],
    builtin: true,
  },
  {
    id: "sad-tears",
    name: "委屈爆哭小狗",
    src: "memes/sad-tears.png",
    mood: "sad",
    tags: ["委屈", "泪目", "心软", "分不了", "哭哭"],
    builtin: true,
  },
  {
    id: "sweet-hearts",
    name: "恋爱脑冒粉泡",
    src: "memes/sweet-hearts.png",
    mood: "sweet",
    tags: ["和好", "恋爱脑", "心动", "嘿嘿", "比心"],
    builtin: true,
  },
  {
    id: "smug-glasses",
    name: "推眼镜吃瓜大师",
    src: "memes/smug-glasses.png",
    mood: "smug",
    tags: ["推眼镜", "暗爽", "看透", "懂的都懂", "帅"],
    builtin: true,
  },
  {
    id: "gossip-popcorn",
    name: "前排吃瓜看戏",
    src: "memes/gossip-popcorn.png",
    mood: "gossip",
    tags: ["吃瓜", "展开说说", "什么瓜", "进展"],
    builtin: true,
  },
  {
    id: "crazy-meltdown",
    name: "发疯精神离家",
    src: "memes/crazy-meltdown.png",
    mood: "crazy",
    tags: ["发疯", "人言否", "精神状态", "崩溃", "离大谱"],
    builtin: true,
  },
];

export interface ResolvedMemeCue {
  id: string;
  src: string;
  caption?: string;
  placement: Exclude<MemePlacement, "auto">;
  motion: FeaturedMemeMotion;
  scale: number;
}

export interface DirectedMessageCue {
  message: ChatMessage;
  index: number;
  startTime: number;
  endTime: number;
  durationSec: number;
  groupId: string;
  mood: MessageMood;
  energy: MessageEnergy;
  motion: FeaturedStripMotionPreset;
  vfx: FeaturedStripVfxBackdrop;
  meme: ResolvedMemeCue | null;
}

export interface StripBeatGroup {
  groupId: string;
  startTime: number;
  endTime: number;
  cues: DirectedMessageCue[];
  /** Primary motion/VFX/meme are driven by the latest active cue at any frame */
  isSoloTakeover: boolean;
}

const SOLO_TAKEOVER_MOTIONS = new Set<FeaturedStripMotionPreset>([
  "clone-stack",
  "stamp-pile",
  "pan-scan",
  "mirror-tile",
  "diag-tilt",
  "page-curl",
]);

function hashStr(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getMessagePlainText(msg: ChatMessage): string {
  switch (msg.type) {
    case "text":
    case "time-divider":
    case "recall":
      return msg.text;
    case "image":
      return msg.caption ?? msg.emojiSticker ?? "[图片]";
    case "red-packet":
      return msg.title;
    case "transfer":
      return `¥${msg.amount}${msg.note ? ` ${msg.note}` : ""}`;
    case "voice":
      return msg.transcript ?? `${Math.round(msg.durationSec)}"`;
  }
}

export function getEffectiveStageMode(
  script: Pick<EpisodeScript, "stageMode">,
  scene?: Pick<ChatScene, "stageMode"> | null,
): StageMode {
  return scene?.stageMode ?? script.stageMode ?? "phone";
}

function inferMoodFromText(text: string): MessageMood {
  const t = text.trim();
  if (!t) return "neutral";

  if (/滚|骂|神经病|遛狗|血压|气死|烦死|不理|有病|艹|我服了|怒/.test(t)) {
    return "angry";
  }
  if (/求你|求求|跪|我错了|原谅|对不起|饶命|道歉|卑微|哄你|伺候/.test(t)) {
    return "beg";
  }
  if (/[?？]{2,}|^啊[?？!！]?$|什么鬼|惊|裂开|居然|竟然|娶了|退货|黑洞/.test(t)) {
    return "shock";
  }
  if (/^\.{2,}$|^…+$|^(好的|行|嗯|哦|呵呵|无语|人言否|算了|没招)/.test(t) || /无语|冷漠|沉默|又急/.test(t)) {
    return "speechless";
  }
  if (/和好|爱你|喜欢|嘿嘿|么么|宝贝|甜|🫶|❤️|🥰|心动|比心/.test(t)) {
    return "sweet";
  }
  if (/哭|呜|泪|委屈|心软|分不了|难过|伤心|😭|🥺/.test(t)) {
    return "sad";
  }
  if (/瓜|原因|用途|展开|说说|进展|怎么回事|打听/.test(t)) {
    return "gossip";
  }
  if (/哈哈|帅哥|腹肌|赢|拿下|绝了|懂的都懂|没错|厉害|😎/.test(t)) {
    return "smug";
  }
  if (/人言否|发疯|救命|崩溃|绷不住|脑子|魔性|搞笑/.test(t)) {
    return "crazy";
  }
  return "neutral";
}

function inferEnergy(
  text: string,
  mood: MessageMood,
  lyricAtTime: LyricLine | null,
  isRejected?: boolean,
): MessageEnergy {
  if (isRejected) return "climax";
  if (lyricAtTime?.intensity === "drop") return "climax";
  if (lyricAtTime?.intensity === "chorus") return "high";

  const exclamations = (text.match(/[!！?？]/g) ?? []).length;
  if (exclamations >= 2 || /血压|滚|神经病|绝不|救命|原谅|求饶/.test(text)) {
    return "climax";
  }
  if (exclamations === 1 || mood === "angry" || mood === "shock" || mood === "crazy") {
    return "high";
  }
  if (mood === "speechless" || mood === "sad" || /^\.{2,}|^…+/.test(text.trim())) {
    return "calm";
  }
  return "normal";
}

function findLyricNear(lyrics: LyricLine[], timeSec: number): LyricLine | null {
  for (const l of lyrics) {
    if (timeSec >= l.startTime - 0.15 && timeSec <= l.endTime + 0.1) {
      return l;
    }
  }
  return null;
}

function pickMotionForMessage(
  msg: ChatMessage,
  text: string,
  mood: MessageMood,
  energy: MessageEnergy,
  durationSec: number,
  prevMotion: FeaturedStripMotionPreset | null,
  seed: string,
): FeaturedStripMotionPreset {
  if (msg.motion && msg.motion !== "auto") {
    return msg.motion;
  }

  const cleanLen = text.replace(/\s+/g, "").length;
  const isShortPunch = cleanLen <= 6;
  const isLongLine = cleanLen >= 10;
  const hasQuestionBurst = /[?？]{2,}|^啊[?？!！]?$|没错|我错了/.test(text.trim());
  const isRevealLine = /^(因为|其实|结果|后来|没想到|居然|原来|但是|然而)/.test(text.trim());

  let pool: FeaturedStripMotionPreset[];

  if (hasQuestionBurst) {
    pool = ["clone-stack", "stamp-pile", "echo-trail"];
  } else if (energy === "climax") {
    if (isLongLine && durationSec >= 1.5) {
      pool = ["pan-scan", "rgb-scream", "echo-trail", "mirror-tile"];
    } else if (isShortPunch) {
      pool = ["clone-stack", "stamp-pile", "rgb-scream", "diag-tilt"];
    } else {
      pool = ["rgb-scream", "pan-scan", "stamp-pile", "clone-stack", "whip-slide"];
    }
  } else if (energy === "high") {
    if (isLongLine && durationSec >= 1.6) {
      pool = ["pan-scan", "wave-ribbon", "whip-slide", "rgb-scream"];
    } else if (isShortPunch) {
      pool = ["clone-stack", "echo-trail", "whip-slide", "stamp-pile"];
    } else {
      pool = ["page-curl", "whip-slide", "diag-tilt", "wave-ribbon", "echo-trail"];
    }
  } else if (isRevealLine) {
    pool = ["wipe-reveal", "page-curl", "whip-slide"];
  } else if (mood === "speechless" || mood === "sad") {
    pool = ["wave-ribbon", "wipe-reveal", "pop", "echo-trail"];
  } else if (mood === "gossip" || mood === "sweet") {
    pool = ["wave-ribbon", "page-curl", "pop", "diag-tilt"];
  } else {
    pool = ["pop", "page-curl", "whip-slide", "wave-ribbon", "wipe-reveal", "diag-tilt"];
  }

  // Strictly avoid repeating the previous bubble's motion
  const nonRepeating = pool.filter((m) => m !== prevMotion);
  const finalPool = nonRepeating.length > 0 ? nonRepeating : pool;
  return finalPool[hashStr(seed) % finalPool.length];
}

function pickVfxForMessage(
  msg: ChatMessage,
  mood: MessageMood,
  energy: MessageEnergy,
  prevVfx: FeaturedStripVfxBackdrop | null,
  seed: string,
): FeaturedStripVfxBackdrop {
  if (msg.vfx && msg.vfx !== "auto") {
    return msg.vfx;
  }

  // Keep calm/normal lines mostly pure cinema black so climax VFX hit hard
  if (energy === "calm") return "none";
  if (mood === "sweet") return "hearts";
  if (energy === "normal") {
    return "none";
  }

  if (energy === "high") {
    // Only trigger subtle atmospheric VFX on ~40% of high-energy beats
    if (hashStr(`${seed}:vfx-gate`) % 5 >= 2) return "none";
    if (mood === "angry") return prevVfx === "fire" ? "impact" : "fire";
    if (mood === "shock") return "impact";
    if (mood === "crazy") return "sparks";
    return "impact";
  }

  // Climax beats get signature full-screen viral VFX
  let pool: FeaturedStripVfxBackdrop[];
  if (mood === "angry") {
    pool = ["fire", "speedlines", "impact"];
  } else if (mood === "crazy" || mood === "shock") {
    pool = ["speedlines", "sparks", "impact"];
  } else if (mood === "beg" || mood === "sad") {
    pool = ["speedlines", "impact", "sparks"];
  } else {
    pool = ["speedlines", "sparks", "fire", "impact"];
  }
  const filtered = pool.filter((v) => v !== prevVfx);
  const finalPool = filtered.length > 0 ? filtered : pool;
  return finalPool[hashStr(`${seed}:vfx`) % finalPool.length];
}

function pickMemeForMessage(
  msg: ChatMessage,
  mood: MessageMood,
  energy: MessageEnergy,
  motion: FeaturedStripMotionPreset,
  prevPlacement: Exclude<MemePlacement, "auto"> | null,
  prevMemeId: string | null,
  memeLibrary: readonly MemeAsset[],
  seed: string,
): ResolvedMemeCue | null {
  if (msg.meme?.id === "none") return null;

  const findAssetById = (id?: string) =>
    id ? memeLibrary.find((m) => m.id === id) : undefined;

  // Explicit custom src or explicit id
  if (msg.meme && (msg.meme.src || (msg.meme.id && msg.meme.id !== "auto"))) {
    const asset = findAssetById(msg.meme.id);
    const src = msg.meme.src ?? asset?.src;
    if (!src) return null;
    const placement =
      msg.meme.placement && msg.meme.placement !== "auto"
        ? msg.meme.placement
        : prevPlacement === "bottom"
          ? "top"
          : "bottom";
    const memeMotion: FeaturedMemeMotion =
      msg.meme.motion && msg.meme.motion !== "auto"
        ? msg.meme.motion
        : FEATURED_MEME_MOTIONS[hashStr(`${seed}:mm`) % FEATURED_MEME_MOTIONS.length];
    return {
      id: msg.meme.id ?? asset?.id ?? "custom",
      src,
      caption: msg.meme.caption,
      placement,
      motion: memeMotion,
      scale: msg.meme.scale ?? 1,
    };
  }

  // Auto mode: don't crowd full-screen multi-row spam or mirror-tile frames
  if (
    motion === "clone-stack" ||
    motion === "stamp-pile" ||
    motion === "mirror-tile" ||
    msg.type === "time-divider" ||
    msg.type === "recall"
  ) {
    return null;
  }

  if (memeLibrary.length === 0) return null;

  // Auto cadence: show reaction memes on ~60% of expressive messages (100% on high/climax if mood matched)
  const moodCandidates = memeLibrary.filter((m) => m.mood === mood);
  const hasExplicitAuto = msg.meme?.id === "auto";
  if (!hasExplicitAuto) {
    if (mood === "neutral" && energy !== "climax") return null;
    const gate = hashStr(`${seed}:meme-gate`) % 10;
    if (energy === "normal" && gate >= 6) return null;
    if (energy === "calm" && gate >= 5) return null;
  }

  const pool = moodCandidates.length > 0 ? moodCandidates : memeLibrary;
  const nonRepeat = pool.filter((m) => m.id !== prevMemeId);
  const chosenPool = nonRepeat.length > 0 ? nonRepeat : pool;
  const chosen = chosenPool[hashStr(`${seed}:meme-pick`) % chosenPool.length];

  const placement: Exclude<MemePlacement, "auto"> =
    energy === "climax" && hashStr(`${seed}:dual`) % 3 === 0
      ? "dual"
      : prevPlacement === "bottom"
        ? "top"
        : "bottom";

  const motionPool: FeaturedMemeMotion[] =
    energy === "climax"
      ? ["slam", "shake", "pulse"]
      : energy === "high"
        ? ["bounce", "wobble", "slam"]
        : ["bounce", "wobble", "spin-in"];

  const memeMotion = motionPool[hashStr(`${seed}:meme-motion`) % motionPool.length];

  return {
    id: chosen.id,
    src: chosen.src,
    caption: msg.meme?.caption,
    placement,
    motion: memeMotion,
    scale: msg.meme?.scale ?? 1,
  };
}

/**
 * Deterministic Viral Director: resolves exact timing, beat-groups, motions,
 * full-screen emotional VFX, and reaction memes for every message in a Strip Stage scene.
 */
export function directSceneMessages(
  scene: ChatScene,
  nextSceneStartTime: number,
  lyrics: LyricLine[],
  episodeSlug = "",
  memeLibrary: readonly MemeAsset[] = BUILTIN_MEME_PACK,
): { cues: DirectedMessageCue[]; groups: StripBeatGroup[] } {
  // Skip pure time-divider chrome in Strip Stage so every screen stays a punchy chat beat
  const sorted = [...scene.messages]
    .filter((m) => m.type !== "time-divider")
    .sort((a, b) => a.time - b.time);
  const cues: DirectedMessageCue[] = [];

  let prevMotion: FeaturedStripMotionPreset | null = null;
  let prevVfx: FeaturedStripVfxBackdrop | null = null;
  let prevPlacement: Exclude<MemePlacement, "auto"> | null = null;
  let prevMemeId: string | null = null;

  let autoGroupSeq = 0;
  let currentGroupId = "";
  let currentGroupCount = 0;
  let prevSenderId: string | undefined;
  let prevTime = -999;

  for (let i = 0; i < sorted.length; i++) {
    const msg = sorted[i];
    const nextMsg = sorted[i + 1];
    const maxEnd = nextMsg ? nextMsg.time : nextSceneStartTime;
    const rawEnd =
      msg.endTime !== undefined && msg.endTime > msg.time
        ? Math.min(msg.endTime, Math.max(msg.time + 0.35, maxEnd))
        : Math.max(msg.time + 0.45, Math.min(maxEnd, msg.time + 4.2));
    const endTime = Math.max(msg.time + 0.35, rawEnd);
    const durationSec = Math.max(0.35, endTime - msg.time);

    const text = getMessagePlainText(msg);
    const mood: MessageMood = msg.mood ?? inferMoodFromText(text);
    const lyricAtTime = findLyricNear(lyrics, msg.time);
    const isRejected = msg.type === "text" && Boolean(msg.rejected);
    const energy: MessageEnergy =
      msg.energy ?? inferEnergy(text, mood, lyricAtTime, isRejected);

    const seed = `${episodeSlug}:${scene.id}:${msg.id}:${i}`;
    const motion = pickMotionForMessage(
      msg,
      text,
      mood,
      energy,
      durationSec,
      prevMotion,
      seed,
    );
    const vfx = pickVfxForMessage(msg, mood, energy, prevVfx, seed);
    const meme = pickMemeForMessage(
      msg,
      mood,
      energy,
      motion,
      prevPlacement,
      prevMemeId,
      memeLibrary,
      seed,
    );

    const senderId = "senderId" in msg ? msg.senderId : undefined;
    const isSolo = SOLO_TAKEOVER_MOTIONS.has(motion) || energy === "climax";
    const gap = msg.time - prevTime;

    let groupId: string;
    if (msg.groupId && msg.groupId.trim()) {
      groupId = msg.groupId.trim();
      if (groupId !== currentGroupId) {
        currentGroupId = groupId;
        currentGroupCount = 1;
      } else {
        currentGroupCount += 1;
      }
    } else {
      const canAccumulate =
        i > 0 &&
        !isSolo &&
        prevMotion !== null &&
        !SOLO_TAKEOVER_MOTIONS.has(prevMotion) &&
        currentGroupCount < 2 &&
        senderId !== undefined &&
        senderId === prevSenderId &&
        gap <= 2.4 &&
        msg.type === "text";

      if (canAccumulate) {
        groupId = currentGroupId;
        currentGroupCount += 1;
      } else {
        autoGroupSeq += 1;
        groupId = `${scene.id}-g${autoGroupSeq}`;
        currentGroupId = groupId;
        currentGroupCount = 1;
      }
    }

    cues.push({
      message: msg,
      index: i,
      startTime: msg.time,
      endTime,
      durationSec,
      groupId,
      mood,
      energy,
      motion,
      vfx,
      meme,
    });

    prevMotion = motion;
    prevVfx = vfx === "none" ? prevVfx : vfx;
    if (meme) {
      prevPlacement = meme.placement === "dual" ? "top" : meme.placement;
      prevMemeId = meme.id;
    }
    prevSenderId = senderId;
    prevTime = msg.time;
  }

  // Build ordered StripBeatGroup list
  const groups: StripBeatGroup[] = [];
  for (const cue of cues) {
    const last = groups[groups.length - 1];
    if (last && last.groupId === cue.groupId) {
      last.cues.push(cue);
      last.endTime = Math.max(last.endTime, cue.endTime);
    } else {
      groups.push({
        groupId: cue.groupId,
        startTime: cue.startTime,
        endTime: cue.endTime,
        cues: [cue],
        isSoloTakeover: SOLO_TAKEOVER_MOTIONS.has(cue.motion),
      });
    }
  }

  // Extend each group's visual hold cleanly to the next group's startTime so there are zero dead black gaps
  for (let i = 0; i < groups.length; i++) {
    const nextStart = i + 1 < groups.length ? groups[i + 1].startTime : nextSceneStartTime;
    groups[i].endTime = Math.max(groups[i].endTime, nextStart);
  }

  return { cues, groups };
}
