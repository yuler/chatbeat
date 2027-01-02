import {
  BUILTIN_MEME_PACK,
  DEFAULT_EFFECT_DURATIONS,
  DEFAULT_LYRIC_POSITION,
  directSceneMessages,
  FEATURED_CAMERA_EFFECTS,
  FEATURED_LYRIC_STYLES,
  FEATURED_SCENE_TRANSITIONS,
  FEATURED_STRIP_MOTIONS,
  FEATURED_STRIP_VFX,
  formatSec,
  getEffectDurationSec,
  getNextTransitionSeed,
  getSortedScenes,
  normalizeCameraEffectType,
  resolveLyricStyles,
  resolveParticipants,
  resolveSceneTransitions,
  type CameraEffectType,
  type CharacterWithUsage,
  type ChatMessage,
  type DirectedMessageCue,
  type EpisodeScript,
  type FeaturedCameraEffectType,
  type FeaturedStripMotionPreset,
  type FeaturedStripVfxBackdrop,
  type LyricAnimationStyle,
  type LyricPosition,
  type LyricStyle,
  type MemeAsset,
  type Participant,
  type ResolvedSceneTransition,
  type SceneTransition,
  type StageMode,
  type StripMotionPreset,
  type StripVfxBackdrop,
  type StripWallpaperPreset,
  type ThemeMode,
} from "@chatbeat/shared";
import { Player, type CallbackListener, type PlayerRef } from "@remotion/player";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Code2,
  Download,
  Film,
  ImagePlus,
  Info,
  ListVideo,
  LocateFixed,
  Moon,
  Music,
  Pause,
  Play,
  Shuffle,
  Smartphone,
  Sparkles,
  Sun,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { EpisodeCharactersPanel } from "@/components/EpisodeCharactersPanel";
import { ExportVideoDialog } from "@/components/ExportVideoDialog";
import { MemeLibraryDialog } from "@/components/MemeLibraryDialog";
import {
  GoogleFlowMusicLogo,
  MusicPromptPanel,
} from "@/components/MusicPromptPanel";
import {
  IPHONE_FRAME_OPTIONS,
  IPhoneProFrame,
  type IPhoneFrameVariant,
} from "@/components/IPhoneProFrame";
import { SidebarToggleButton } from "@/components/SidebarToggleButton";
import { StudioThemeToggle } from "@/components/StudioThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ShortcutKbd } from "@/components/ui/kbd";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useHotkeys } from "@/hooks/useHotkeys";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { api } from "@/lib/api";
import { type EpisodeTabId, withShortcutTitle } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { ChatBeatComposition } from "@/remotion/ChatBeatComposition";

type CueFilter = "all" | "message" | "effect" | "lyric";

const STRIP_MOTION_LABELS: Record<StripMotionPreset, string> = {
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

const STRIP_VFX_LABELS: Record<StripVfxBackdrop, string> = {
  auto: "自动",
  none: "黑底",
  fire: "红火焰",
  hearts: "粉爱心",
  speedlines: "速度线",
  sparks: "电火花",
  impact: "冲击线",
};

const STRIP_WALLPAPER_OPTIONS: ReadonlyArray<{
  value: StripWallpaperPreset;
  label: string;
}> = [
  { value: "default", label: "默认微信" },
  { value: "midnight-wave", label: "深海波纹" },
  { value: "obsidian", label: "暗黑曜石" },
  { value: "warm-paper", label: "暖白纸感" },
];

const CUE_FILTER_OPTIONS: ReadonlyArray<{ value: CueFilter; label: string }> = [
  { value: "all", label: "全部事件" },
  { value: "message", label: "仅气泡消息" },
  { value: "effect", label: "仅镜头特效" },
  { value: "lyric", label: "仅内心歌词" },
];

const PLAYBACK_RATE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "0.5", label: "0.5x" },
  { value: "0.75", label: "0.75x" },
  { value: "1", label: "1x" },
  { value: "1.25", label: "1.25x" },
  { value: "1.5", label: "1.5x" },
  { value: "2", label: "2x" },
];

interface CueItem {
  key: string;
  kind: "scene" | "message" | "effect" | "lyric";
  sceneId?: string;
  senderId?: string;
  targetId: string;
  label: string;
  time: number;
}

function resolveParticipantAvatarSrc(
  participant: Participant | undefined,
  episodeBaseUrl: string,
): string | null {
  if (!participant?.avatar) return null;
  const raw = participant.avatar;
  if (
    raw.startsWith("http") ||
    raw.startsWith("/") ||
    raw.startsWith("data:") ||
    raw.startsWith("blob:")
  ) {
    return raw;
  }
  return `${episodeBaseUrl}/${raw}`;
}

const PHONE_FRAME_STORAGE_KEY = "chatbeat.phone-frame";

