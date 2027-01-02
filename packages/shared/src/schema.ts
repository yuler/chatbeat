export type ThemeMode = "light" | "dark";

export type StageMode = "phone" | "strip";

export type StripWallpaperPreset =
  | "default"
  | "midnight-wave"
  | "obsidian"
  | "warm-paper"
  | "custom";

export type MessageEnergy = "calm" | "normal" | "high" | "climax";

export type MessageMood =
  | "neutral"
  | "shock"
  | "angry"
  | "beg"
  | "speechless"
  | "sweet"
  | "smug"
  | "sad"
  | "gossip"
  | "crazy";

export type FeaturedStripMotionPreset =
  | "pop"
  | "clone-stack"
  | "stamp-pile"
  | "echo-trail"
  | "pan-scan"
  | "wipe-reveal"
  | "wave-ribbon"
  | "page-curl"
  | "whip-slide"
  | "diag-tilt"
  | "mirror-tile"
  | "rgb-scream";

export type StripMotionPreset = "auto" | FeaturedStripMotionPreset;

export type FeaturedStripVfxBackdrop =
  | "none"
  | "fire"
  | "hearts"
  | "speedlines"
  | "sparks"
  | "impact";

export type StripVfxBackdrop = "auto" | FeaturedStripVfxBackdrop;

export type MemePlacement = "auto" | "top" | "bottom" | "dual";

export type FeaturedMemeMotion =
  | "bounce"
  | "wobble"
  | "slam"
  | "spin-in"
  | "pulse"
  | "shake";

export type MemeMotion = "auto" | FeaturedMemeMotion;

export interface MessageMeme {
  /** Built-in or uploaded meme id, "auto" for Viral Director, or "none" to explicitly suppress */
  id?: string;
  /** Relative asset path under storage/, e.g. "memes/angry-fire.png" */
  src?: string;
  /** Optional bold caption printed under/over the meme sticker */
  caption?: string;
  placement?: MemePlacement;
  motion?: MemeMotion;
  /** Optional scale multiplier (0.5 - 1.8, defaults to 1) */
  scale?: number;
}

export interface MemeAsset {
  id: string;
  name: string;
  /** Path relative to storage/, e.g. "memes/beg-kneel.png" */
  src: string;
  mood: MessageMood;
  tags: string[];
  builtin?: boolean;
  createdAt?: string;
}

export type MemeSearchSource = "fabiaoqing" | "bing";

export interface MemeSearchResultItem {
  id: string;
  title: string;
  imageUrl: string;
  thumbUrl: string;
  source: MemeSearchSource;
}

export interface AudioVersionAddedEvent {
  type: "audio_version_added";
  projectSlug: string;
  episodeSlug: string;
  episodeTitle?: string;
  audioVersion: AudioVersion;
  activated: boolean;
  timestamp: string;
}

export type FeaturedSceneTransition =
  | "slide-left"
  | "notif-drop"
  | "snap-cut"
  | "slide-up";

export type SceneTransition =
  | "none"
  | "random"
  | FeaturedSceneTransition
  | "flip"
  | "zoom-in"
  | "slide-right"
  | "fade";

export type FeaturedCameraEffectType =
  | "zoom-punch"
  | "shake"
  | "twist"
  | "glitch";

export type CameraEffectType =
  | FeaturedCameraEffectType
  | "heartbeat"
  | "beat-pulse"
  | "flash";

export interface CameraEffect {
  id: string;
  type: CameraEffectType;
  /** Start time in seconds */
  startTime: number;
  /** Duration in seconds (defaults: zoom-punch 1.1s, twist 1.0s, shake 0.5s, glitch 0.5s) */
  durationSec?: number;
  /** Optional strength multiplier (0.2 - 2.0, defaults to 1) */
  intensity?: number;
  /** Optional horizontal focal point in percentage (0-100, defaults to 50) */
  focusX?: number;
  /** Optional vertical focal point in percentage (0-100, defaults to 48) */
  focusY?: number;
}

export type LyricIntensity = "normal" | "chorus" | "drop";

export type LyricAnimationStyle =
  | "slam"
  | "double"
  | "pop-word"
  | "kinetic-slide";

export type LyricStyle = "auto" | LyricAnimationStyle;

