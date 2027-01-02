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
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { EpisodeCharactersPanel } from "@/components/EpisodeCharactersPanel";
import { ExportVideoDialog } from "@/components/ExportVideoDialog";
import { FitPhonePreview } from "@/components/FitPhonePreview";
import {
  GoogleFlowMusicLogo,
  MusicPromptPanel,
  type MusicPromptPanelActions,
} from "@/components/MusicPromptPanel";
import {
  IPHONE_FRAME_OPTIONS,
  IPhoneProFrame,
  type IPhoneFrameVariant,
} from "@/components/IPhoneProFrame";
import {
  ScriptJsonEditor,
  type ScriptJsonLocateRequest,
} from "@/components/ScriptJsonEditor";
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
import { subscribeToggleJsonPane } from "@/hooks/useShortcutStore";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { api } from "@/lib/api";
import {
  parseJsonSyntaxError,
  type JsonLocateTarget,
} from "@/lib/scriptJsonLocator";
import { type EpisodeTabId, withShortcutTitle } from "@/lib/shortcuts";
import {
  buildTimelineGroups,
  EFFECT_LABELS,
  flattenTimelineGroups,
  LYRIC_STYLE_LABELS,
  TRANSITION_LABELS,
  type CueFilter,
  type CueItem,
  type TimelineGroup,
} from "@/lib/timelineCues";
import { cn } from "@/lib/utils";
import {
  PLAYBACK_RATE_OPTIONS,
  STRIP_WALLPAPER_OPTIONS,
  useRegisterEpisodeActions,
} from "@/lib/workspaceActions";
import { ChatBeatComposition } from "@/remotion/ChatBeatComposition";

const PHONE_FRAME_STORAGE_KEY = "chatbeat.phone-frame";
const TIMELINE_SPLIT_WIDTH_KEY = "chatbeat:timelineSplitWidth";
const JSON_PANE_OPEN_KEY = "chatbeat:jsonPaneOpen";
const TIMELINE_SPLIT_MIN = 340;
const TIMELINE_SPLIT_MAX = 680;
const TIMELINE_SPLIT_DEFAULT = 440;
const JSON_PANE_MIN_WIDTH = 320;
const SPLIT_MIN_CONTAINER_WIDTH = 760;

function clampTimelineSplitWidth(width: number, containerWidth?: number): number {
  const dynamicMax =
    containerWidth && containerWidth > 0
      ? Math.max(
          TIMELINE_SPLIT_MIN,
          Math.min(TIMELINE_SPLIT_MAX, containerWidth - JSON_PANE_MIN_WIDTH),
        )
      : TIMELINE_SPLIT_MAX;
  return Math.min(dynamicMax, Math.max(TIMELINE_SPLIT_MIN, Math.round(width)));
}

function readSavedTimelineSplitWidth(): number {
  try {
    const raw = localStorage.getItem(TIMELINE_SPLIT_WIDTH_KEY);
    if (raw == null) return TIMELINE_SPLIT_DEFAULT;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return TIMELINE_SPLIT_DEFAULT;
    return clampTimelineSplitWidth(parsed);
  } catch {
    return TIMELINE_SPLIT_DEFAULT;
  }
}

function persistTimelineSplitWidth(width: number): void {
  try {
    localStorage.setItem(TIMELINE_SPLIT_WIDTH_KEY, String(width));
  } catch {
    // ignore storage errors
  }
}

function readSavedJsonPaneOpen(): boolean {
  try {
    const raw = localStorage.getItem(JSON_PANE_OPEN_KEY);
    if (raw == null) return true;
    return raw !== "false";
  } catch {
    return true;
  }
}

