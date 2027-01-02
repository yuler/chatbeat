import {
  BUILTIN_MEME_PACK,
  DEFAULT_EFFECT_DURATIONS,
  DEFAULT_LYRIC_POSITION,
  directSceneMessages,
  formatSec,
  getNextTransitionSeed,
  getSortedScenes,
  resolveLyricStyles,
  resolveParticipants,
  resolveSceneTransitions,
  type CharacterWithUsage,
  type ChatMessage,
  type DirectedMessageCue,
  type EpisodeScript,
  type FeaturedCameraEffectType,
  type LyricAnimationStyle,
  type LyricPosition,
  type LyricStyle,
  type MemeAsset,
  type ResolvedSceneTransition,
  type SceneTransition,
  type StageMode,
  type StripWallpaperPreset,
  type ThemeMode,
} from "@chatbeat/shared";
import { Player, type CallbackListener, type PlayerRef } from "@remotion/player";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  Film,
  ListVideo,
  LocateFixed,
  Maximize2,
  Minimize2,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Smartphone,
  Sun,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { EpisodeCharactersPanel } from "@/components/EpisodeCharactersPanel";
import { ExportVideoDialog } from "@/components/ExportVideoDialog";
import { FitPhonePreview } from "@/components/FitPhonePreview";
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
import { TimelineCueList } from "@/components/TimelineCueList";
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
import { useCompactLayout, usePhoneLayout } from "@/hooks/useMediaQuery";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { api } from "@/lib/api";
import { type EpisodeTabId, withShortcutTitle } from "@/lib/shortcuts";
import {
  buildTimelineGroups,
  EFFECT_LABELS,
  flattenTimelineGroups,
  LYRIC_STYLE_LABELS,
  TRANSITION_LABELS,
  type CueFilter,
} from "@/lib/timelineCues";
import { cn } from "@/lib/utils";
import { ChatBeatComposition } from "@/remotion/ChatBeatComposition";

const STRIP_WALLPAPER_OPTIONS: ReadonlyArray<{
  value: StripWallpaperPreset;
  label: string;
}> = [
  { value: "default", label: "默认微信" },
  { value: "midnight-wave", label: "深海波纹" },
  { value: "obsidian", label: "暗黑曜石" },
  { value: "warm-paper", label: "暖白纸感" },
];