export interface Character {
  id: string;
  nickname: string;
  /** Optional relative asset path inside storage/characters/, e.g. "avatars/boss.png" */
  avatar?: string;
  /** Fallback avatar background color */
  avatarColor?: string;
  /** Fallback avatar text/emoji (1-2 chars) */
  avatarText?: string;
  /** Short character bio for creator / AI script writing reference (not rendered in video) */
  bio?: string;
  /** Optional default flag: treat this character as local phone owner ("我") */
  isSelf?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CharacterWithUsage extends Character {
  /** Project slugs currently linking this character */
  usedInProjects: string[];
  /** Episode references ("<projectSlug>/<episodeSlug>") currently referencing this character */
  usedInEpisodes: string[];
}

export interface Participant {
  id: string;
  /** Optional link to a global Character.id */
  characterId?: string;
  name: string;
  /** Optional per-episode display name override when linked to a project character */
  nameOverride?: string;
  /** Optional relative asset path inside episode folder, e.g. "assets/boss.png" */
  avatar?: string;
  /** Fallback avatar background color */
  avatarColor?: string;
  /** Fallback avatar text/emoji (1-2 chars) */
  avatarText?: string;
  /** True if this participant is the local phone owner (right green bubble) */
  isSelf?: boolean;
}

export interface BaseMessage {
  id: string;
  /** Timestamp in seconds when this event triggers */
  time: number;
  /** Optional end timestamp in seconds (drives pan-scan, wipe-reveal, and sustained VFX in Strip Stage) */
  endTime?: number;
  /** Optional beat-group ID to accumulate 1-3 consecutive messages in the same Strip Stage frame */
  groupId?: string;
  /** Declarative mood hint for Viral Director */
  mood?: MessageMood;
  /** Declarative vocal energy hint for Viral Director */
  energy?: MessageEnergy;
  /** Explicit Strip Stage motion preset (defaults to "auto") */
  motion?: StripMotionPreset;
  /** Explicit Strip Stage full-screen VFX backdrop (defaults to "auto") */
  vfx?: StripVfxBackdrop;
  /** Reaction meme / sticker companion for Strip Stage */
  meme?: MessageMeme;
}

export interface TextMessage extends BaseMessage {
  type: "text";
  senderId: string;
  text: string;
  /** Shows the red exclamation mark (!) next to self bubble + optional rejected notice */
  rejected?: boolean;
  rejectedNotice?: string;
}

export interface TimeDividerMessage extends BaseMessage {
  type: "time-divider";
  text: string;
}

export interface RecallMessage extends BaseMessage {
  type: "recall";
  /** If provided, hides the original message with this ID once recalled */
  targetMessageId?: string;
  text: string;
}

export interface ImageMessage extends BaseMessage {
  type: "image";
  senderId: string;
  /** Optional image file path relative to episode dir */
  src?: string;
  /** Built-in meme card fallback when no image file is provided */
  emojiSticker?: string;
  caption?: string;
  width?: number;
  height?: number;
}

export interface RedPacketMessage extends BaseMessage {
  type: "red-packet";
  senderId: string;
  title: string;
  subtitle?: string;
  opened?: boolean;
  amount?: string;
}

export interface TransferMessage extends BaseMessage {
  type: "transfer";
  senderId: string;
  amount: string;
  note?: string;
  accepted?: boolean;
}

export interface VoiceMessage extends BaseMessage {
  type: "voice";
  senderId: string;
  durationSec: number;
  /** Optional speech-to-text bubble shown underneath */
  transcript?: string;
  /** Delay in seconds after the voice bubble appears before transcript expands */
  transcriptDelaySec?: number;
}

export type ChatMessage =
  | TextMessage
  | TimeDividerMessage
  | RecallMessage
  | ImageMessage
  | RedPacketMessage
  | TransferMessage
  | VoiceMessage;

export interface TypingSpan {
  id: string;
  startTime: number;
  endTime: number;
  /** Defaults to "对方正在输入..." */
  label?: string;
}

export interface ChatScene {
  id: string;
  title: string;
  isGroup?: boolean;
  memberCount?: number;
  unreadCount?: number;
  statusTime?: string;
  battery?: number;
  /** Seconds from start of episode when this scene becomes active */
  startTime: number;
  transition?: SceneTransition;
  /** Deterministic seed used when transition is "random" (or omitted) */
  transitionSeed?: number;
  /** Optional per-scene stage mode override ("phone" | "strip") */
  stageMode?: StageMode;
  /** In strip mode, briefly show the WeChat top NavBar on the opening beat to introduce the contact */
  showIntroHeader?: boolean;
  /** Optional per-scene Strip Stage wallpaper preset */
  stripWallpaper?: StripWallpaperPreset;
  /** Optional custom wallpaper image path relative to storage/ */
  stripWallpaperSrc?: string;
  typingSpans?: TypingSpan[];
  messages: ChatMessage[];
}

export interface LyricPosition {
  /** Horizontal anchor in percentage of frame width (0-100, default 50) */
  x: number;
  /** Vertical anchor in percentage of frame height (0-100, default 78) */
  y: number;
}

export interface LyricLine {
  id: string;
  startTime: number;
  endTime: number;
  text: string;
  subtext?: string;
  intensity?: LyricIntensity;
  /** Kinetic lyric animation preset ("auto" picks deterministically by intensity) */
  style?: LyricStyle;
}

export interface MusicPromptConfig {
  /** Target tempo in BPM (e.g. 120) */
  bpm?: number;
  /** Short style label for UI display */
  style?: string;
  /** Ready-to-paste prompt for Google Flow Music (Lyria) */
  prompt: string;
  /** Optional custom/edited lyrics (with section tags & rhymes); falls back to 50% auto-sampled chat lyrics when omitted */
  lyrics?: string;
}

export interface AudioVersion {
  id: string;
  /** Monotonic version number (1, 2, 3...) for V1/V2/V3 auto-numbering */
  version: number;
  /** Editable display label, e.g. "V1" or "V1 · 洗脑说唱" */
  label: string;
  /** Relative path to audio file inside episode dir, e.g. "assets/music-v1-a1b2c3.mp3" */
  src: string;
  /** Original uploaded filename */
  filename?: string;
  /** Style label captured from musicPrompt when uploaded */
  style?: string;
  /** BPM captured from musicPrompt when uploaded */
  bpm?: number;
  /** Optional creator note */
  note?: string;
  /** Actual audio duration in seconds (for reference) */
  durationSec?: number;
  createdAt: string;
}

export interface EpisodeScript {
  slug: string;
  title: string;
  theme: ThemeMode;
  /** Stage rendering mode: "phone" (full iPhone WeChat UI) or "strip" (viral cropped cinema strip stage) */
  stageMode?: StageMode;
  /** Whether to show floating LyricOverlay in Strip Stage (defaults to false — Bubble-as-Lyric) */
  showLyricsInStrip?: boolean;
  /** Default Strip Stage chat-strip wallpaper preset */
  stripWallpaper?: StripWallpaperPreset;
  /** Optional custom wallpaper path relative to storage/ */
  stripWallpaperSrc?: string;
  fps: number;
  width: number;
  height: number;
  durationSec: number;
  /** Relative path to active audio file inside episode dir, e.g. "assets/music-v1.mp3" */
  audio?: string;
  /** Uploaded audio track versions (V1, V2, V3...) for auditioning & switching */
  audioVersions?: AudioVersion[];
  /** Currently active AudioVersion.id (undefined when "无配乐") */
  activeAudioVersionId?: string;
  /** Enable WeChat send/receive ding-dong SFX overlay */
  soundEffects?: boolean;
  /** Optional Google Flow Music generation prompt & tempo metadata */
  musicPrompt?: MusicPromptConfig;
  participants: Record<string, Participant>;
  scenes: ChatScene[];
  /** Timed camera/screen effects (shake, zoom-punch, heartbeat, flash, glitch, beat-pulse) */
  effects?: CameraEffect[];
  /** Optional subtitle overlay anchor position (defaults to { x: 50, y: 78 }) */
  lyricPosition?: LyricPosition;
  lyrics: LyricLine[];
}

export interface TimelineTarget {
  kind: "scene" | "message" | "lyric-start" | "lyric-end";
  id: string;
  sceneId?: string;
  label: string;
  time: number;
}

export interface ProjectMeta {
  slug: string;
  name: string;
  description?: string;
  /** Default WeChat chat UI theme for this project (defaults to "light") */
  wechatTheme?: ThemeMode;
  /** Global character IDs linked to this project */
  characterIds?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface EpisodeSummary {
  slug: string;
  title: string;
  theme: ThemeMode;
  durationSec: number;
  sceneCount: number;
  updatedAt?: string;
}

export interface ProjectWithEpisodes extends ProjectMeta {
  episodes: EpisodeSummary[];
  characterCount?: number;
}