function persistJsonPaneOpen(open: boolean): void {
  try {
    localStorage.setItem(JSON_PANE_OPEN_KEY, String(open));
  } catch {
    // ignore storage errors
  }
}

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
  const musicActionsRef = useRef<MusicPromptPanelActions | null>(null);

  const [script, setScript] = useState<EpisodeScript | null>(null);
  const [allCharacters, setAllCharacters] = useState<CharacterWithUsage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [jsonDraft, setJsonDraft] = useState<string>("");
  const scriptRef = useRef<EpisodeScript | null>(null);
  const jsonDraftRef = useRef<string>("");
  scriptRef.current = script;
  jsonDraftRef.current = jsonDraft;

  const [jsonPaneOpen, setJsonPaneOpen] = useState<boolean>(() =>
    searchParams.get("tab") === "json" ? true : readSavedJsonPaneOpen(),
  );
  const [narrowSubView, setNarrowSubView] = useState<"timeline" | "json">(() =>
    searchParams.get("tab") === "json" ? "json" : "timeline",
  );
  const [editorPaneEl, setEditorPaneEl] = useState<HTMLElement | null>(null);
  const [editorPaneWidth, setEditorPaneWidth] = useState<number>(0);
  const [timelineSplitWidth, setTimelineSplitWidth] = useState<number>(
    readSavedTimelineSplitWidth,
  );
  const [splitResizing, setSplitResizing] = useState(false);
  const timelineSplitWidthRef = useRef(timelineSplitWidth);
  timelineSplitWidthRef.current = timelineSplitWidth;
  const splitDragRef = useRef<{ startX: number; startWidth: number } | null>(
    null,
  );
  const [locateRequest, setLocateRequest] =
    useState<ScriptJsonLocateRequest | null>(null);
  const locateSeqRef = useRef(0);

  const [tab, setTab] = useState<EpisodeTabId>(() => {
    const requested = searchParams.get("tab");
    if (requested === "music-prompt" || requested === "characters") {
      return requested;
    }
    return "timeline";
  });

  useEffect(() => {
    const requested = searchParams.get("tab");
    if (requested === "json") {
      setTab("timeline");
      setJsonPaneOpen(true);
      persistJsonPaneOpen(true);
      setNarrowSubView("json");
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("tab", "timeline");
          return next;
        },
        { replace: true },
      );
      return;
    }
    if (
      requested === "timeline" ||
      requested === "music-prompt" ||
      requested === "characters"
    ) {
      setTab(requested);
    }
  }, [searchParams, setSearchParams]);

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

  useLayoutEffect(() => {
    if (!editorPaneEl) return;
    const syncWidth = () => {
      setEditorPaneWidth(editorPaneEl.getBoundingClientRect().width);
    };
    syncWidth();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setEditorPaneWidth(entry.contentRect.width);
      }
    });
    observer.observe(editorPaneEl);
    return () => observer.disconnect();
  }, [editorPaneEl]);

  const canSplitTimeline =
    !phoneLayout && editorPaneWidth >= SPLIT_MIN_CONTAINER_WIDTH;
  const isTimelinePaneVisible =
    tab === "timeline" && (canSplitTimeline || narrowSubView === "timeline");
  const isJsonPaneVisible =
    tab === "timeline" &&
    (canSplitTimeline ? jsonPaneOpen : narrowSubView === "json");
  const effectiveTimelineSplitWidth = clampTimelineSplitWidth(
    timelineSplitWidth,
    editorPaneWidth,
  );

  const toggleJsonPane = useCallback(() => {
    if (tab !== "timeline") {
      handleSelectTab("timeline");
      setJsonPaneOpen(true);
      persistJsonPaneOpen(true);
      setNarrowSubView("json");
      return;
    }
    if (canSplitTimeline) {
      setJsonPaneOpen((prev) => {
        const next = !prev;
        persistJsonPaneOpen(next);
        return next;
      });
    } else {
      setNarrowSubView((prev) => (prev === "json" ? "timeline" : "json"));
    }
  }, [canSplitTimeline, handleSelectTab, tab]);

  useEffect(() => {
    return subscribeToggleJsonPane(toggleJsonPane);
  }, [toggleJsonPane]);

  useEffect(() => {
    if (!splitResizing) return;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    return () => {
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
    };
  }, [splitResizing]);

  const handleSplitResizePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      splitDragRef.current = {
        startX: event.clientX,
        startWidth: effectiveTimelineSplitWidth,
      };
      setSplitResizing(true);
    },
    [effectiveTimelineSplitWidth],
  );

  const handleSplitResizePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = splitDragRef.current;
      if (!drag) return;
      const next = clampTimelineSplitWidth(
        drag.startWidth + (event.clientX - drag.startX),
        editorPaneWidth,
      );
      timelineSplitWidthRef.current = next;
      setTimelineSplitWidth(next);
    },
    [editorPaneWidth],
  );

  const endSplitResize = useCallback(() => {
    if (!splitDragRef.current) return;
    splitDragRef.current = null;
    setSplitResizing(false);
    persistTimelineSplitWidth(timelineSplitWidthRef.current);
  }, []);

  const handleSplitResizePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      endSplitResize();
    },
    [endSplitResize],
  );

  const resetTimelineSplitWidth = useCallback(() => {
    const next = clampTimelineSplitWidth(
      TIMELINE_SPLIT_DEFAULT,
      editorPaneWidth,
    );
    timelineSplitWidthRef.current = next;
    setTimelineSplitWidth(next);
    persistTimelineSplitWidth(next);
  }, [editorPaneWidth]);

  const canonicalScriptJson = useMemo(
    () => (script ? JSON.stringify(script, null, 2) : ""),
    [script],
  );
  const isJsonDirty = Boolean(script && jsonDraft !== canonicalScriptJson);
  const jsonSyntaxError = useMemo(
    () => (isJsonDirty ? parseJsonSyntaxError(jsonDraft) : null),
    [isJsonDirty, jsonDraft],
  );

  const requestLocateInJson = useCallback((target: JsonLocateTarget) => {
    locateSeqRef.current += 1;
    setLocateRequest({ target, seq: locateSeqRef.current });
  }, []);

  const locateCueInJson = useCallback(
    (cue: CueItem) => {
      if (cue.kind === "message") {
        requestLocateInJson({
          kind: "message",
          sceneId: cue.sceneId,
          messageId: cue.targetId,
          pairedLyricId: cue.pairedLyricId,
        });
      } else if (cue.kind === "lyric") {
        requestLocateInJson({ kind: "lyric", lyricId: cue.targetId });
      } else if (cue.kind === "effect") {
        requestLocateInJson({ kind: "effect", effectId: cue.targetId });
      }
    },
    [requestLocateInJson],
  );

  const locateSceneInJson = useCallback(
    (group: TimelineGroup) => {
      requestLocateInJson({
        kind: "scene",
        sceneId: group.sceneId,
        title: group.title,
      });
    },
    [requestLocateInJson],
  );

  /**
   * Conflict-safe script mutation: if the JSON editor has unapplied changes,
   * silently parses and merges valid JSON before applying the UI edit; blocks
   * and alerts if the JSON draft currently has syntax errors.
   */
  const applyScriptMutation = useCallback(
    (
      updater: (base: EpisodeScript) => EpisodeScript,
      notice?: string | ((next: EpisodeScript) => string),
    ): boolean => {
      const current = scriptRef.current;
      if (!current) return false;
      const draft = jsonDraftRef.current;
      const currentFormatted = JSON.stringify(current, null, 2);
      const dirty = draft !== currentFormatted;

      let base: EpisodeScript = current;
      if (dirty) {
        try {
          const parsed = JSON.parse(draft) as EpisodeScript;
          if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.scenes)) {
            throw new Error("根对象必须包含 scenes 数组");
          }
          base = parsed;
        } catch {
          setStatusText("JSON 存在语法错误，请先修复或放弃 JSON 修改");
          setJsonPaneOpen(true);
          persistJsonPaneOpen(true);
          if (!canSplitTimeline) {
            setNarrowSubView("json");
          }
          return false;
        }
      }

      const next = updater(base);
      const nextFormatted = JSON.stringify(next, null, 2);
      scriptRef.current = next;
      jsonDraftRef.current = nextFormatted;
      setScript(next);
      setJsonDraft(nextFormatted);

      const resolvedNotice =
        typeof notice === "function" ? notice(next) : notice;
      if (resolvedNotice) {
        setStatusText(
          dirty ? `${resolvedNotice}（已合并 JSON 修改）` : resolvedNotice,
        );
      } else if (dirty) {
        setStatusText("已合并 JSON 修改");
      }
      return true;
    },
    [canSplitTimeline],
  );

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
    setLocateRequest(null);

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
    if (!isTimelinePaneVisible || !highlightedCueKey || !autoFollow) return;
    scrollCueToCenter(highlightedCueKey);
  }, [isTimelinePaneVisible, highlightedCueKey, autoFollow, scrollCueToCenter]);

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

  const handleChangeStageMode = useCallback(
    (nextMode: StageMode) => {
      applyScriptMutation(
        (prev) => ({ ...prev, stageMode: nextMode }),
        nextMode === "strip"
          ? "已切换：爆款切片舞台（气泡即歌词）"
          : "已切换：全屏原生微信舞台",
      );
    },
    [applyScriptMutation],
  );

  const handleChangeStripWallpaper = useCallback(
    (nextWallpaper: StripWallpaperPreset) => {
      const label =
        STRIP_WALLPAPER_OPTIONS.find((o) => o.value === nextWallpaper)?.label ??
        nextWallpaper;
      applyScriptMutation(
        (prev) => ({ ...prev, stripWallpaper: nextWallpaper }),
        `切片壁纸已改为：${label}`,
      );
    },
    [applyScriptMutation],
  );

  const handleUpdateMessageStripConfig = useCallback(
    (
      sceneId: string,
      messageId: string,
      patch: Partial<Pick<ChatMessage, "motion" | "vfx" | "meme">>,
      notice: string,
    ) => {
      applyScriptMutation(
        (prev) => ({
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
        }),
        notice,
      );
    },
    [applyScriptMutation],
  );

  const firstSceneId = useMemo(() => {
    if (!script || script.scenes.length === 0) return null;
    return getSortedScenes(script)[0]?.id ?? null;
  }, [script]);

  const handleChangeSceneTransition = useCallback(
    (sceneId: string, nextTransition: SceneTransition) => {
      applyScriptMutation(
        (prev) => ({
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
        }),
        `切换风格已改为：${TRANSITION_LABELS[nextTransition]}`,
      );
    },
    [applyScriptMutation],
  );

  const handleRerollSceneTransition = useCallback(
    (sceneId: string) => {
      applyScriptMutation(
        (prev) => {
          const nextSeed = getNextTransitionSeed(prev.scenes, sceneId, prev.slug);
          return {
            ...prev,
            scenes: prev.scenes.map((s) =>
              s.id === sceneId
                ? { ...s, transition: "random" as const, transitionSeed: nextSeed }
                : s,
            ),
          };
        },
        (next) => {
          const resolved = resolveSceneTransitions(next.scenes, next.slug)[sceneId];
          return `已重新随机：${TRANSITION_LABELS[resolved]}`;
        },
      );
    },
    [applyScriptMutation],
  );

  const handleChangeEffectType = useCallback(
    (effectId: string, nextType: FeaturedCameraEffectType) => {
      applyScriptMutation(
        (prev) => {
          if (!prev.effects) return prev;
          return {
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
        },
        `特效已改为：${EFFECT_LABELS[nextType]}`,
      );
    },
    [applyScriptMutation],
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
      const formatted = JSON.stringify(next, null, 2);
      scriptRef.current = next;
      jsonDraftRef.current = formatted;
      setJsonDraft(formatted);
      return next;
    });
  }, []);

  const handleLyricPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      // Merge valid dirty JSON once before drag starts; block drag if JSON has syntax errors
      if (!applyScriptMutation((prev) => prev)) {
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      const latestPos =
        scriptRef.current?.lyricPosition ?? DEFAULT_LYRIC_POSITION;
      lyricDragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: latestPos.x,
        originY: latestPos.y,
      };
      setIsDraggingLyric(true);
    },
    [applyScriptMutation],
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
      applyScriptMutation(
        (prev) => ({ ...prev, lyricPosition: undefined }),
        "字幕位置已复位到默认位置",
      );
    },
    [applyScriptMutation],
  );

  const handleChangeLyricStyle = useCallback(
    (lyricId: string, nextStyle: LyricStyle) => {
      applyScriptMutation(
        (prev) => ({
          ...prev,
          lyrics: prev.lyrics.map((l) =>
            l.id === lyricId
              ? {
                  ...l,
                  style: nextStyle === "auto" ? undefined : nextStyle,
                }
              : l,
          ),
        }),
        `歌词动效已改为：${LYRIC_STYLE_LABELS[nextStyle]}`,
      );
    },
    [applyScriptMutation],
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

  const handleApplyJsonDraft = useCallback(() => {
    try {
      const parsed = JSON.parse(jsonDraftRef.current) as EpisodeScript;
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.scenes)) {
        setStatusText("JSON 结构错误：根对象必须包含 scenes 数组");
        return;
      }
      const formatted = JSON.stringify(parsed, null, 2);
      scriptRef.current = parsed;
      jsonDraftRef.current = formatted;
      setScript(parsed);
      setJsonDraft(formatted);
      setStatusText("已应用 JSON 修改到预览");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setStatusText(`JSON 语法错误: ${message}`);
    }
  }, []);

  const handleDiscardJsonDraft = useCallback(() => {
    const current = scriptRef.current;
    if (!current) return;
    const formatted = JSON.stringify(current, null, 2);
    jsonDraftRef.current = formatted;
    setJsonDraft(formatted);
    setStatusText("已放弃未应用的 JSON 修改");
  }, []);

  const toggleWechatTheme = () => {
    if (!projectSlug) return;
    const nextTheme: ThemeMode = wechatTheme === "light" ? "dark" : "light";
    if (script && !applyScriptMutation((prev) => ({ ...prev, theme: nextTheme }))) {
      return;
    }
    setWechatTheme(nextTheme);
    void api.projects
      .update(projectSlug, { wechatTheme: nextTheme })
      .then(() => refreshProjects())
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        setStatusText(`切换微信主题失败: ${message}`);
      });
  };

  const toggleSfx = () => {
    applyScriptMutation(
      (prev) => ({ ...prev, soundEffects: !prev.soundEffects }),
      (next) => `微信提示音：${next.soundEffects ? "开" : "关"}`,
    );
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
    locateCueInJson(targetCue);
    if (isTimelinePaneVisible) {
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
          enabled: isTimelinePaneVisible,
          handler: () => setCueFilter(filterVal),
        }),
      ),
      {
        key: "f",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        enabled: isTimelinePaneVisible,
        handler: () => {
          setAutoFollow(true);
          if (activePlaybackCueIdx >= 0 && cues[activePlaybackCueIdx]) {
            scrollCueToCenter(cues[activePlaybackCueIdx].key);
          }
        },
      },
      // JSON editor shortcuts (also handled inside CodeMirror when focused)
      {
        key: "Enter",
        mod: true,
        allowInInput: true,
        preventDefault: true,
        enabled: isJsonPaneVisible && !phoneLayout,
        handler: () => handleApplyJsonDraft(),
      },
      {
        key: "s",
        mod: true,
        shift: false,
        alt: false,
        allowInInput: true,
        preventDefault: true,
        enabled: isJsonPaneVisible && !phoneLayout,
        handler: () => handleApplyJsonDraft(),
      },
    ],
    { scope: "page", enabled: workspaceHotkeysEnabled },
  );

  useRegisterEpisodeActions(
    script && projectSlug && episodeSlug
      ? {
          getContext: () => {
            const versions = script.audioVersions ?? [];
            const activeAudioVersionId =
              script.activeAudioVersionId &&
              versions.some((v) => v.id === script.activeAudioVersionId)
                ? script.activeAudioVersionId
                : (versions.find((v) => v.src === script.audio)?.id ?? null);
            const activeWallpaper = script.stripWallpaper ?? "default";
            const wallpaperLabel =
              STRIP_WALLPAPER_OPTIONS.find((o) => o.value === activeWallpaper)
                ?.label ?? activeWallpaper;

            return {
              projectSlug,
              projectName: activeProject?.name ?? projectSlug,
              episodeSlug,
              episodeTitle: script.title || episodeSlug,
              activeTab: tab,
              jsonPaneOpen: isJsonPaneVisible,
              wechatTheme,
              soundEffects: Boolean(script.soundEffects),
              activeFrame,
              activeFrameLabel: activeFrameOption.label,
              playbackRate,
              stageMode: activeStageMode,
              stripWallpaper: activeWallpaper,
              stripWallpaperLabel: wallpaperLabel,
              isCustomLyricPosition,
              audioVersions: versions,
              activeAudioVersionId,
              hasExternalAudio: Boolean(script.audio && !activeAudioVersionId),
              hasLyrics:
                musicActionsRef.current?.hasLyrics() ??
                Boolean(
                  script.musicPrompt?.lyrics?.trim() ||
                    (script.lyrics?.length ?? 0) > 0,
                ),
            };
          },
          selectTab: handleSelectTab,
          toggleJsonPane,
          openExport: () => setExportDialogOpen(true),
          toggleWechatTheme,
          toggleSfx,
          selectFrame: (variant) => {
            handleSelectFrame(variant);
            const opt = IPHONE_FRAME_OPTIONS.find((o) => o.id === variant);
            if (opt) setStatusText(`手机边框：${opt.label}`);
          },
          selectPlaybackRate: (rate) => {
            setPlaybackRate(rate);
            setStatusText(`播放倍速：${rate}x`);
          },
          selectStageMode: handleChangeStageMode,
          selectStripWallpaper: handleChangeStripWallpaper,
          resetLyricPosition: handleResetLyricPosition,
          selectAudioVersion: (versionId) => {
            musicActionsRef.current?.selectAudioVersion(versionId);
          },
          copyFullMusicPrompt: () => {
            musicActionsRef.current?.copyFullPrompt();
            setStatusText("已复制完整音乐提示词");
          },
          copyMusicLyrics: () => {
            musicActionsRef.current?.copyLyrics();
            setStatusText("已复制歌词");
          },
          openFlowMusic: () => {
            musicActionsRef.current?.openFlowMusic();
          },
          uploadAudio: () => {
            musicActionsRef.current?.uploadAudio();
          },
          refreshAudioVersions: () => {
            musicActionsRef.current?.refreshAudioVersions();
          },
        }
      : null,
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
        <section
          ref={setEditorPaneEl}
          className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-background"
        >
          <Tabs
            value={tab}
            onValueChange={(val) => handleSelectTab(val as EpisodeTabId)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 md:px-4">
              <TabsList className="min-w-0 max-w-full overflow-x-auto">
                <TabsTrigger
                  value="timeline"
                  title={withShortcutTitle("剧本与时间轴", "alt+1")}
                >
                  <ListVideo className="size-3" />
                  剧本与时间轴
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
              </TabsList>

              <div className="flex min-w-0 items-center gap-2">
                {statusText && (
                  <span className="max-w-56 truncate text-[11px] text-muted-foreground">
                    {statusText}
                  </span>
                )}
                {isTimelinePaneVisible && !autoFollow && (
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
                {tab === "timeline" && canSplitTimeline && (
                  <Button
                    variant={jsonPaneOpen ? "secondary" : "outline"}
                    size="xs"
                    onClick={toggleJsonPane}
                    aria-pressed={jsonPaneOpen}
                    title={withShortcutTitle(
                      jsonPaneOpen ? "折叠剧本 JSON 面板" : "展开剧本 JSON 面板",
                      "alt+4",
                    )}
                    className="relative shrink-0"
                  >
                    <Code2 className="size-3" />
                    <span>JSON</span>
                    {!jsonPaneOpen && (jsonSyntaxError || isJsonDirty) && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-1.5 rounded-full",
                          jsonSyntaxError ? "bg-destructive" : "bg-amber-500",
                        )}
                      />
                    )}
                    <ShortcutKbd keys="alt+4" />
                  </Button>
                )}
                {tab === "timeline" && !canSplitTimeline && (
                  <div
                    role="group"
                    aria-label="切换时间轴与剧本 JSON"
                    className="inline-flex h-7 shrink-0 items-center rounded-md border border-border bg-muted/40 p-0.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => setNarrowSubView("timeline")}
                      className={cn(
                        "inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors",
                        narrowSubView === "timeline"
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <ListVideo className="size-3" />
                      时间轴
                    </button>
                    <button
                      type="button"
                      onClick={() => setNarrowSubView("json")}
                      title={withShortcutTitle("切换剧本 JSON", "alt+4")}
                      className={cn(
                        "inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors",
                        narrowSubView === "json"
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Code2 className="size-3" />
                      JSON
                      {(jsonSyntaxError || isJsonDirty) && (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 rounded-full",
                            jsonSyntaxError ? "bg-destructive" : "bg-amber-500",
                          )}
                        />
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>

            <TabsContent
              value="timeline"
              className="flex min-h-0 flex-1 overflow-hidden p-3 md:p-4"
            >
              {canSplitTimeline ? (
                <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                  <div
                    className={cn(
                      "flex min-h-0 min-w-0 flex-col overflow-hidden",
                      jsonPaneOpen ? "shrink-0" : "w-full max-w-[700px]",
                    )}
                    style={
                      jsonPaneOpen
                        ? { width: effectiveTimelineSplitWidth }
                        : undefined
                    }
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
                      onSelectCue={locateCueInJson}
                      onSelectScene={locateSceneInJson}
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
                  </div>

                  {jsonPaneOpen && (
                    <>
                      <div
                        role="separator"
                        aria-orientation="vertical"
                        aria-label="调整时间轴与 JSON 宽度"
                        aria-valuemin={TIMELINE_SPLIT_MIN}
                        aria-valuemax={TIMELINE_SPLIT_MAX}
                        aria-valuenow={effectiveTimelineSplitWidth}
                        title="拖动调整宽度，双击恢复默认"
                        onPointerDown={handleSplitResizePointerDown}
                        onPointerMove={handleSplitResizePointerMove}
                        onPointerUp={handleSplitResizePointerUp}
                        onPointerCancel={handleSplitResizePointerUp}
                        onDoubleClick={resetTimelineSplitWidth}
                        className="group mx-1 flex w-2 shrink-0 cursor-col-resize touch-none items-center justify-center"
                      >
                        <div
                          className={cn(
                            "h-full w-0.5 rounded-full bg-border/60 transition-colors group-hover:bg-primary/50",
                            splitResizing && "bg-primary",
                          )}
                        />
                      </div>

                      <ScriptJsonEditor
                        value={jsonDraft}
                        onChange={setJsonDraft}
                        studioTheme={studioTheme}
                        readOnly={phoneLayout}
                        dirty={isJsonDirty}
                        syntaxError={jsonSyntaxError}
                        locateRequest={locateRequest}
                        onApply={handleApplyJsonDraft}
                        onDiscard={handleDiscardJsonDraft}
                        onCollapse={() => {
                          setJsonPaneOpen(false);
                          persistJsonPaneOpen(false);
                        }}
                      />
                    </>
                  )}
                </div>
              ) : narrowSubView === "timeline" ? (
                <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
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
                    onSelectCue={locateCueInJson}
                    onSelectScene={locateSceneInJson}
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
                </div>
              ) : (
                <ScriptJsonEditor
                  value={jsonDraft}
                  onChange={setJsonDraft}
                  studioTheme={studioTheme}
                  readOnly={phoneLayout}
                  dirty={isJsonDirty}
                  syntaxError={jsonSyntaxError}
                  locateRequest={locateRequest}
                  onApply={handleApplyJsonDraft}
                  onDiscard={handleDiscardJsonDraft}
                />
              )}
            </TabsContent>

            <TabsContent
              value="music-prompt"
              keepMounted
              className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 [&[hidden]]:hidden"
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
                  actionsRef={musicActionsRef}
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