const PLAYBACK_RATE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "0.5", label: "0.5x" },
  { value: "0.75", label: "0.75x" },
  { value: "1", label: "1x" },
  { value: "1.25", label: "1.25x" },
  { value: "1.5", label: "1.5x" },
  { value: "2", label: "2x" },
];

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
  const phoneLayout = usePhoneLayout();
  const compactLayout = useCompactLayout();
  const [phonePreviewMode, setPhonePreviewMode] = useState<
    "docked" | "collapsed" | "full"
  >("docked");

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

  const timelineGroups = useMemo(
    () => (script ? buildTimelineGroups(script, cueFilter) : []),
    [script, cueFilter],
  );
  const cues = useMemo(
    () => flattenTimelineGroups(timelineGroups),
    [timelineGroups],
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
            className="hidden cursor-pointer truncate text-muted-foreground transition-colors hover:text-foreground lg:inline"
          >
            {activeProject?.name ?? projectSlug}
          </button>
          <ChevronRight className="hidden size-3.5 shrink-0 text-muted-foreground lg:block" />
          <span className="truncate font-semibold text-foreground">
            {script.title}
          </span>
          <Badge variant="muted" className="ml-1 hidden font-mono-tabular sm:inline-flex">
            {episodeSlug}
          </Badge>
        </div>

        <div className="hidden shrink-0 items-center gap-1.5 md:flex">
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

        <div className="flex shrink-0 items-center gap-1 md:hidden">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setExportDialogOpen(true)}
            aria-label="下载 / 导出视频"
          >
            <Download className="size-3.5" />
            导出
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="更多操作"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuItem onClick={() => handleChangeStageMode("strip")}>
                切片舞台
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleChangeStageMode("phone")}>
                全屏微信
              </DropdownMenuItem>
              {activeStageMode === "strip" ? (
                <DropdownMenuItem onClick={() => navigate("/memes")}>
                  全局梗图库 ({memes.length})
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onClick={toggleSfx}>
                提示音: {script.soundEffects ? "开" : "关"}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={toggleWechatTheme}>
                微信主题: {wechatTheme === "light" ? "浅色" : "深色"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <StudioThemeToggle />
        </div>
      </header>

      {/* Main split body: Left fixed-width 9:16 Phone Preview + Right full-width Editor */}
      <div
        className={
          phoneLayout
            ? "grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-background"
            : "grid min-h-0 flex-1 grid-cols-1 overflow-hidden bg-background md:grid-cols-[minmax(220px,280px)_1fr] lg:grid-cols-[420px_1fr]"
        }
      >
        {/* Phone preview pane */}
        <section
          className={
            phoneLayout && phonePreviewMode === "full"
              ? "fixed inset-0 z-40 flex flex-col items-center justify-between gap-3 overflow-hidden bg-background px-4 py-3"
              : "flex min-w-0 flex-col items-center justify-between gap-3 overflow-x-hidden overflow-y-auto border-b border-border bg-card/50 px-3 py-3 md:border-b-0 md:border-r md:px-4 md:py-4"
          }
        >
          {/* Compact 2-row stage & preview controls */}
          <div className="flex w-full flex-col gap-1.5">
            {/* Row 1: Stage Mode Switcher + Strip Wallpaper */}
            <div className="flex w-full items-center justify-between gap-2">
              <div className="inline-flex h-7 items-center rounded-md border border-border bg-muted/40 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => handleChangeStageMode("strip")}
                  className={cn(
                    "inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 font-medium transition-colors",
                    activeStageMode === "strip"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  title="爆款切片舞台：黑底居中切片 + 6大动效族 + 梗图伴舞"
                >
                  <Film className="size-3" />
                  <span>切片舞台</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeStageMode("phone")}
                  className={cn(
                    "inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 font-medium transition-colors",
                    activeStageMode === "phone"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  title="全屏原生微信聊天舞台"
                >
                  <Smartphone className="size-3" />
                  <span>全屏微信</span>
                </button>
              </div>

              {activeStageMode === "strip" && (
                <Select
                  value={script.stripWallpaper ?? "default"}
                  items={[...STRIP_WALLPAPER_OPTIONS]}
                  onValueChange={(val) => {
                    if (val) {
                      handleChangeStripWallpaper(val as StripWallpaperPreset);
                    }
                  }}
                >
                  <SelectTrigger
                    size="sm"
                    className="h-7 w-24 text-[11px]"
                    aria-label="选择切片壁纸"
                  >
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
              )}
            </div>

            {/* Row 2: Resolution / FPS + WeChat Theme + Phone Frame */}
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
          </div>

          {phoneLayout ? (
            <div className="flex w-full items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                  setPhonePreviewMode((mode) =>
                    mode === "collapsed" ? "docked" : "collapsed",
                  )
                }
              >
                {phonePreviewMode === "collapsed" ? "展开预览" : "收起预览"}
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={phonePreviewMode === "full" ? "退出全屏预览" : "全屏预览"}
                onClick={() =>
                  setPhonePreviewMode((mode) => (mode === "full" ? "docked" : "full"))
                }
              >
                {phonePreviewMode === "full" ? (
                  <Minimize2 className="size-3.5" />
                ) : (
                  <Maximize2 className="size-3.5" />
                )}
              </Button>
            </div>
          ) : null}

          <div
            className={
              phoneLayout && phonePreviewMode === "collapsed" ? "hidden" : "contents"
            }
          >
          <FitPhonePreview
            enabled={compactLayout}
            className={
              phoneLayout && phonePreviewMode === "full"
                ? "flex min-h-0 w-full flex-1 items-center justify-center"
                : phoneLayout
                  ? "flex h-[28dvh] w-full items-start justify-center"
                  : "flex max-h-[calc(100dvh-12rem)] w-full items-start justify-center"
            }
          >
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
          </FitPhonePreview>
          </div>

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
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-3 py-2 md:px-4">
              <TabsList className="min-w-0 max-w-full flex-1 overflow-x-auto">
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
              <TimelineCueList
                script={script}
                groups={timelineGroups}
                cues={cues}
                cueFilter={cueFilter}
                onCueFilterChange={setCueFilter}
                autoFollow={autoFollow}
                activePlaybackCueIdx={activePlaybackCueIdx}
                cueListRef={cueListRef}
                cueItemRefs={cueItemRefs}
                onUserScroll={() => {
                  if (autoFollow) setAutoFollow(false);
                }}
                onSeekCue={(time) => {
                  setAutoFollow(true);
                  seekToSec(time);
                }}
                resolvedParticipants={resolvedParticipants}
                episodeBaseUrl={episodeBaseUrl}
                activeStageMode={activeStageMode}
                firstSceneId={firstSceneId}
                resolvedTransitions={resolvedTransitions}
                resolvedLyricStyles={resolvedLyricStyles}
                directedMessageMap={directedMessageMap}
                memes={memes}
                onChangeSceneTransition={handleChangeSceneTransition}
                onRerollSceneTransition={handleRerollSceneTransition}
                onUpdateMessageStripConfig={handleUpdateMessageStripConfig}
                onChangeEffectType={handleChangeEffectType}
                onChangeLyricStyle={handleChangeLyricStyle}
                onOpenMemesLibrary={() => navigate("/memes")}
              />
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
                    {phoneLayout
                      ? "手机上仅可查看剧本 JSON，请在电脑上编辑"
                      : "直接编辑剧本 JSON，点击「应用预览」即可实时刷新左侧手机预览"}
                  </span>
                  <Button
                    size="sm"
                    title={withShortcutTitle("应用修改到预览", "mod+enter")}
                    onClick={handleApplyJsonDraft}
                    disabled={phoneLayout}
                    className={phoneLayout ? "hidden" : undefined}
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
                  readOnly={phoneLayout}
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
    </div>
  );
}