function readSavedPhoneFrame(): IPhoneFrameVariant | null {
  try {
    const raw = localStorage.getItem(PHONE_FRAME_STORAGE_KEY);
    if (raw && IPHONE_FRAME_OPTIONS.some((opt) => opt.id === raw)) {
      return raw as IPhoneFrameVariant;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

const EFFECT_LABELS: Record<CameraEffectType, string> = {
  "zoom-punch": "聚焦推镜",
  shake: "短促晃动",
  twist: "戏剧反转",
  glitch: "瞬时故障",
  heartbeat: "聚焦推镜",
  "beat-pulse": "短促晃动",
  flash: "短促晃动",
};

const TRANSITION_LABELS: Record<SceneTransition, string> = {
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

const LYRIC_STYLE_LABELS: Record<LyricStyle, string> = {
  auto: "自动",
  slam: "重击闪入",
  double: "双压 ×2",
  "pop-word": "逐词快闪",
  "kinetic-slide": "斜切滑入",
};

function summarizeMessage(msg: ChatMessage): string {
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

function buildCueList(script: EpisodeScript, filter: CueFilter): CueItem[] {
  const items: CueItem[] = [];

  if (filter === "all" || filter === "message") {
    for (const scene of script.scenes) {
      if (filter === "all") {
        items.push({
          key: `scene:${scene.id}`,
          kind: "scene",
          sceneId: scene.id,
          targetId: scene.id,
          label: `切页 -> ${scene.title}`,
          time: scene.startTime,
        });
      }
      for (const msg of scene.messages) {
        items.push({
          key: `msg:${scene.id}:${msg.id}`,
          kind: "message",
          sceneId: scene.id,
          senderId: "senderId" in msg ? msg.senderId : undefined,
          targetId: msg.id,
          label: summarizeMessage(msg),
          time: msg.time,
        });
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
      items.push({
        key: `lyric:${lyric.id}`,
        kind: "lyric",
        targetId: lyric.id,
        label: `${lyric.intensity === "chorus" || lyric.intensity === "drop" ? "🔥 " : ""}${lyric.text}`,
        time: lyric.startTime,
      });
    }
  }

  return items.sort((a, b) => a.time - b.time);
}

export function EpisodeWorkspacePage() {
  const { projectSlug, episodeSlug } = useParams<{
    projectSlug: string;
    episodeSlug: string;
  }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { projects, studioTheme, refreshProjects, openCreateEpisode } =
    useWorkspaceContext();

  const playerRef = useRef<PlayerRef>(null);
  const cueListRef = useRef<HTMLDivElement>(null);
  const cueItemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastSavedRef = useRef<{ key: string; json: string } | null>(null);
  const auditionSpaceHandlerRef = useRef<(() => boolean) | null>(null);

  const [script, setScript] = useState<EpisodeScript | null>(null);
  const [allCharacters, setAllCharacters] = useState<CharacterWithUsage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [jsonDraft, setJsonDraft] = useState<string>("");
  const [tab, setTab] = useState<EpisodeTabId>(() => {
    const requested = searchParams.get("tab");
    if (
      requested === "timeline" ||
      requested === "music-prompt" ||
      requested === "characters" ||
      requested === "json"
    ) {
      return requested;
    }
    return "timeline";
  });

  useEffect(() => {
    const requested = searchParams.get("tab");
    if (
      requested === "timeline" ||
      requested === "music-prompt" ||
      requested === "characters" ||
      requested === "json"
    ) {
      setTab(requested);
    }
  }, [searchParams]);

  const handleSelectTab = useCallback(
    (nextTab: EpisodeTabId) => {
      setTab(nextTab);
      if (searchParams.get("tab") !== nextTab) {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.set("tab", nextTab);
            return next;
          },
          { replace: true },
        );
      }
    },
    [searchParams, setSearchParams],
  );
  const [cueFilter, setCueFilter] = useState<CueFilter>("all");
  const [statusText, setStatusText] = useState<string>("");
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [memeDialogOpen, setMemeDialogOpen] = useState(false);
  const [memes, setMemes] = useState<MemeAsset[]>(() => [...BUILTIN_MEME_PACK]);

  useEffect(() => {
    let active = true;
    api.memes
      .list()
      .then((list) => {
        if (active && list.length > 0) {
          setMemes(list);
        }
      })
      .catch(() => {
        // Fallback to BUILTIN_MEME_PACK
      });
    return () => {
      active = false;
    };
  }, []);
  const [selectedFrame, setSelectedFrame] = useState<IPhoneFrameVariant | null>(
    () => readSavedPhoneFrame(),
  );
  const phoneViewportRef = useRef<HTMLDivElement | null>(null);
  const [isDraggingLyric, setIsDraggingLyric] = useState(false);
  const [lyricSnapGuides, setLyricSnapGuides] = useState<{
    xCenter: boolean;
    yDefault: boolean;
  }>({ xCenter: false, yDefault: false });
  const lyricDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const activeFrame: IPhoneFrameVariant =
    selectedFrame ?? (studioTheme === "light" ? "natural" : "black");
  const activeFrameOption =
    IPHONE_FRAME_OPTIONS.find((opt) => opt.id === activeFrame) ??
    IPHONE_FRAME_OPTIONS[0];

  const handleSelectFrame = (variant: IPhoneFrameVariant) => {
    setSelectedFrame(variant);
    try {
      localStorage.setItem(PHONE_FRAME_STORAGE_KEY, variant);
    } catch {
      // ignore storage errors
    }
  };

  // Playback state synced from Remotion Player
  const [currentFrame, setCurrentFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [autoFollow, setAutoFollow] = useState(true);

  const activeProject = useMemo(
    () => projects.find((p) => p.slug === projectSlug) ?? null,
    [projects, projectSlug],
  );

  const [wechatTheme, setWechatTheme] = useState<ThemeMode>(
    () => activeProject?.wechatTheme ?? "light",
  );

  useEffect(() => {
    setWechatTheme(activeProject?.wechatTheme ?? "light");
  }, [activeProject?.slug, activeProject?.wechatTheme]);

  const loadAllCharacters = useCallback(async () => {
    try {
      const list = await api.characters.list();
      setAllCharacters(list);
    } catch {
      setAllCharacters([]);
    }
  }, []);

  useEffect(() => {
    void loadAllCharacters();
  }, [loadAllCharacters]);

  const projectCharacters = useMemo(() => {
    const linkedIds = activeProject?.characterIds ?? [];
    if (linkedIds.length === 0) return [];
    const byId = new Map(allCharacters.map((c) => [c.id, c]));
    return linkedIds
      .map((id) => byId.get(id))
      .filter((c): c is CharacterWithUsage => Boolean(c));
  }, [activeProject, allCharacters]);

  useEffect(() => {
    if (!projectSlug || !episodeSlug) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setCurrentFrame(0);
    setIsPlaying(false);
    setAutoFollow(true);

    api.episodes
      .getScript(projectSlug, episodeSlug)
      .then((data) => {
        if (cancelled) return;
        lastSavedRef.current = {
          key: `${projectSlug}/${episodeSlug}`,
          json: JSON.stringify(data),
        };
        setScript(data);
        setJsonDraft(JSON.stringify(data, null, 2));
        setStatusText("");
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [projectSlug, episodeSlug]);

  // Attach listeners to Remotion Player once script is loaded and Player is mounted
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !script) return;

    const onFrameUpdate: CallbackListener<"frameupdate"> = (e) => {
      setCurrentFrame(e.detail.frame);
    };
    const onSeeked: CallbackListener<"seeked"> = (e) => {
      setCurrentFrame(e.detail.frame);
    };
    const onPlay: CallbackListener<"play"> = () => {
      setIsPlaying(true);
    };
    const onPause: CallbackListener<"pause"> = () => {
      setIsPlaying(false);
    };
    const onEnded: CallbackListener<"ended"> = () => {
      setIsPlaying(false);
    };
    const onMuteChange: CallbackListener<"mutechange"> = (e) => {
      setIsMuted(e.detail.isMuted);
    };

    player.addEventListener("frameupdate", onFrameUpdate);
    player.addEventListener("seeked", onSeeked);
    player.addEventListener("play", onPlay);
    player.addEventListener("pause", onPause);
    player.addEventListener("ended", onEnded);
    player.addEventListener("mutechange", onMuteChange);

    setIsPlaying(player.isPlaying());
    setIsMuted(player.isMuted());
    setCurrentFrame(player.getCurrentFrame());

    return () => {
      player.removeEventListener("frameupdate", onFrameUpdate);
      player.removeEventListener("seeked", onSeeked);
      player.removeEventListener("play", onPlay);
      player.removeEventListener("pause", onPause);
      player.removeEventListener("ended", onEnded);
      player.removeEventListener("mutechange", onMuteChange);
    };
  }, [script, projectSlug, episodeSlug]);

  const cues = useMemo(
    () => (script ? buildCueList(script, cueFilter) : []),
    [script, cueFilter],
  );

  const resolvedParticipants = useMemo(
    () =>
      script
        ? resolveParticipants(script.participants, allCharacters, "")
        : {},
    [script, allCharacters],
  );

  const episodeBaseUrl = "";

  const fps = script?.fps || 30;
  const currentTimeSec = currentFrame / fps;

  // Determine the currently active cue matching video playback time
  const activePlaybackCueIdx = useMemo(() => {
    if (cues.length === 0) return -1;
    let active = -1;
    for (let i = 0; i < cues.length; i += 1) {
      if (cues[i].time <= currentTimeSec + 0.05) {
        active = i;
      } else {
        break;
      }
    }
    return active;
  }, [cues, currentTimeSec]);

  const scrollCueToCenter = useCallback((cueKey: string) => {
    const container = cueListRef.current;
    const itemEl = cueItemRefs.current.get(cueKey);
    if (!container || !itemEl) return;

    const containerRect = container.getBoundingClientRect();
    const itemRect = itemEl.getBoundingClientRect();
    const itemCenterOffset =
      itemRect.top - containerRect.top + container.scrollTop + itemRect.height / 2;
    const targetScrollTop = Math.max(0, itemCenterOffset - container.clientHeight / 2);

    container.scrollTo({
      top: targetScrollTop,
      behavior: "smooth",
    });
  }, []);

  // Auto-scroll right timeline when active cue changes
  const highlightedCueKey =
    activePlaybackCueIdx >= 0 ? cues[activePlaybackCueIdx]?.key ?? null : null;

  useEffect(() => {
    if (tab !== "timeline" || !highlightedCueKey || !autoFollow) return;
    scrollCueToCenter(highlightedCueKey);
  }, [tab, highlightedCueKey, autoFollow, scrollCueToCenter]);

  const resolvedTransitions = useMemo(() => {
    if (!script) return {} as Record<string, ResolvedSceneTransition>;
    return resolveSceneTransitions(script.scenes, script.slug);
  }, [script]);

  const resolvedLyricStyles = useMemo(() => {
    if (!script) return {} as Record<string, LyricAnimationStyle>;
    return resolveLyricStyles(script.lyrics, script.slug);
  }, [script]);

  const directedMessageMap = useMemo(() => {
    const map: Record<string, DirectedMessageCue> = {};
    if (!script) return map;
    const sorted = getSortedScenes(script);
    for (let i = 0; i < sorted.length; i++) {
      const sc = sorted[i];
      const nextStart =
        i + 1 < sorted.length ? sorted[i + 1].startTime : script.durationSec;
      const { cues: directedCues } = directSceneMessages(
        sc,
        nextStart,
        script.lyrics ?? [],
        script.slug,
        memes,
      );
      for (const dc of directedCues) {
        map[`${sc.id}:${dc.message.id}`] = dc;
      }
    }
    return map;
  }, [script, memes]);

  const activeStageMode: StageMode = script?.stageMode ?? "phone";

  const handleChangeStageMode = useCallback((nextMode: StageMode) => {
    setScript((prev) => {
      if (!prev) return prev;
      const next: EpisodeScript = {
        ...prev,
        stageMode: nextMode,
      };
      setJsonDraft(JSON.stringify(next, null, 2));
      return next;
    });
    setStatusText(
      nextMode === "strip"
        ? "已切换：爆款切片舞台（气泡即歌词）"
        : "已切换：全屏原生微信舞台",
    );
  }, []);

  const handleChangeStripWallpaper = useCallback(
    (nextWallpaper: StripWallpaperPreset) => {
      setScript((prev) => {
        if (!prev) return prev;
        const next: EpisodeScript = {
          ...prev,
          stripWallpaper: nextWallpaper,
        };
        setJsonDraft(JSON.stringify(next, null, 2));
        return next;
      });
      const label =
        STRIP_WALLPAPER_OPTIONS.find((o) => o.value === nextWallpaper)?.label ??
        nextWallpaper;
      setStatusText(`切片壁纸已改为：${label}`);
    },
    [],
  );

  const handleUpdateMessageStripConfig = useCallback(
    (
      sceneId: string,
      messageId: string,
      patch: Partial<Pick<ChatMessage, "motion" | "vfx" | "meme">>,
      notice: string,
    ) => {
      setScript((prev) => {
        if (!prev) return prev;
        const next: EpisodeScript = {
          ...prev,
          scenes: prev.scenes.map((sc) =>
            sc.id === sceneId
              ? {
                  ...sc,
                  messages: sc.messages.map((m) =>
                    m.id === messageId ? { ...m, ...patch } : m,
                  ),
                }
              : sc,
          ),
        };
        setJsonDraft(JSON.stringify(next, null, 2));
        return next;
      });
      setStatusText(notice);
    },
    [],
  );

  const firstSceneId = useMemo(() => {
    if (!script || script.scenes.length === 0) return null;
    return getSortedScenes(script)[0]?.id ?? null;
  }, [script]);

  const handleChangeSceneTransition = useCallback(
    (sceneId: string, nextTransition: SceneTransition) => {
      setScript((prev) => {
        if (!prev) return prev;
        const next: EpisodeScript = {
          ...prev,
          scenes: prev.scenes.map((s) =>
            s.id === sceneId
              ? {
                  ...s,
                  transition: nextTransition,
                  ...(nextTransition === "random"
                    ? {}
                    : { transitionSeed: undefined }),
                }
              : s,
          ),
        };
        setJsonDraft(JSON.stringify(next, null, 2));
        return next;
      });
      setStatusText(`切换风格已改为：${TRANSITION_LABELS[nextTransition]}`);
    },
    [],
  );

  const handleRerollSceneTransition = useCallback((sceneId: string) => {
    setScript((prev) => {
      if (!prev) return prev;
      const nextSeed = getNextTransitionSeed(prev.scenes, sceneId, prev.slug);
      const next: EpisodeScript = {
        ...prev,
        scenes: prev.scenes.map((s) =>
          s.id === sceneId
            ? { ...s, transition: "random" as const, transitionSeed: nextSeed }
            : s,
        ),
      };
      const resolved = resolveSceneTransitions(next.scenes, next.slug)[sceneId];
      setStatusText(`已重新随机：${TRANSITION_LABELS[resolved]}`);
      setJsonDraft(JSON.stringify(next, null, 2));
      return next;
    });
  }, []);

  const handleChangeEffectType = useCallback(
    (effectId: string, nextType: FeaturedCameraEffectType) => {
      setScript((prev) => {
        if (!prev || !prev.effects) return prev;
        const next: EpisodeScript = {
          ...prev,
          effects: prev.effects.map((ef) =>
            ef.id === effectId
              ? {
                  ...ef,
                  type: nextType,
                  durationSec: DEFAULT_EFFECT_DURATIONS[nextType],
                }
              : ef,
          ),
        };
        setJsonDraft(JSON.stringify(next, null, 2));
        return next;
      });
      setStatusText(`特效已改为：${EFFECT_LABELS[nextType]}`);
    },
    [],
  );

  const lyricPosition: LyricPosition = script?.lyricPosition ?? DEFAULT_LYRIC_POSITION;
  const isCustomLyricPosition =
    Math.abs(lyricPosition.x - DEFAULT_LYRIC_POSITION.x) > 0.1 ||
    Math.abs(lyricPosition.y - DEFAULT_LYRIC_POSITION.y) > 0.1;

  const updateLyricPosition = useCallback((nextPos: LyricPosition | undefined) => {
    setScript((prev) => {
      if (!prev) return prev;
      const next: EpisodeScript = {
        ...prev,
        lyricPosition: nextPos,
      };
      setJsonDraft(JSON.stringify(next, null, 2));
      return next;
    });
  }, []);

  const handleLyricPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      lyricDragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: lyricPosition.x,
        originY: lyricPosition.y,
      };
      setIsDraggingLyric(true);
    },
    [lyricPosition.x, lyricPosition.y],
  );

  const handleLyricPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = lyricDragRef.current;
      const viewport = phoneViewportRef.current;
      if (!drag || !viewport || e.pointerId !== drag.pointerId) return;
      e.stopPropagation();

      const rect = viewport.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;

      let nextX = Math.max(18, Math.min(82, drag.originX + dxPct));
      let nextY = Math.max(18, Math.min(84, drag.originY + dyPct));

      const snapX = Math.abs(nextX - DEFAULT_LYRIC_POSITION.x) <= 2.5;
      const snapY = Math.abs(nextY - DEFAULT_LYRIC_POSITION.y) <= 2.0;
      if (snapX) nextX = DEFAULT_LYRIC_POSITION.x;
      if (snapY) nextY = DEFAULT_LYRIC_POSITION.y;

      setLyricSnapGuides({ xCenter: snapX, yDefault: snapY });
      updateLyricPosition({
        x: Math.round(nextX * 10) / 10,
        y: Math.round(nextY * 10) / 10,
      });
    },
    [updateLyricPosition],
  );

  const handleLyricPointerEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = lyricDragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      lyricDragRef.current = null;
      setIsDraggingLyric(false);
      setLyricSnapGuides({ xCenter: false, yDefault: false });
      setStatusText(
        `字幕位置已更新 (${Math.round(lyricPosition.x)}%, ${Math.round(lyricPosition.y)}%)`,
      );
    },
    [lyricPosition.x, lyricPosition.y],
  );

  const handleResetLyricPosition = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation();
      updateLyricPosition(undefined);
      setStatusText("字幕位置已复位到默认位置");
    },
    [updateLyricPosition],
  );

  const handleChangeLyricStyle = useCallback(
    (lyricId: string, nextStyle: LyricStyle) => {
      setScript((prev) => {
        if (!prev) return prev;
        const next: EpisodeScript = {
          ...prev,
          lyrics: prev.lyrics.map((l) =>
            l.id === lyricId
              ? {
                  ...l,
                  style: nextStyle === "auto" ? undefined : nextStyle,
                }
              : l,
          ),
        };
        setJsonDraft(JSON.stringify(next, null, 2));
        return next;
      });
      setStatusText(`歌词动效已改为：${LYRIC_STYLE_LABELS[nextStyle]}`);
    },
    [],
  );

  const handleSaveToDisk = useCallback(async () => {
    if (!script || !projectSlug || !episodeSlug) return;
    const payload: EpisodeScript = { ...script, theme: wechatTheme };
    try {
      await api.episodes.saveScript(projectSlug, episodeSlug, payload);
      lastSavedRef.current = {
        key: `${projectSlug}/${episodeSlug}`,
        json: JSON.stringify(payload),
      };
      void refreshProjects();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setStatusText(`保存失败: ${message}`);
      throw err;
    }
  }, [episodeSlug, projectSlug, refreshProjects, script, wechatTheme]);

  const handlePersistScript = useCallback(
    async (next: EpisodeScript, statusMsg?: string) => {
      setScript(next);
      setJsonDraft(JSON.stringify(next, null, 2));
      if (!projectSlug || !episodeSlug) return;
      const payload: EpisodeScript = { ...next, theme: wechatTheme };
      try {
        await api.episodes.saveScript(projectSlug, episodeSlug, payload);
        lastSavedRef.current = {
          key: `${projectSlug}/${episodeSlug}`,
          json: JSON.stringify(next),
        };
        if (statusMsg) {
          setStatusText(statusMsg);
        }
        void refreshProjects();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setStatusText(`保存失败: ${message}`);
        throw err;
      }
    },
    [episodeSlug, projectSlug, refreshProjects, wechatTheme],
  );

  const handlePauseVideo = useCallback(() => {
    const player = playerRef.current;
    if (player && player.isPlaying()) {
      player.pause();
    }
  }, []);

  // Debounced auto-save when script is edited in UI
  useEffect(() => {
    if (!script || !projectSlug || !episodeSlug) return;
    const epKey = `${projectSlug}/${episodeSlug}`;
    if (lastSavedRef.current?.key !== epKey) return;
    const serialized = JSON.stringify(script);
    if (serialized === lastSavedRef.current.json) return;

    let clearStatusTimer: number | undefined;
    const timer = window.setTimeout(() => {
      void api.episodes
        .saveScript(projectSlug, episodeSlug, script)
        .then(() => {
          lastSavedRef.current = { key: epKey, json: serialized };
          setStatusText("已自动保存");
          void refreshProjects();
          clearStatusTimer = window.setTimeout(() => {
            setStatusText((prev) => (prev === "已自动保存" ? "" : prev));
          }, 1800);
        })
        .catch((err) => {
          const message = err instanceof Error ? err.message : String(err);
          setStatusText(`自动保存失败: ${message}`);
        });
    }, 600);

    return () => {
      window.clearTimeout(timer);
      if (clearStatusTimer !== undefined) {
        window.clearTimeout(clearStatusTimer);
      }
    };
  }, [script, projectSlug, episodeSlug, refreshProjects]);

  const handleApplyJsonDraft = () => {
    try {
      const parsed = JSON.parse(jsonDraft) as EpisodeScript;
      setScript(parsed);
      setStatusText("已应用 JSON 修改到预览");
    } catch (err) {
      setStatusText(`JSON 语法错误: ${String(err)}`);
    }
  };

  const toggleWechatTheme = () => {
    if (!projectSlug) return;
    const nextTheme: ThemeMode = wechatTheme === "light" ? "dark" : "light";
    setWechatTheme(nextTheme);
    if (script) {
      const nextScript: EpisodeScript = {
        ...script,
        theme: nextTheme,
      };
      setScript(nextScript);
      setJsonDraft(JSON.stringify(nextScript, null, 2));
    }
    void api.projects
      .update(projectSlug, { wechatTheme: nextTheme })
      .then(() => refreshProjects())
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        setStatusText(`切换微信主题失败: ${message}`);
      });
  };

  const toggleSfx = () => {
    if (!script) return;
    const next: EpisodeScript = {
      ...script,
      soundEffects: !script.soundEffects,
    };
    setScript(next);
    setJsonDraft(JSON.stringify(next, null, 2));
  };

  const seekToSec = (sec: number) => {
    if (!script) return;
    const targetFrame = Math.max(0, Math.round(sec * (script.fps || 30)));
    playerRef.current?.seekTo(targetFrame);
    setCurrentFrame(targetFrame);
  };

  const togglePlayPause = () => {
    const player = playerRef.current;
    if (!player) return;
    if (player.isPlaying()) {
      player.pause();
    } else {
      setAutoFollow(true);
      player.play();
    }
  };

  const toggleMute = () => {
    const player = playerRef.current;
    if (!player) return;
    if (player.isMuted()) {
      player.unmute();
      setIsMuted(false);
    } else {
      player.mute();
      setIsMuted(true);
    }
  };

  const seekToFrameClamped = (targetFrame: number) => {
    if (!script) return;
    const totalFrames = Math.max(1, Math.round(script.durationSec * (script.fps || 30)));
    const clamped = Math.max(0, Math.min(totalFrames - 1, Math.round(targetFrame)));
    playerRef.current?.seekTo(clamped);
    setCurrentFrame(clamped);
  };

  const seekBySec = (deltaSec: number) => {
    if (!script) return;
    const curFrame = playerRef.current?.getCurrentFrame() ?? currentFrame;
    seekToFrameClamped(curFrame + Math.round(deltaSec * (script.fps || 30)));
  };

  const stepFrame = (deltaFrame: -1 | 1) => {
    if (!script) return;
    const player = playerRef.current;
    if (player?.isPlaying()) {
      player.pause();
    }
    const curFrame = player?.getCurrentFrame() ?? currentFrame;
    seekToFrameClamped(curFrame + deltaFrame);
  };

  const jumpCue = (delta: -1 | 1) => {
    if (!script || cues.length === 0) return;
    let targetIdx: number;
    if (delta > 0) {
      targetIdx =
        activePlaybackCueIdx < 0
          ? 0
          : Math.min(cues.length - 1, activePlaybackCueIdx + 1);
    } else {
      targetIdx =
        activePlaybackCueIdx <= 0 ? 0 : activePlaybackCueIdx - 1;
    }
    const targetCue = cues[targetIdx];
    if (!targetCue) return;
    setAutoFollow(true);
    seekToSec(targetCue.time);
    if (tab === "timeline") {
      scrollCueToCenter(targetCue.key);
    }
  };

  const stepPlaybackRate = (delta: -1 | 1) => {
    const rates = PLAYBACK_RATE_OPTIONS.map((o) => Number(o.value));
    const curIdx = rates.findIndex((r) => Math.abs(r - playbackRate) < 0.001);
    const baseIdx = curIdx >= 0 ? curIdx : rates.indexOf(1);
    const nextIdx = Math.max(0, Math.min(rates.length - 1, baseIdx + delta));
    const nextRate = rates[nextIdx];
    if (nextRate !== undefined && nextRate !== playbackRate) {
      setPlaybackRate(nextRate);
      setStatusText(`播放倍速：${nextRate}x`);
    }
  };

  const cyclePhoneFrame = () => {
    const curIdx = IPHONE_FRAME_OPTIONS.findIndex((o) => o.id === activeFrame);
    const nextOpt =
      IPHONE_FRAME_OPTIONS[(curIdx + 1) % IPHONE_FRAME_OPTIONS.length];
    if (nextOpt) {
      handleSelectFrame(nextOpt.id);
      setStatusText(`手机边框：${nextOpt.label}`);
    }
  };

  const workspaceHotkeysEnabled = Boolean(!loading && !loadError && script);

  useHotkeys(
    [
      {
        key: " ",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => {
          if (tab === "music-prompt" && auditionSpaceHandlerRef.current?.()) {
            return;
          }
          togglePlayPause();
        },
      },
      {
        key: "ArrowLeft",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => seekBySec(-1),
      },
      {
        key: "ArrowRight",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => seekBySec(1),
      },
      {
        key: "ArrowLeft",
        noModifiers: true,
        shift: true,
        preventDefault: true,
        handler: () => seekBySec(-5),
      },
      {
        key: "ArrowRight",
        noModifiers: true,
        shift: true,
        preventDefault: true,
        handler: () => seekBySec(5),
      },
      {
        code: "Comma",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => stepFrame(-1),
      },
      {
        code: "Period",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => stepFrame(1),
      },
      {
        key: "k",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => jumpCue(-1),
      },
      {
        key: "j",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => jumpCue(1),
      },
      {
        code: "Digit0",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => seekToFrameClamped(0),
      },
      {
        code: "Minus",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => stepPlaybackRate(-1),
      },
      {
        code: "Equal",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => stepPlaybackRate(1),
      },
      {
        key: "m",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => toggleMute(),
      },
      {
        key: "s",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => toggleSfx(),
      },
      {
        key: "t",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => toggleWechatTheme(),
      },
      {
        key: "v",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => cyclePhoneFrame(),
      },
      {
        key: "r",
        noModifiers: true,
        shift: true,
        preventDefault: true,
        enabled: isCustomLyricPosition,
        handler: () => handleResetLyricPosition(),
      },
      {
        key: "e",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => setExportDialogOpen(true),
      },
      {
        key: "n",
        noModifiers: true,
        shift: true,
        preventDefault: true,
        enabled: Boolean(activeProject),
        handler: () => {
          if (activeProject) openCreateEpisode(activeProject);
        },
      },
      // Timeline tab shortcuts
      ...(["all", "message", "effect", "lyric"] as const).map(
        (filterVal, idx) => ({
          code: `Digit${idx + 1}`,
          noModifiers: true,
          shift: false,
          preventDefault: true,
          enabled: tab === "timeline",
          handler: () => setCueFilter(filterVal),
        }),
      ),
      {
        key: "f",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        enabled: tab === "timeline",
        handler: () => {
          setAutoFollow(true);
          if (activePlaybackCueIdx >= 0 && cues[activePlaybackCueIdx]) {
            scrollCueToCenter(cues[activePlaybackCueIdx].key);
          }
        },
      },
      // JSON tab shortcuts (allowed inside textarea)
      {
        key: "Enter",
        mod: true,
        allowInInput: true,
        preventDefault: true,
        enabled: tab === "json",
        handler: () => handleApplyJsonDraft(),
      },
      {
        key: "s",
        mod: true,
        shift: false,
        alt: false,
        allowInInput: true,
        preventDefault: true,
        enabled: tab === "json",
        handler: () => handleApplyJsonDraft(),
      },
    ],
    { scope: "page", enabled: workspaceHotkeysEnabled },
  );

  if (loading) {
    return (
      <div className="flex h-full flex-col overflow-hidden bg-background">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-4">
          <SidebarToggleButton />
        </header>
        <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
          正在加载剧集...
        </div>
      </div>
    );
  }

  if (loadError || !script || !projectSlug || !episodeSlug) {
    return (
      <div className="flex h-full flex-col overflow-hidden bg-background">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-4">
          <SidebarToggleButton />
        </header>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm font-medium text-foreground">
            {loadError ?? "剧集不存在"}
          </p>
          <Button variant="outline" size="sm" onClick={() => navigate("/projects")}>
            返回项目大厅
          </Button>
        </div>
      </div>
    );
  }

  const durationInFrames = Math.max(
    1,
    Math.round(script.durationSec * (script.fps || 30)),
  );
  const maxFrame = Math.max(0, durationInFrames - 1);
  const progressPct =
    maxFrame > 0 ? Math.min(100, Math.max(0, (currentFrame / maxFrame) * 100)) : 0;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      {/* Top workspace header */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4">
        <div className="flex min-w-0 items-center gap-1.5 text-xs">
          <SidebarToggleButton />
          <div className="mx-0.5 h-4 w-px shrink-0 bg-border" />
          <button
            type="button"
            onClick={() => navigate("/projects")}
            className="cursor-pointer truncate text-muted-foreground transition-colors hover:text-foreground"
          >
            {activeProject?.name ?? projectSlug}
          </button>
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-semibold text-foreground">
            {script.title}
          </span>
          <Badge variant="muted" className="ml-1 hidden font-mono-tabular sm:inline-flex">
            {episodeSlug}
          </Badge>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {/* Stage Mode Switcher: Strip Stage vs Full Phone */}
          <div className="inline-flex h-8 items-center rounded-md border border-border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => handleChangeStageMode("strip")}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center gap-1 rounded px-2 font-medium transition-colors",
                activeStageMode === "strip"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="爆款切片舞台：黑底居中切片 + 6大动效族 + 梗图伴舞"
            >
              <Film className="size-3.5" />
              <span>切片舞台</span>
            </button>
            <button
              type="button"
              onClick={() => handleChangeStageMode("phone")}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center gap-1 rounded px-2 font-medium transition-colors",
                activeStageMode === "phone"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="全屏原生微信聊天舞台"
            >
              <Smartphone className="size-3.5" />
              <span className="hidden sm:inline">全屏微信</span>
            </button>
          </div>

          {activeStageMode === "strip" && (
            <>
              <Select
                value={script.stripWallpaper ?? "default"}
                items={[...STRIP_WALLPAPER_OPTIONS]}
                onValueChange={(val) => {
                  if (val) {
                    handleChangeStripWallpaper(val as StripWallpaperPreset);
                  }
                }}
              >
                <SelectTrigger size="sm" className="h-8 w-24 text-xs" aria-label="选择切片壁纸">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {STRIP_WALLPAPER_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setMemeDialogOpen(true)}
                title="管理与上传梗图伴舞素材（PNG/WebP/GIF）"
              >
                <ImagePlus className="size-3.5" />
                <span className="hidden md:inline">梗图库 ({memes.length})</span>
              </Button>
            </>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={toggleSfx}
            title={withShortcutTitle("开关微信收发提示音", "S")}
          >
            {script.soundEffects ? (
              <Volume2 className="size-3.5" />
            ) : (
              <VolumeX className="size-3.5 text-muted-foreground" />
            )}
            <span className="hidden md:inline">
              提示音: {script.soundEffects ? "开" : "关"}
            </span>
            <ShortcutKbd keys="S" className="hidden md:inline-flex" />
          </Button>

          <StudioThemeToggle />
        </div>
      </header>

      {/* Main split body: Left fixed-width 9:16 Phone Preview + Right full-width Editor */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden bg-background lg:grid-cols-[420px_1fr]">
        {/* Phone preview pane */}
        <section className="flex flex-col items-center justify-between gap-3 overflow-y-auto border-b border-border bg-card/50 px-5 py-4 lg:border-b-0 lg:border-r">
          <div className="flex w-full items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="truncate font-mono-tabular">
              {script.width}×{script.height} · {script.fps}fps · {script.durationSec}s
            </span>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={toggleWechatTheme}
                title={withShortcutTitle(
                  "切换项目内微信聊天界面明暗主题（自动保存）",
                  "T",
                )}
                aria-label="切换微信明暗主题"
                className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border bg-background/80 px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
              >
                {wechatTheme === "light" ? (
                  <Sun className="size-3 shrink-0 text-amber-500" />
                ) : (
                  <Moon className="size-3 shrink-0 text-muted-foreground" />
                )}
                <span>{wechatTheme === "light" ? "浅色" : "深色"}</span>
                <ShortcutKbd keys="T" />
              </button>

              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label="切换手机边框样式"
                  title={withShortcutTitle("循环切换手机边框样式", "V")}
                  className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background/80 px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
                >
                  {activeFrameOption.swatch ? (
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full border border-black/15 dark:border-white/20"
                      style={{ backgroundColor: activeFrameOption.swatch }}
                    />
                  ) : (
                    <Smartphone className="size-3 shrink-0 text-muted-foreground" />
                  )}
                  <span>{activeFrameOption.label}</span>
                  <ShortcutKbd keys="V" />
                  <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  {IPHONE_FRAME_OPTIONS.map((opt) => {
                    const isActive = opt.id === activeFrame;
                    return (
                      <DropdownMenuItem
                        key={opt.id}
                        onClick={() => handleSelectFrame(opt.id)}
                        className="justify-between"
                      >
                        <span className="flex items-center gap-2">
                          {opt.swatch ? (
                            <span
                              aria-hidden="true"
                              className="size-3 shrink-0 rounded-full border border-black/15 dark:border-white/20"
                              style={{ backgroundColor: opt.swatch }}
                            />
                          ) : (
                            <Smartphone className="size-3 text-muted-foreground" />
                          )}
                          <span className="flex flex-col leading-tight">
                            <span className="text-xs font-medium text-foreground">
                              {opt.label}
                            </span>
                            <span className="text-[10px] text-muted-foreground">
                              {opt.model}
                            </span>
                          </span>
                        </span>
                        {isActive && <Check className="size-3.5 text-foreground" />}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <IPhoneProFrame variant={activeFrame}>
            <div ref={phoneViewportRef} className="relative h-full w-full">
              <Player
                ref={playerRef}
                component={ChatBeatComposition}
                inputProps={{
                  script: { ...script, theme: wechatTheme },
                  projectSlug,
                  characters: allCharacters,
                  memes,
                  charactersBaseUrl: "",
                  episodeBaseUrl: "",
                }}
                durationInFrames={durationInFrames}
                fps={fps}
                playbackRate={playbackRate}
                compositionWidth={script.width || 1080}
                compositionHeight={Math.round((script.width || 1080) * (19.5 / 9))}
                controls={false}
                clickToPlay
                style={{ width: "100%", height: "100%" }}
              />

              {/* Interactive drag-and-drop subtitle locator overlay */}
              {script.lyrics.length > 0 &&
                (activeStageMode !== "strip" || Boolean(script.showLyricsInStrip)) && (
                <>
                  {isDraggingLyric && lyricSnapGuides.xCenter && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-px -translate-x-1/2 border-l border-dashed border-emerald-400/90"
                    />
                  )}
                  {isDraggingLyric && lyricSnapGuides.yDefault && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 z-20 h-px -translate-y-1/2 border-t border-dashed border-emerald-400/90"
                      style={{ top: `${DEFAULT_LYRIC_POSITION.y}%` }}
                    />
                  )}

                  <div
                    role="slider"
                    tabIndex={0}
                    aria-label="拖动定位字幕位置，双击复位"
                    aria-valuetext={`${Math.round(lyricPosition.x)}%, ${Math.round(lyricPosition.y)}%`}
                    onPointerDown={handleLyricPointerDown}
                    onPointerMove={handleLyricPointerMove}
                    onPointerUp={handleLyricPointerEnd}
                    onPointerCancel={handleLyricPointerEnd}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={handleResetLyricPosition}
                    style={{
                      left: `${lyricPosition.x}%`,
                      top: `${lyricPosition.y}%`,
                    }}
                    className={
                      isDraggingLyric
                        ? "group absolute z-30 h-[66px] w-[78%] -translate-x-1/2 -translate-y-1/2 touch-none cursor-grabbing rounded-xl border-2 border-dashed border-emerald-400 bg-emerald-500/12 shadow-sm transition-colors"
                        : "group absolute z-30 h-[66px] w-[78%] -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab rounded-xl border border-dashed border-transparent transition-colors hover:border-rose-500/80 hover:bg-rose-500/10"
                    }
                  >
                    <div
                      className={
                        isDraggingLyric
                          ? "pointer-events-none absolute -top-6 left-1/2 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-zinc-900/90 px-2 py-0.5 font-mono-tabular text-[10px] font-medium text-white shadow-sm"
                          : "pointer-events-none absolute -top-6 left-1/2 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-zinc-900/85 px-2 py-0.5 font-mono-tabular text-[10px] font-medium text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100"
                      }
                    >
                      <span>
                        拖动定位 {Math.round(lyricPosition.x)}%, {Math.round(lyricPosition.y)}%
                      </span>
                    </div>

                    {isCustomLyricPosition && !isDraggingLyric && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={handleResetLyricPosition}
                        title={withShortcutTitle(
                          "复位到默认位置 (50%, 78%)",
                          "shift+R",
                        )}
                        className="absolute -bottom-5 left-1/2 -translate-x-1/2 cursor-pointer whitespace-nowrap rounded-full bg-zinc-900/85 px-2 py-0.5 text-[10px] font-medium text-white opacity-0 shadow-sm transition-opacity hover:bg-zinc-800 group-hover:opacity-100"
                      >
                        复位默认
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </IPhoneProFrame>

          {/* External transport bar */}
          <div className="w-full">
            <div className="flex items-center gap-1.5 rounded-lg border border-border bg-background/90 px-2.5 py-1.5 shadow-xs">
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={togglePlayPause}
                title={withShortcutTitle(isPlaying ? "暂停" : "播放", "space")}
                aria-label={isPlaying ? "暂停" : "播放"}
              >
                {isPlaying ? (
                  <Pause className="size-3.5 fill-current" />
                ) : (
                  <Play className="size-3.5 fill-current" />
                )}
              </Button>

              <span className="w-[54px] shrink-0 whitespace-nowrap font-mono-tabular text-[11px] text-foreground">
                {formatSec(currentTimeSec)}
              </span>

              <div className="relative mx-2 flex h-5 flex-1 items-center">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full bg-foreground"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground shadow-xs"
                  style={{ left: `${progressPct}%` }}
                />
                <input
                  type="range"
                  min={0}
                  max={maxFrame}
                  value={Math.min(maxFrame, currentFrame)}
                  onChange={(e) => {
                    const frame = Number(e.target.value);
                    playerRef.current?.seekTo(frame);
                    setCurrentFrame(frame);
                  }}
                  aria-label="视频播放进度"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </div>

              <span className="w-[54px] shrink-0 whitespace-nowrap text-right font-mono-tabular text-[11px] text-muted-foreground">
                {formatSec(script.durationSec)}
              </span>

              <Select
                value={String(playbackRate)}
                items={PLAYBACK_RATE_OPTIONS}
                onValueChange={(value) => {
                  if (value) {
                    const nextRate = Number(value);
                    if (Number.isFinite(nextRate) && nextRate > 0) {
                      setPlaybackRate(nextRate);
                    }
                  }
                }}
              >
                <SelectTrigger
                  size="sm"
                  aria-label="播放倍速"
                  title="播放倍速 (- / =)"
                  className={cn(
                    "h-6 shrink-0 gap-0.5 border-transparent bg-transparent px-1.5 font-mono-tabular text-[11px] hover:bg-accent",
                    playbackRate === 1
                      ? "text-muted-foreground hover:text-foreground"
                      : "font-medium text-foreground",
                  )}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent side="top" align="end" className="min-w-20">
                  {PLAYBACK_RATE_OPTIONS.map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      className="font-mono-tabular"
                    >
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                variant="ghost"
                size="icon-xs"
                onClick={toggleMute}
                title={withShortcutTitle(isMuted ? "取消静音" : "静音", "M")}
                aria-label={isMuted ? "取消静音" : "静音"}
              >
                {isMuted ? (
                  <VolumeX className="size-3.5 text-muted-foreground" />
                ) : (
                  <Volume2 className="size-3.5" />
                )}
              </Button>

              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => setExportDialogOpen(true)}
                title={withShortcutTitle("下载 / 导出视频", "E")}
                aria-label="下载 / 导出视频"
              >
                <Download className="size-3.5" />
              </Button>
            </div>
          </div>
        </section>

        {/* Right editor pane */}
        <section className="flex min-h-0 flex-col overflow-hidden bg-background">
          <Tabs
            value={tab}
            onValueChange={(val) => handleSelectTab(val as EpisodeTabId)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-2">
              <TabsList>
                <TabsTrigger
                  value="timeline"
                  title={withShortcutTitle("事件时间轴", "alt+1")}
                >
                  <ListVideo className="size-3" />
                  事件时间轴
                  <ShortcutKbd keys="alt+1" className="ml-0.5" />
                </TabsTrigger>
                <TabsTrigger
                  value="music-prompt"
                  title={withShortcutTitle("音乐", "alt+2")}
                >
                  <GoogleFlowMusicLogo className="size-3.5" />
                  音乐
                  {(script.audioVersions?.length ?? 0) > 0 && (
                    <span className="font-mono-tabular text-[10px] text-muted-foreground">
                      ({script.audioVersions?.length})
                    </span>
                  )}
                  <ShortcutKbd keys="alt+2" className="ml-0.5" />
                </TabsTrigger>
                <TabsTrigger
                  value="characters"
                  title={withShortcutTitle("本集角色", "alt+3")}
                >
                  <Users className="size-3" />
                  本集角色 ({Object.keys(script.participants).length})
                  <ShortcutKbd keys="alt+3" className="ml-0.5" />
                </TabsTrigger>
                <TabsTrigger
                  value="json"
                  title={withShortcutTitle("剧本 JSON", "alt+4")}
                >
                  <Code2 className="size-3" />
                  剧本 JSON
                  <ShortcutKbd keys="alt+4" className="ml-0.5" />
                </TabsTrigger>
              </TabsList>

              <div className="flex min-w-0 items-center gap-2">
                {tab === "timeline" && !autoFollow && (
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      setAutoFollow(true);
                      if (
                        activePlaybackCueIdx >= 0 &&
                        cues[activePlaybackCueIdx]
                      ) {
                        scrollCueToCenter(cues[activePlaybackCueIdx].key);
                      }
                    }}
                    title={withShortcutTitle("恢复随视频播放自动滚动", "F")}
                  >
                    <LocateFixed className="size-3" />
                    恢复跟随
                    <ShortcutKbd keys="F" />
                  </Button>
                )}
                {statusText && (
                  <span className="truncate text-[11px] text-muted-foreground">
                    {statusText}
                  </span>
                )}
              </div>
            </div>

            <TabsContent
              value="timeline"
              className="flex min-h-0 flex-1 flex-col overflow-hidden p-4"
            >
              <div className="flex min-h-0 w-full flex-1 flex-col gap-3 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-foreground">
                    事件时间轴
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    当前筛选：{cues.length} 个时间点 · 点击任意条目可跳转预览
                    {autoFollow ? " · 已自动跟随播放" : " · 已暂停自动跟随"}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Select
                    value={cueFilter}
                    items={CUE_FILTER_OPTIONS}
                    onValueChange={(value) => {
                      if (value) setCueFilter(value as CueFilter);
                    }}
                  >
                    <SelectTrigger
                      aria-label="筛选时间轴事件"
                      title="筛选时间轴事件 (1~4)"
                      className="min-w-28"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="end">
                      {CUE_FILTER_OPTIONS.map((option, idx) => (
                        <SelectItem key={option.value} value={option.value}>
                          <span className="inline-flex items-center gap-1.5">
                            <ShortcutKbd keys={String(idx + 1)} />
                            <span>{option.label}</span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div
                ref={cueListRef}
                onWheel={() => {
                  if (autoFollow) setAutoFollow(false);
                }}
                onTouchMove={() => {
                  if (autoFollow) setAutoFollow(false);
                }}
                className="grid min-h-0 flex-1 grid-cols-1 content-start gap-1.5 overflow-y-auto pr-1 2xl:grid-cols-2"
              >
                {cues.map((cue, idx) => {
                  const isHighlighted = idx === activePlaybackCueIdx;
                  const isPassed =
                    activePlaybackCueIdx >= 0 && idx < activePlaybackCueIdx;
                  const sender =
                    cue.kind === "message" && cue.senderId
                      ? resolvedParticipants[cue.senderId]
                      : undefined;
                  const prevCue = idx > 0 ? cues[idx - 1] : null;
                  const isConsecutiveSameSender = Boolean(
                    cue.kind === "message" &&
                      cue.senderId &&
                      prevCue &&
                      prevCue.kind === "message" &&
                      prevCue.senderId === cue.senderId &&
                      prevCue.sceneId === cue.sceneId,
                  );

                  const sceneObj =
                    cue.kind === "scene"
                      ? script.scenes.find((s) => s.id === cue.targetId)
                      : undefined;
                  const isFirstScene =
                    cue.kind === "scene" && cue.targetId === firstSceneId;
                  const sceneTransitionValue: SceneTransition =
                    sceneObj?.transition ?? "random";
                  const sceneResolvedStyle =
                    cue.kind === "scene"
                      ? (resolvedTransitions[cue.targetId] ?? "slide-left")
                      : undefined;
                  const isLegacySceneTransition =
                    sceneTransitionValue === "flip" ||
                    sceneTransitionValue === "zoom-in" ||
                    sceneTransitionValue === "slide-right" ||
                    sceneTransitionValue === "fade";

                  const sceneTransitionOptions: Array<{
                    value: SceneTransition;
                    label: string;
                  }> =
                    cue.kind === "scene" && sceneObj && !isFirstScene
                      ? [
                          {
                            value: "random",
                            label: `随机 (${sceneResolvedStyle ? TRANSITION_LABELS[sceneResolvedStyle] : ""})`,
                          },
                          ...FEATURED_SCENE_TRANSITIONS.map((mode) => ({
                            value: mode,
                            label: TRANSITION_LABELS[mode],
                          })),
                          ...(isLegacySceneTransition
                            ? [
                                {
                                  value: sceneTransitionValue,
                                  label:
                                    TRANSITION_LABELS[sceneTransitionValue],
                                },
                              ]
                            : []),
                          { value: "none", label: TRANSITION_LABELS.none },
                        ]
                      : [];

                  const msgObj =
                    cue.kind === "message" && cue.sceneId
                      ? script.scenes
                          .find((s) => s.id === cue.sceneId)
                          ?.messages.find((m) => m.id === cue.targetId)
                      : undefined;
                  const directedMsg =
                    cue.kind === "message" && cue.sceneId
                      ? directedMessageMap[`${cue.sceneId}:${cue.targetId}`]
                      : undefined;

                  const effectObj =
                    cue.kind === "effect"
                      ? script.effects?.find((ef) => ef.id === cue.targetId)
                      : undefined;

                  const lyricObj =
                    cue.kind === "lyric"
                      ? script.lyrics.find((l) => l.id === cue.targetId)
                      : undefined;
                  const lyricStyleValue: LyricStyle = lyricObj?.style ?? "auto";
                  const lyricResolvedStyle = lyricObj
                    ? (resolvedLyricStyles[lyricObj.id] ?? "slam")
                    : undefined;
                  const lyricStyleOptions: Array<{
                    value: LyricStyle;
                    label: string;
                  }> = lyricObj
                    ? [
                        {
                          value: "auto",
                          label: `自动 (${lyricResolvedStyle ? LYRIC_STYLE_LABELS[lyricResolvedStyle] : ""})`,
                        },
                        ...FEATURED_LYRIC_STYLES.map((st) => ({
                          value: st,
                          label: LYRIC_STYLE_LABELS[st],
                        })),
                      ]
                    : [];

                  const effectTypeOptions = FEATURED_CAMERA_EFFECTS.map(
                    (efType) => ({
                      value: efType,
                      label: EFFECT_LABELS[efType],
                    }),
                  );

                  return (
                    <div
                      key={cue.key}
                      ref={(el) => {
                        if (el) {
                          cueItemRefs.current.set(cue.key, el);
                        } else {
                          cueItemRefs.current.delete(cue.key);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setAutoFollow(true);
                        seekToSec(cue.time);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          setAutoFollow(true);
                          seekToSec(cue.time);
                        }
                      }}
                      className={cn(
                        "grid w-full cursor-pointer grid-cols-[116px_38px_1fr_64px] items-center gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors",
                        isHighlighted
                          ? "border-foreground bg-accent font-medium text-foreground shadow-xs"
                          : isPassed
                            ? "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                            : "border-border bg-card text-foreground/90 hover:bg-muted/70",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        {cue.kind === "message" && cue.senderId ? (
                          isConsecutiveSameSender ? (
                            <span
                              aria-hidden="true"
                              className="h-6 w-full"
                            />
                          ) : (
                            <>
                              <CharacterAvatar
                                previewSrc={resolveParticipantAvatarSrc(
                                  sender,
                                  episodeBaseUrl,
                                )}
                                fallbackName={sender?.name ?? cue.senderId}
                                fallbackColor={sender?.avatarColor}
                                fallbackText={sender?.avatarText}
                                size="sm"
                                className="size-6 rounded-full text-[10px]"
                              />
                              <span
                                className={cn(
                                  "truncate text-[11px] font-medium",
                                  isHighlighted
                                    ? "text-foreground"
                                    : isPassed
                                      ? "text-muted-foreground"
                                      : "text-foreground/85",
                                )}
                                title={sender?.name ?? cue.senderId}
                              >
                                {sender?.name ?? cue.senderId}
                              </span>
                            </>
                          )
                        ) : (
                          <>
                            <span
                              title={
                                cue.kind === "scene"
                                  ? "切页"
                                  : cue.kind === "effect"
                                    ? "特效"
                                    : cue.kind === "lyric"
                                      ? "歌词"
                                      : "系统"
                              }
                              className={cn(
                                "flex size-6 shrink-0 items-center justify-center rounded-full",
                                cue.kind === "scene"
                                  ? "bg-primary text-primary-foreground"
                                  : cue.kind === "effect"
                                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                    : cue.kind === "lyric"
                                      ? "bg-violet-500/15 text-violet-600 dark:text-violet-400"
                                      : "bg-muted text-muted-foreground",
                              )}
                            >
                              {cue.kind === "scene" ? (
                                <Clapperboard className="size-3.5" />
                              ) : cue.kind === "effect" ? (
                                <Sparkles className="size-3.5" />
                              ) : cue.kind === "lyric" ? (
                                <Music className="size-3.5" />
                              ) : (
                                <Info className="size-3.5" />
                              )}
                            </span>
                            <span className="truncate text-[11px] font-medium text-muted-foreground">
                              {cue.kind === "scene"
                                ? "切页"
                                : cue.kind === "effect"
                                  ? "特效"
                                  : cue.kind === "lyric"
                                    ? "歌词"
                                    : "系统"}
                            </span>
                          </>
                        )}
                      </div>
                      <span className="font-mono-tabular text-[11px] text-muted-foreground">
                        #{idx + 1}
                      </span>
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <span className="truncate">{cue.label}</span>

                        {activeStageMode === "strip" &&
                          cue.kind === "message" &&
                          cue.sceneId &&
                          msgObj && (
                            <div
                              className="flex shrink-0 items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => e.stopPropagation()}
                            >
                              {/* Motion preset */}
                              <Select
                                value={msgObj.motion ?? "auto"}
                                items={[
                                  {
                                    value: "auto",
                                    label: `动效:自动(${directedMsg ? STRIP_MOTION_LABELS[directedMsg.motion] : ""})`,
                                  },
                                  ...FEATURED_STRIP_MOTIONS.map((m) => ({
                                    value: m,
                                    label: STRIP_MOTION_LABELS[m],
                                  })),
                                ]}
                                onValueChange={(value) => {
                                  if (value && cue.sceneId) {
                                    const nextMotion = value as StripMotionPreset;
                                    handleUpdateMessageStripConfig(
                                      cue.sceneId,
                                      msgObj.id,
                                      { motion: nextMotion },
                                      `气泡动效已设为：${STRIP_MOTION_LABELS[nextMotion]}`,
                                    );
                                  }
                                }}
                              >
                                <SelectTrigger size="sm" aria-label="选择气泡动效">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent align="end">
                                  <SelectItem value="auto">
                                    动效:自动(
                                    {directedMsg
                                      ? STRIP_MOTION_LABELS[directedMsg.motion]
                                      : ""}
                                    )
                                  </SelectItem>
                                  {FEATURED_STRIP_MOTIONS.map((m: FeaturedStripMotionPreset) => (
                                    <SelectItem key={m} value={m}>
                                      {STRIP_MOTION_LABELS[m]}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>

                              {/* VFX backdrop */}
                              <Select
                                value={msgObj.vfx ?? "auto"}
                                items={[
                                  {
                                    value: "auto",
                                    label: `氛围:自动(${directedMsg ? STRIP_VFX_LABELS[directedMsg.vfx] : "黑底"})`,
                                  },
                                  ...FEATURED_STRIP_VFX.map((v) => ({
                                    value: v,
                                    label: STRIP_VFX_LABELS[v],
                                  })),
                                ]}
                                onValueChange={(value) => {
                                  if (value && cue.sceneId) {
                                    const nextVfx = value as StripVfxBackdrop;
                                    handleUpdateMessageStripConfig(
                                      cue.sceneId,
                                      msgObj.id,
                                      { vfx: nextVfx },
                                      `氛围特效已设为：${STRIP_VFX_LABELS[nextVfx]}`,
                                    );
                                  }
                                }}
                              >
                                <SelectTrigger size="sm" aria-label="选择情绪氛围特效">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent align="end">
                                  <SelectItem value="auto">
                                    氛围:自动(
                                    {directedMsg
                                      ? STRIP_VFX_LABELS[directedMsg.vfx]
                                      : "黑底"}
                                    )
                                  </SelectItem>
                                  {FEATURED_STRIP_VFX.map((v: FeaturedStripVfxBackdrop) => (
                                    <SelectItem key={v} value={v}>
                                      {STRIP_VFX_LABELS[v]}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>

                              {/* Meme companion */}
                              <Select
                                value={msgObj.meme?.id ?? "auto"}
                                items={[
                                  {
                                    value: "auto",
                                    label: directedMsg?.meme
                                      ? `梗图:自动(${memes.find((x) => x.id === directedMsg.meme?.id)?.name ?? "有"})`
                                      : "梗图:自动(无)",
                                  },
                                  { value: "none", label: "无梗图" },
                                  ...memes.map((mm) => ({
                                    value: mm.id,
                                    label: mm.name,
                                  })),
                                ]}
                                onValueChange={(value) => {
                                  if (value && cue.sceneId) {
                                    if (value === "auto") {
                                      handleUpdateMessageStripConfig(
                                        cue.sceneId,
                                        msgObj.id,
                                        { meme: undefined },
                                        "梗图伴舞已恢复自动导演",
                                      );
                                    } else if (value === "none") {
                                      handleUpdateMessageStripConfig(
                                        cue.sceneId,
                                        msgObj.id,
                                        { meme: { id: "none" } },
                                        "已关闭该句梗图伴舞",
                                      );
                                    } else {
                                      const picked = memes.find((x) => x.id === value);
                                      handleUpdateMessageStripConfig(
                                        cue.sceneId,
                                        msgObj.id,
                                        {
                                          meme: {
                                            ...msgObj.meme,
                                            id: value,
                                            src: picked?.src,
                                          },
                                        },
                                        `梗图已设为：${picked?.name ?? value}`,
                                      );
                                    }
                                  }
                                }}
                              >
                                <SelectTrigger size="sm" aria-label="选择伴舞梗图">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent align="end">
                                  <SelectItem value="auto">
                                    {directedMsg?.meme
                                      ? `梗图:自动(${memes.find((x) => x.id === directedMsg.meme?.id)?.name ?? "有"})`
                                      : "梗图:自动(无)"}
                                  </SelectItem>
                                  <SelectItem value="none">无梗图</SelectItem>
                                  {memes.map((mm) => (
                                    <SelectItem key={mm.id} value={mm.id}>
                                      {mm.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          )}

                        {cue.kind === "scene" && sceneObj && !isFirstScene && (
                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <Select
                              value={sceneTransitionValue}
                              items={sceneTransitionOptions}
                              onValueChange={(value) => {
                                if (value) {
                                  handleChangeSceneTransition(
                                    sceneObj.id,
                                    value as SceneTransition,
                                  );
                                }
                              }}
                            >
                              <SelectTrigger
                                size="sm"
                                aria-label="选择场景切换风格"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent align="end">
                                {sceneTransitionOptions.map((option) => (
                                  <SelectItem
                                    key={option.value}
                                    value={option.value}
                                  >
                                    {option.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>

                            {sceneTransitionValue === "random" && (
                              <button
                                type="button"
                                title="重新随机切换风格"
                                onClick={() =>
                                  handleRerollSceneTransition(sceneObj.id)
                                }
                                className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded border border-input bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                              >
                                <Shuffle className="size-3" />
                              </button>
                            )}
                          </div>
                        )}

                        {cue.kind === "effect" && effectObj && (
                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <Select
                              value={normalizeCameraEffectType(effectObj.type)}
                              items={effectTypeOptions}
                              onValueChange={(value) => {
                                if (value) {
                                  handleChangeEffectType(
                                    effectObj.id,
                                    value as FeaturedCameraEffectType,
                                  );
                                }
                              }}
                            >
                              <SelectTrigger
                                size="sm"
                                aria-label="选择镜头特效类型"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent align="end">
                                {effectTypeOptions.map((option) => (
                                  <SelectItem
                                    key={option.value}
                                    value={option.value}
                                  >
                                    {option.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}

                        {cue.kind === "lyric" && lyricObj && (
                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <Select
                              value={lyricStyleValue}
                              items={lyricStyleOptions}
                              onValueChange={(value) => {
                                if (value) {
                                  handleChangeLyricStyle(
                                    lyricObj.id,
                                    value as LyricStyle,
                                  );
                                }
                              }}
                            >
                              <SelectTrigger
                                size="sm"
                                aria-label="选择歌词动效风格"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent align="end">
                                {lyricStyleOptions.map((option) => (
                                  <SelectItem
                                    key={option.value}
                                    value={option.value}
                                  >
                                    {option.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                      </div>
                      <span
                        className={cn(
                          "text-right font-mono-tabular text-[11px]",
                          isHighlighted
                            ? "font-semibold text-foreground"
                            : "text-muted-foreground",
                        )}
                      >
                        {formatSec(cue.time)}
                      </span>
                    </div>
                  );
                })}
                </div>
              </div>
            </TabsContent>

            <TabsContent
              value="music-prompt"
              className="flex min-h-0 flex-1 flex-col overflow-hidden p-4"
            >
              <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
                <MusicPromptPanel
                  projectSlug={projectSlug}
                  episodeSlug={episodeSlug}
                  episodeBaseUrl={episodeBaseUrl}
                  script={script}
                  onChangeScript={(next) => {
                    setScript(next);
                    setJsonDraft(JSON.stringify(next, null, 2));
                  }}
                  onPersistScript={handlePersistScript}
                  isVideoPlaying={isPlaying}
                  onPauseVideo={handlePauseVideo}
                  active={tab === "music-prompt"}
                  auditionSpaceHandlerRef={auditionSpaceHandlerRef}
                />
              </div>
            </TabsContent>

            <TabsContent
              value="characters"
              className="flex min-h-0 flex-1 flex-col overflow-hidden p-4"
            >
              <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
                <EpisodeCharactersPanel
                  projectSlug={projectSlug}
                  script={script}
                  allCharacters={allCharacters}
                  projectCharacters={projectCharacters}
                  onChangeScript={(next) => {
                    setScript(next);
                    setJsonDraft(JSON.stringify(next, null, 2));
                  }}
                  onRefreshCharacters={async () => {
                    await loadAllCharacters();
                    await refreshProjects();
                  }}
                  active={tab === "characters"}
                />
              </div>
            </TabsContent>

            <TabsContent
              value="json"
              className="flex min-h-0 flex-1 flex-col overflow-hidden p-4"
            >
              <div className="flex min-h-0 w-full flex-1 flex-col gap-3 overflow-hidden">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    直接编辑剧本 JSON，点击「应用预览」即可实时刷新左侧手机预览
                  </span>
                  <Button
                    size="sm"
                    title={withShortcutTitle("应用修改到预览", "mod+enter")}
                    onClick={handleApplyJsonDraft}
                  >
                    应用预览
                    <ShortcutKbd
                      keys="mod+enter"
                      kbdClassName="border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground"
                    />
                  </Button>
                </div>
                <textarea
                  value={jsonDraft}
                  onChange={(e) => setJsonDraft(e.target.value)}
                  spellCheck={false}
                  className="min-h-0 flex-1 resize-none rounded-lg border border-border bg-card p-3.5 font-mono-tabular text-xs leading-relaxed text-foreground outline-none focus:border-ring"
                />
              </div>
            </TabsContent>
          </Tabs>
        </section>
      </div>

      <ExportVideoDialog
        open={exportDialogOpen}
        onOpenChange={setExportDialogOpen}
        projectSlug={projectSlug}
        episodeSlug={episodeSlug}
        episodeTitle={script.title}
        width={script.width || 1080}
        height={script.height || 1920}
        fps={fps}
        durationSec={script.durationSec}
        onSaveBeforeExport={handleSaveToDisk}
      />

      <MemeLibraryDialog
        open={memeDialogOpen}
        onOpenChange={setMemeDialogOpen}
        memes={memes}
        onMemesChange={setMemes}
      />
    </div>
  );
}
