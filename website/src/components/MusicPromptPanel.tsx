import {
  buildFlowMusicHandoffUrl,
  buildPromptFromStylePreset,
  composeMusicGenerationPrompt,
  DEFAULT_FEATURED_MUSIC_PRESET_IDS,
  findMusicStylePreset,
  getMusicStyleShortName,
  getSortedScenes,
  MUSIC_STYLE_PRESETS,
  type AudioVersion,
  type ChatMessage,
  type EpisodeScript,
  type FlowMusicBatchJobItem,
  type MusicPromptConfig,
  type MusicStylePreset,
} from "@chatbeat/shared";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Loader2,
  Music,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  VolumeX,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import gfmIcon from "@/assets/gfm-icon-4c.png";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ShortcutKbd } from "@/components/ui/kbd";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useHotkeys } from "@/hooks/useHotkeys";
import { episodeKeyOf } from "@/hooks/useStudioNotifications";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { api } from "@/lib/api";
import {
  launchFlowMusicJobsViaExtension,
  pingChatBeatExtension,
} from "@/lib/extensionBridge";
import { withShortcutTitle } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

const BACKFILL_POLL_INTERVAL_MS = 5_000;
const BACKFILL_POLL_DURATION_MS = 180_000;
const SELECTED_SLOTS_STORAGE_KEY = "chatbeat:musicStyleSelectedSlots:v1";

export function GoogleFlowMusicLogo({ className }: { className?: string }) {
  return (
    <img
      src={gfmIcon}
      alt=""
      aria-hidden="true"
      className={cn("size-5 shrink-0 rounded-[4px] object-contain", className)}
    />
  );
}

export interface MusicPromptPanelActions {
  copyFullPrompt: () => void;
  copyLyrics: () => void;
  openFlowMusic: () => void;
  uploadAudio: () => void;
  refreshAudioVersions: () => void;
  selectAudioVersion: (versionId: string | null) => void;
  hasLyrics: () => boolean;
}

interface MusicPromptPanelProps {
  projectSlug: string;
  episodeSlug: string;
  episodeBaseUrl: string;
  script: EpisodeScript;
  onChangeScript: (next: EpisodeScript) => void;
  onPersistScript: (next: EpisodeScript, statusMsg?: string) => Promise<void>;
  isVideoPlaying: boolean;
  onPauseVideo: () => void;
  active?: boolean;
  auditionSpaceHandlerRef?: React.MutableRefObject<(() => boolean) | null>;
  actionsRef?: React.MutableRefObject<MusicPromptPanelActions | null>;
}

interface StyleCardItem {
  slotIndex: number;
  /** "custom" when carrying the episode's own custom prompt, or a MusicStylePreset.id */
  presetId: string;
  name: string;
  shortName: string;
  bpm?: number;
  prompt: string;
  isEpisodeCustom?: boolean;
}

function readSavedSelectedSlots(): number[] {
  try {
    const raw = localStorage.getItem(SELECTED_SLOTS_STORAGE_KEY);
    if (!raw) return [0];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [0];
    const valid = Array.from(
      new Set(
        parsed
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 0 && n <= 2),
      ),
    ).sort((a, b) => a - b);
    return valid.length > 0 ? valid : [0];
  } catch {
    return [0];
  }
}

function persistSelectedSlots(indices: number[]): void {
  try {
    localStorage.setItem(SELECTED_SLOTS_STORAGE_KEY, JSON.stringify(indices));
  } catch {
    // Ignore storage errors
  }
}

function buildInitialStyleCards(script: EpisodeScript): StyleCardItem[] {
  const durationSec = script.durationSec || 75;
  const featuredPresets = DEFAULT_FEATURED_MUSIC_PRESET_IDS.map((id) =>
    MUSIC_STYLE_PRESETS.find((p) => p.id === id),
  ).filter((p): p is MusicStylePreset => Boolean(p));

  const existingPrompt = script.musicPrompt?.prompt?.trim() ?? "";
  const existingStyle = script.musicPrompt?.style?.trim() ?? "";
  const existingBpm = script.musicPrompt?.bpm;

  if (!existingPrompt) {
    return featuredPresets.slice(0, 3).map((preset, idx) => ({
      slotIndex: idx,
      presetId: preset.id,
      name: preset.name,
      shortName: preset.shortName,
      bpm: preset.bpm,
      prompt: buildPromptFromStylePreset(preset, durationSec),
    }));
  }

  const matchedPreset = findMusicStylePreset(existingStyle);
  const firstCard: StyleCardItem = matchedPreset
    ? {
        slotIndex: 0,
        presetId: matchedPreset.id,
        name: matchedPreset.name,
        shortName: matchedPreset.shortName,
        bpm: existingBpm ?? matchedPreset.bpm,
        prompt: existingPrompt,
      }
    : {
        slotIndex: 0,
        presetId: "custom",
        name: existingStyle || "本集定制风格",
        shortName: getMusicStyleShortName(existingStyle) || "本集定制",
        bpm: existingBpm,
        prompt: existingPrompt,
        isEpisodeCustom: true,
      };

  const remainingPresets = [
    ...featuredPresets,
    ...MUSIC_STYLE_PRESETS.filter(
      (p) => !featuredPresets.some((f) => f.id === p.id),
    ),
  ].filter((p) => p.id !== firstCard.presetId);

  const cards: StyleCardItem[] = [firstCard];
  for (let i = 0; i < 2; i++) {
    const preset = remainingPresets[i];
    if (!preset) break;
    cards.push({
      slotIndex: i + 1,
      presetId: preset.id,
      name: preset.name,
      shortName: preset.shortName,
      bpm: preset.bpm,
      prompt: buildPromptFromStylePreset(preset, durationSec),
    });
  }
  return cards;
}

function formatMinuteSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

/** Probe an uploaded audio file's duration in seconds using a detached HTMLAudioElement. */
function probeAudioDuration(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;

    const finish = (dur: number | undefined) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.src = "";
      URL.revokeObjectURL(objectUrl);
      resolve(dur);
    };

    const timer = window.setTimeout(() => finish(undefined), 5000);
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      const dur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.round(audio.duration * 10) / 10
          : undefined;
      finish(dur);
    };
    audio.onerror = () => finish(undefined);
    audio.src = objectUrl;
  });
}

function resolveAudioUrl(src: string, episodeBaseUrl: string): string {
  if (
    src.startsWith("http") ||
    src.startsWith("/") ||
    src.startsWith("data:") ||
    src.startsWith("blob:")
  ) {
    return src;
  }
  return `${episodeBaseUrl}/${src}`;
}

/** Strip WeChat bracket emoji tokens like [旺柴] / [裂开] so the AI singer won't vocalize them. */
function cleanLyricText(raw: string): string {
  return raw
    .replace(/\[[^\]\n]{1,8}\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function messageToLyricLine(msg: ChatMessage): string | null {
  switch (msg.type) {
    case "text":
      return cleanLyricText(msg.text) || null;
    case "voice":
      return msg.transcript ? cleanLyricText(msg.transcript) || null : null;
    case "image":
      return msg.caption ? cleanLyricText(msg.caption) || null : null;
    case "red-packet":
      return cleanLyricText(msg.title) || null;
    case "transfer": {
      const note = msg.note ? cleanLyricText(msg.note) : "";
      if (note) return note;
      return msg.amount ? `转账 ${msg.amount}` : null;
    }
    case "time-divider":
    case "recall":
      return null;
  }
}

interface MappedLyricsResult {
  text: string;
  sectionCount: number;
  lineCount: number;
}

function sampleLinesByRatio(lines: string[], ratio: number): string[] {
  if (ratio >= 1 || lines.length <= 1) return lines;
  const targetCount = Math.max(1, Math.round(lines.length * ratio));
  if (targetCount >= lines.length) return lines;

  const picked: string[] = [];
  for (let i = 0; i < targetCount; i++) {
    const idx =
      targetCount === 1
        ? 0
        : Math.round((i * (lines.length - 1)) / (targetCount - 1));
    picked.push(lines[idx]);
  }
  return picked;
}

function countLyricStats(text: string): {
  sectionCount: number;
  lineCount: number;
} {
  let sectionCount = 0;
  let lineCount = 0;
  for (const rawLine of text.split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^\[[^\]]+\]$/.test(trimmed)) {
      sectionCount += 1;
    } else {
      lineCount += 1;
    }
  }
  return { sectionCount, lineCount };
}

export function extractLyricsFromScript(
  script: EpisodeScript,
  sampleRatio = 0.5,
): MappedLyricsResult {
  const scenes = getSortedScenes(script);
  const effects = script.effects ?? [];

  const blocks: string[] = [];
  let verseCount = 0;
  let lineCount = 0;

  scenes.forEach((scene, idx) => {
    const allLines = scene.messages
      .map(messageToLyricLine)
      .filter((line): line is string => Boolean(line));

    const lines = sampleLinesByRatio(allLines, sampleRatio);

    if (lines.length === 0) return;

    const endTime =
      idx + 1 < scenes.length ? scenes[idx + 1].startTime : script.durationSec;
    const sceneEffects = effects.filter(
      (e) => e.startTime >= scene.startTime && e.startTime < endTime,
    );
    const hasDrop = sceneEffects.some(
      (e) => e.type === "beat-pulse" || e.type === "flash",
    );
    const hasTension = sceneEffects.some(
      (e) => e.type === "heartbeat" || e.type === "glitch",
    );

    let tag: string;
    if (idx === 0) {
      verseCount += 1;
      tag = "[Verse 1]";
    } else if (idx === scenes.length - 1) {
      tag = "[Final Chorus]";
    } else if (hasTension && !hasDrop) {
      tag = "[Bridge]";
    } else if (hasDrop) {
      tag = "[Chorus]";
    } else if (idx === 1 && scenes.length >= 4) {
      tag = "[Pre-Chorus]";
    } else {
      verseCount += 1;
      tag = `[Verse ${verseCount}]`;
    }

    lineCount += lines.length;
    blocks.push(`${tag}\n${lines.join("\n")}`);
  });

  return {
    text: blocks.join("\n\n"),
    sectionCount: blocks.length,
    lineCount,
  };
}

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    document.body.removeChild(textarea);
  }
}

export function MusicPromptPanel({
  projectSlug,
  episodeSlug,
  episodeBaseUrl,
  script,
  onChangeScript,
  onPersistScript,
  isVideoPlaying,
  onPauseVideo,
  active = true,
  auditionSpaceHandlerRef,
  actionsRef,
}: MusicPromptPanelProps) {
  const { notifications } = useWorkspaceContext();

  const [copiedCardIdx, setCopiedCardIdx] = useState<number | null>(null);
  const [copiedLyrics, setCopiedLyrics] = useState(false);

  // 3-style cards state
  const [styleCards, setStyleCards] = useState<StyleCardItem[]>(() =>
    buildInitialStyleCards(script),
  );
  const [selectedSlots, setSelectedSlots] = useState<number[]>(() =>
    readSavedSelectedSlots(),
  );
  const [expandedSlot, setExpandedSlot] = useState<number | null>(null);
  const [launchingJobs, setLaunchingJobs] = useState(false);
  const [extConnected, setExtConnected] = useState<boolean | null>(null);

  // Audio upload & version management state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const auditionAudioRef = useRef<HTMLAudioElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [refreshingAudio, setRefreshingAudio] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [backfillPolling, setBackfillPolling] = useState(false);
  const pollTimerRef = useRef<number | null>(null);
  const pollDeadlineRef = useRef<number>(0);
  const scriptRef = useRef(script);
  scriptRef.current = script;

  // Rebuild style cards when switching episode
  const episodeKey = episodeKeyOf(projectSlug, episodeSlug);
  const lastEpisodeKeyRef = useRef(episodeKey);
  useEffect(() => {
    if (lastEpisodeKeyRef.current !== episodeKey) {
      lastEpisodeKeyRef.current = episodeKey;
      setStyleCards(buildInitialStyleCards(scriptRef.current));
      setExpandedSlot(null);
    }
  }, [episodeKey]);

  // Probe ChatBeat extension availability once
  useEffect(() => {
    let alive = true;
    void pingChatBeatExtension(600).then((res) => {
      if (alive) setExtConnected(res.installed);
    });
    return () => {
      alive = false;
    };
  }, []);

  const stopBackfillPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    pollDeadlineRef.current = 0;
    setBackfillPolling(false);
  }, []);

  // Standalone audio audition state
  const [auditionId, setAuditionId] = useState<string | null>(null);
  const [auditionPlaying, setAuditionPlaying] = useState(false);
  const [auditionTime, setAuditionTime] = useState(0);
  const [auditionDuration, setAuditionDuration] = useState(0);

  // Inline rename / note edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editNote, setEditNote] = useState("");

  const audioVersions = useMemo(
    () => [...(script.audioVersions ?? [])].sort((a, b) => a.version - b.version),
    [script.audioVersions],
  );

  const newVersionIdSet = useMemo(() => {
    const ids = notifications.newVersionIdsByEpisode[episodeKey] ?? [];
    return new Set(ids);
  }, [notifications.newVersionIdsByEpisode, episodeKey]);

  const activeVersionId = useMemo(() => {
    if (!script.audio) return null;
    if (
      script.activeAudioVersionId &&
      audioVersions.some((v) => v.id === script.activeAudioVersionId)
    ) {
      return script.activeAudioVersionId;
    }
    const matched = audioVersions.find((v) => v.src === script.audio);
    return matched?.id ?? null;
  }, [script.audio, script.activeAudioVersionId, audioVersions]);

  const activeVersion = useMemo(
    () => audioVersions.find((v) => v.id === activeVersionId) ?? null,
    [audioVersions, activeVersionId],
  );

  const hasLegacyExternalAudio = Boolean(script.audio && !activeVersion);

  const handleRefreshAudioVersions = useCallback(
    async (silent = false): Promise<number> => {
      if (!silent) setRefreshingAudio(true);
      try {
        const remote = await api.episodes.getAudioVersions(projectSlug, episodeSlug);
        const latest = scriptRef.current;
        const localVersions = latest.audioVersions ?? [];
        const localIds = new Set(localVersions.map((v) => v.id));
        const remoteVersions = remote.audioVersions ?? [];

        const addedVersions = remoteVersions.filter((v) => !localIds.has(v.id));
        const changed =
          addedVersions.length > 0 ||
          remoteVersions.length !== localVersions.length ||
          remoteVersions.some((v, idx) => localVersions[idx]?.id !== v.id);

        if (changed) {
          const shouldAdoptRemoteActive = !latest.audio && Boolean(remote.audio);
          onChangeScript({
            ...latest,
            audioVersions: remoteVersions,
            ...(shouldAdoptRemoteActive
              ? {
                  audio: remote.audio,
                  activeAudioVersionId: remote.activeAudioVersionId || undefined,
                }
              : {}),
          });
          if (addedVersions.length > 0) {
            setSyncNotice(
              `检测到 ${addedVersions.length} 首新回填配乐（${addedVersions.map((v) => v.label).join("、")}），已加入版本列表`,
            );
          } else if (!silent) {
            setSyncNotice("配乐版本列表已同步为最新状态");
          }
        } else if (!silent) {
          setSyncNotice("当前已是最新配乐版本");
        }
        return addedVersions.length;
      } catch (err) {
        if (!silent) {
          setUploadError(
            `刷新配乐版本失败：${err instanceof Error ? err.message : String(err)}`,
          );
        }
        return 0;
      } finally {
        if (!silent) setRefreshingAudio(false);
      }
    },
    [projectSlug, episodeSlug, onChangeScript],
  );

  // Instant refresh when SSE broadcasts a new audio version for this episode
  useEffect(() => {
    return notifications.subscribeAudioVersionAdded((ev) => {
      if (ev.projectSlug === projectSlug && ev.episodeSlug === episodeSlug) {
        void handleRefreshAudioVersions(true);
      }
    });
  }, [notifications, projectSlug, episodeSlug, handleRefreshAudioVersions]);

  const startBackfillPolling = useCallback(() => {
    stopBackfillPolling();
    pollDeadlineRef.current = Date.now() + BACKFILL_POLL_DURATION_MS;
    setBackfillPolling(true);
    pollTimerRef.current = window.setInterval(() => {
      if (Date.now() >= pollDeadlineRef.current) {
        stopBackfillPolling();
        return;
      }
      void handleRefreshAudioVersions(true);
    }, BACKFILL_POLL_INTERVAL_MS);
  }, [handleRefreshAudioVersions, stopBackfillPolling]);

  // Auto-refresh audio versions when user returns to this browser tab
  useEffect(() => {
    const onFocus = () => {
      void handleRefreshAudioVersions(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void handleRefreshAudioVersions(true);
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [handleRefreshAudioVersions]);

  useEffect(() => {
    setSyncNotice(null);
    stopBackfillPolling();
    return () => {
      stopBackfillPolling();
    };
  }, [projectSlug, episodeSlug, stopBackfillPolling]);

  // Stop standalone audition if left video player starts playing or tab becomes inactive
  useEffect(() => {
    if ((isVideoPlaying || !active) && auditionAudioRef.current) {
      auditionAudioRef.current.pause();
      auditionAudioRef.current.src = "";
      auditionAudioRef.current = null;
      setAuditionId(null);
      setAuditionPlaying(false);
      setAuditionTime(0);
      setAuditionDuration(0);
    }
  }, [isVideoPlaying, active]);

  // Cleanup standalone audio on unmount or episode switch
  useEffect(() => {
    return () => {
      if (auditionAudioRef.current) {
        auditionAudioRef.current.pause();
        auditionAudioRef.current.src = "";
        auditionAudioRef.current = null;
      }
      setAuditionId(null);
      setAuditionPlaying(false);
      setAuditionTime(0);
      setAuditionDuration(0);
    };
  }, [projectSlug, episodeSlug]);

  const stopAudition = () => {
    if (auditionAudioRef.current) {
      auditionAudioRef.current.pause();
      auditionAudioRef.current.src = "";
      auditionAudioRef.current = null;
    }
    setAuditionId(null);
    setAuditionPlaying(false);
    setAuditionTime(0);
    setAuditionDuration(0);
  };

  const handleToggleAudition = (version: AudioVersion) => {
    notifications.clearNewVersionsForEpisode(projectSlug, episodeSlug, version.id);

    if (auditionId === version.id && auditionAudioRef.current) {
      if (auditionPlaying) {
        auditionAudioRef.current.pause();
        setAuditionPlaying(false);
      } else {
        onPauseVideo();
        void auditionAudioRef.current.play().then(() => {
          setAuditionPlaying(true);
        });
      }
      return;
    }

    onPauseVideo();
    if (auditionAudioRef.current) {
      auditionAudioRef.current.pause();
      auditionAudioRef.current.src = "";
    }

    const url = resolveAudioUrl(version.src, episodeBaseUrl);
    const audio = new Audio(url);
    auditionAudioRef.current = audio;
    setAuditionId(version.id);
    setAuditionTime(0);
    setAuditionDuration(version.durationSec ?? 0);

    audio.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setAuditionDuration(audio.duration);
      }
    });
    audio.addEventListener("timeupdate", () => {
      setAuditionTime(audio.currentTime);
    });
    audio.addEventListener("ended", () => {
      setAuditionPlaying(false);
      setAuditionTime(0);
    });
    audio.addEventListener("error", () => {
      setAuditionPlaying(false);
      setUploadError(`无法播放 ${version.label}，请检查音频文件是否存在`);
    });

    void audio
      .play()
      .then(() => {
        setAuditionPlaying(true);
      })
      .catch(() => {
        setAuditionPlaying(false);
      });
  };

  const currentConfig: MusicPromptConfig = useMemo(() => {
    if (script.musicPrompt) {
      return script.musicPrompt;
    }
    return { prompt: "" };
  }, [script.musicPrompt]);

  const autoLyricsData = useMemo(
    () => extractLyricsFromScript(script, 0.5),
    [script],
  );

  const hasCustomLyrics = typeof script.musicPrompt?.lyrics === "string";
  const activeLyricsText = hasCustomLyrics
    ? script.musicPrompt?.lyrics ?? ""
    : autoLyricsData.text;

  const lyricsStats = useMemo(
    () => countLyricStats(activeLyricsText),
    [activeLyricsText],
  );

  const primarySelectedCard = useMemo(() => {
    const firstIdx = selectedSlots[0] ?? 0;
    return styleCards[firstIdx] ?? styleCards[0];
  }, [selectedSlots, styleCards]);

  const updateMusicPrompt = (nextConfig: MusicPromptConfig) => {
    onChangeScript({
      ...script,
      musicPrompt: nextConfig,
    });
  };

  const toggleSlotSelected = (slotIndex: number) => {
    setSelectedSlots((prev) => {
      const has = prev.includes(slotIndex);
      const next = has
        ? prev.filter((i) => i !== slotIndex)
        : [...prev, slotIndex].sort((a, b) => a - b);
      if (next.length > 0) {
        persistSelectedSlots(next);
      }
      return next;
    });
  };

  const handleSelectAllOrSingle = () => {
    const next =
      selectedSlots.length >= styleCards.length
        ? [0]
        : styleCards.map((_, i) => i);
    setSelectedSlots(next);
    persistSelectedSlots(next);
  };

  const handleChangeCardPreset = (slotIndex: number, nextPresetId: string) => {
    const durationSec = script.durationSec || 75;
    setStyleCards((prev) =>
      prev.map((card, idx) => {
        if (idx !== slotIndex) return card;
        if (nextPresetId === "custom") {
          const origStyle = script.musicPrompt?.style?.trim() || "本集定制风格";
          return {
            ...card,
            presetId: "custom",
            name: origStyle,
            shortName: getMusicStyleShortName(origStyle) || "本集定制",
            bpm: script.musicPrompt?.bpm,
            prompt: script.musicPrompt?.prompt || card.prompt,
            isEpisodeCustom: true,
          };
        }
        const preset = MUSIC_STYLE_PRESETS.find((p) => p.id === nextPresetId);
        if (!preset) return card;
        const nextPrompt = buildPromptFromStylePreset(preset, durationSec);
        if (slotIndex === 0) {
          updateMusicPrompt({
            ...currentConfig,
            bpm: preset.bpm,
            style: preset.name,
            prompt: nextPrompt,
            lyrics: activeLyricsText,
          });
        }
        return {
          ...card,
          presetId: preset.id,
          name: preset.name,
          shortName: preset.shortName,
          bpm: preset.bpm,
          prompt: nextPrompt,
          isEpisodeCustom: false,
        };
      }),
    );
  };

  const handleEditCardPrompt = (slotIndex: number, nextPrompt: string) => {
    setStyleCards((prev) =>
      prev.map((card, idx) =>
        idx === slotIndex ? { ...card, prompt: nextPrompt } : card,
      ),
    );
    if (slotIndex === 0) {
      const card0 = styleCards[0];
      updateMusicPrompt({
        ...currentConfig,
        bpm: card0?.bpm ?? currentConfig.bpm,
        style: card0?.name ?? currentConfig.style,
        prompt: nextPrompt,
        lyrics: activeLyricsText,
      });
    }
  };

  const handleCopyCard = async (slotIndex: number) => {
    const card = styleCards[slotIndex];
    if (!card) return;
    const full = composeMusicGenerationPrompt(card.prompt, activeLyricsText);
    if (!full) return;
    await copyTextToClipboard(full);
    setCopiedCardIdx(slotIndex);
    window.setTimeout(() => {
      setCopiedCardIdx((cur) => (cur === slotIndex ? null : cur));
    }, 1800);
  };

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setUploading(true);
    setUploadError(null);

    try {
      const existingVersions = script.audioVersions ?? [];
      let nextVersionNum =
        existingVersions.reduce((max, v) => Math.max(max, v.version), 0) + 1;
      const added: AudioVersion[] = [];

      for (const file of files) {
        const versionNum = nextVersionNum;
        nextVersionNum += 1;

        const [uploaded, durationSec] = await Promise.all([
          api.episodes.uploadAudio(projectSlug, episodeSlug, file, versionNum),
          probeAudioDuration(file),
        ]);

        const shortId = Math.random().toString(36).slice(2, 8);
        const styleShort = primarySelectedCard?.shortName;
        added.push({
          id: `v${versionNum}-${shortId}`,
          version: versionNum,
          label: styleShort ? `V${versionNum} · ${styleShort}` : `V${versionNum}`,
          src: uploaded.src,
          filename: uploaded.filename,
          style: styleShort || primarySelectedCard?.name,
          bpm: primarySelectedCard?.bpm,
          durationSec,
          createdAt: new Date().toISOString(),
        });
      }

      if (added.length > 0) {
        const latest = added[added.length - 1];
        const nextVersions = [...existingVersions, ...added];
        const nextScript: EpisodeScript = {
          ...script,
          audio: latest.src,
          audioVersions: nextVersions,
          activeAudioVersionId: latest.id,
        };
        await onPersistScript(
          nextScript,
          added.length === 1
            ? `已上传并切换到 ${latest.label}`
            : `已上传 ${added.length} 个版本，当前生效：${latest.label}`,
        );
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleSelectVersion = async (version: AudioVersion) => {
    notifications.clearNewVersionsForEpisode(projectSlug, episodeSlug, version.id);
    if (activeVersionId === version.id && script.audio === version.src) return;
    if (auditionPlaying) {
      stopAudition();
    }
    const nextScript: EpisodeScript = {
      ...script,
      audio: version.src,
      activeAudioVersionId: version.id,
    };
    await onPersistScript(nextScript, `已切换配乐：${version.label}`);
  };

  const handleSelectNoAudio = async () => {
    if (!script.audio && !script.activeAudioVersionId) return;
    const nextScript: EpisodeScript = {
      ...script,
      audio: undefined,
      activeAudioVersionId: undefined,
    };
    await onPersistScript(nextScript, "已切换为无配乐");
  };

  const handleStartEdit = (version: AudioVersion) => {
    setEditingId(version.id);
    setEditLabel(version.label);
    setEditNote(version.note ?? "");
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditLabel("");
    setEditNote("");
  };

  const handleCommitEdit = async (versionId: string) => {
    const trimmedLabel = editLabel.trim();
    const trimmedNote = editNote.trim();
    const target = audioVersions.find((v) => v.id === versionId);
    if (!target) {
      handleCancelEdit();
      return;
    }

    const nextLabel = trimmedLabel || `V${target.version}`;
    const nextNote = trimmedNote || undefined;
    const unchanged =
      nextLabel === target.label && (target.note ?? undefined) === nextNote;
    handleCancelEdit();
    if (unchanged) return;

    const nextVersions = (script.audioVersions ?? []).map((v) =>
      v.id === versionId ? { ...v, label: nextLabel, note: nextNote } : v,
    );
    await onPersistScript(
      {
        ...script,
        audioVersions: nextVersions,
      },
      `已更新 ${nextLabel}`,
    );
  };

  const handleDeleteVersion = async (version: AudioVersion) => {
    setDeletingId(version.id);
    setUploadError(null);
    try {
      if (auditionId === version.id) {
        stopAudition();
      }
      await api.episodes.deleteAudio(projectSlug, episodeSlug, version.src);
      notifications.clearNewVersionsForEpisode(projectSlug, episodeSlug, version.id);

      const remaining = (script.audioVersions ?? []).filter(
        (v) => v.id !== version.id,
      );
      const wasActive =
        activeVersionId === version.id || script.audio === version.src;

      let nextAudio = script.audio;
      let nextActiveId = script.activeAudioVersionId;
      if (wasActive) {
        const fallback =
          remaining.length > 0 ? remaining[remaining.length - 1] : null;
        nextAudio = fallback?.src;
        nextActiveId = fallback?.id;
      }

      const nextScript: EpisodeScript = {
        ...script,
        audio: nextAudio,
        audioVersions: remaining,
        activeAudioVersionId: nextActiveId,
      };
      await onPersistScript(nextScript, `已删除 ${version.label}`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingId(null);
    }
  };

  const handleGenerateSelectedStyles = async () => {
    const chosenCards = selectedSlots
      .map((idx) => styleCards[idx])
      .filter((c): c is StyleCardItem => Boolean(c));

    if (chosenCards.length === 0) {
      setUploadError("请至少勾选 1 种音乐风格");
      return;
    }

    setLaunchingJobs(true);
    setUploadError(null);

    const primary = chosenCards[0];
    const primaryFull = composeMusicGenerationPrompt(
      primary.prompt,
      activeLyricsText,
    );
    if (primaryFull) {
      void copyTextToClipboard(primaryFull);
    }

    // Best-effort persist primary style & lyrics to episode
    const configToPersist: MusicPromptConfig = {
      ...currentConfig,
      bpm: primary.bpm,
      style: primary.name,
      prompt: primary.prompt,
      lyrics: activeLyricsText,
    };
    void api.episodes
      .patchMusicPrompt(projectSlug, episodeSlug, configToPersist)
      .catch(() => {
        // Best-effort save
      });

    const jobs: FlowMusicBatchJobItem[] = chosenCards.map((card, idx) => ({
      jobId: `job-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      projectSlug,
      episodeSlug,
      episodeTitle: script.title || episodeSlug,
      styleId: card.presetId,
      styleName: card.name,
      styleShortName: card.shortName,
      bpm: card.bpm,
      promptText: composeMusicGenerationPrompt(card.prompt, activeLyricsText),
      webUrl: window.location.origin,
      autoClose: true,
    }));

    try {
      const res = await launchFlowMusicJobsViaExtension(jobs, 2500);
      if (res.ok) {
        setExtConnected(true);
        notifications.registerOptimisticJobs(jobs);
        setSyncNotice(
          `已在后台错峰开启 ${res.launchedCount} 个 Flow Music 标签页（${chosenCards.map((c) => c.shortName).join("、")}），完成后自动回传、关闭标签页并通知你`,
        );
        return;
      }

      // Extension missing or not reloaded -> graceful single-tab fallback
      setExtConnected(false);
      const handoffUrl = buildFlowMusicHandoffUrl({
        projectSlug,
        episodeSlug,
        webUrl: window.location.origin,
        autoRun: true,
        autoClose: true,
      });
      window.open(handoffUrl, "_blank", "noopener,noreferrer");
      startBackfillPolling();
      setSyncNotice(
        chosenCards.length > 1
          ? `未检测到新版 ChatBeat 扩展（请先加载或在 chrome://extensions 刷新扩展），已降级仅单开「${primary.shortName}」1 个标签页`
          : `未检测到新版扩展桥接，已在新标签页打开「${primary.shortName}」并复制完整提示词`,
      );
    } finally {
      setLaunchingJobs(false);
    }
  };

  const handleCopyLyrics = async () => {
    if (!activeLyricsText.trim()) return;
    await copyTextToClipboard(activeLyricsText);
    setCopiedLyrics(true);
    window.setTimeout(() => setCopiedLyrics(false), 1800);
  };

  const handleResampleLyrics = () => {
    updateMusicPrompt({
      ...currentConfig,
      bpm: primarySelectedCard?.bpm ?? currentConfig.bpm,
      style: primarySelectedCard?.name ?? currentConfig.style,
      lyrics: autoLyricsData.text,
    });
  };

  // Expose Space handler so EpisodeWorkspacePage prioritizes toggling an active audition track.
  useEffect(() => {
    if (!auditionSpaceHandlerRef) return;
    auditionSpaceHandlerRef.current = () => {
      if (!active || !auditionId) return false;
      const version = audioVersions.find((v) => v.id === auditionId);
      if (!version) return false;
      handleToggleAudition(version);
      return true;
    };
    return () => {
      auditionSpaceHandlerRef.current = null;
    };
  });

  // Expose imperative actions for CommandPalette / workspace-level triggers.
  useEffect(() => {
    if (!actionsRef) return;
    actionsRef.current = {
      copyFullPrompt: () => {
        const idx = selectedSlots[0] ?? 0;
        void handleCopyCard(idx);
      },
      copyLyrics: () => {
        void handleCopyLyrics();
      },
      openFlowMusic: () => {
        if (!launchingJobs && selectedSlots.length > 0) {
          void handleGenerateSelectedStyles();
        }
      },
      uploadAudio: () => {
        if (!uploading) {
          fileInputRef.current?.click();
        }
      },
      refreshAudioVersions: () => {
        if (!refreshingAudio) {
          void handleRefreshAudioVersions(false);
        }
      },
      selectAudioVersion: (versionId) => {
        if (versionId === null) {
          void handleSelectNoAudio();
          return;
        }
        const target = audioVersions.find((v) => v.id === versionId);
        if (target) {
          void handleSelectVersion(target);
        }
      },
      hasLyrics: () => Boolean(activeLyricsText.trim()),
    };
    return () => {
      actionsRef.current = null;
    };
  });

  useHotkeys(
    [
      {
        key: "u",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        enabled: !uploading,
        handler: () => fileInputRef.current?.click(),
      },
      {
        key: "r",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        enabled: !refreshingAudio,
        handler: () => void handleRefreshAudioVersions(false),
      },
      {
        key: "c",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => {
          const idx = selectedSlots[0] ?? 0;
          void handleCopyCard(idx);
        },
      },
      {
        key: "o",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        enabled: !launchingJobs && selectedSlots.length > 0,
        handler: () => void handleGenerateSelectedStyles(),
      },
      {
        key: "c",
        noModifiers: true,
        shift: true,
        preventDefault: true,
        enabled: Boolean(activeLyricsText.trim()),
        handler: () => void handleCopyLyrics(),
      },
      {
        key: "x",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        enabled: Boolean(script.audio),
        handler: () => void handleSelectNoAudio(),
      },
      ...Array.from({ length: 9 }, (_, index) => ({
        code: `Digit${index + 1}`,
        noModifiers: true,
        shift: false,
        preventDefault: true,
        enabled: index < audioVersions.length,
        handler: () => {
          const target = audioVersions[index];
          if (target) void handleSelectVersion(target);
        },
      })),
    ],
    { scope: "page", enabled: active },
  );

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto pr-1 pb-2 xl:grid-cols-[minmax(400px,1.06fr)_minmax(380px,1fr)] xl:overflow-hidden xl:pr-0 xl:pb-0">
      {/* Left column: Audio versions (top) + 3 Style Cards (bottom) */}
      <div className="flex flex-col gap-3 xl:min-h-0">
        {/* Section 1: Uploaded Audio Versions (V1 / V2 / V3) */}
        <section
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDragging) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsDragging(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) {
              void handleUploadFiles(e.dataTransfer.files);
            }
          }}
          className={cn(
            "flex shrink-0 flex-col gap-2.5 rounded-lg border bg-card p-3.5 transition-colors xl:max-h-[46%] xl:overflow-hidden",
            isDragging ? "border-foreground bg-accent/40" : "border-border",
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleUploadFiles(e.target.files);
              }
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Music className="size-4 shrink-0 text-foreground" />
                <span className="text-xs font-semibold text-foreground">
                  配乐版本
                </span>
                <Badge
                  variant="secondary"
                  className="font-mono-tabular text-[10px]"
                >
                  {audioVersions.length} 个版本
                </Badge>
                {activeVersion ? (
                  <Badge variant="default" className="text-[10px]">
                    当前生效：{activeVersion.label}
                  </Badge>
                ) : hasLegacyExternalAudio ? (
                  <Badge variant="secondary" className="text-[10px]">
                    外部音频：{script.audio}
                  </Badge>
                ) : (
                  <Badge variant="muted" className="text-[10px]">
                    当前无配乐
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                多风格自动回传后点击卡片即可切换左侧视频配乐，点播放键可单独试听选版
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                variant="outline"
                size="xs"
                disabled={refreshingAudio}
                onClick={() => void handleRefreshAudioVersions(false)}
                title={withShortcutTitle("刷新配乐版本列表", "R")}
              >
                <RefreshCw
                  className={cn("size-3", refreshingAudio && "animate-spin")}
                />
                刷新
                <ShortcutKbd keys="R" />
              </Button>
              <Button
                variant={!script.audio ? "secondary" : "outline"}
                size="xs"
                disabled={!script.audio}
                onClick={() => void handleSelectNoAudio()}
                title={withShortcutTitle("暂时关闭背景配乐，仅保留微信音效", "X")}
              >
                <VolumeX className="size-3" />
                无配乐
                <ShortcutKbd keys="X" />
              </Button>
              <Button
                size="xs"
                disabled={uploading}
                title={withShortcutTitle("上传音乐", "U")}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Upload className="size-3" />
                )}
                {uploading ? "上传中..." : "上传音乐"}
                <ShortcutKbd
                  keys="U"
                  kbdClassName="border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground"
                />
              </Button>
            </div>
          </div>

          {syncNotice && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
              <span className="flex items-center gap-1.5">
                {backfillPolling && (
                  <Loader2 className="size-3 shrink-0 animate-spin" />
                )}
                {syncNotice}
              </span>
              <button
                type="button"
                onClick={() => {
                  stopBackfillPolling();
                  setSyncNotice(null);
                }}
                className="cursor-pointer opacity-70 hover:opacity-100"
              >
                <X className="size-3" />
              </button>
            </div>
          )}

          {uploadError && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
              <span>{uploadError}</span>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                className="cursor-pointer opacity-70 hover:opacity-100"
              >
                <X className="size-3" />
              </button>
            </div>
          )}

          {audioVersions.length === 0 ? (
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border border-dashed px-4 py-4 text-center transition-colors",
                isDragging
                  ? "border-foreground bg-accent/50"
                  : "border-border/80 bg-muted/25 hover:border-foreground/40 hover:bg-muted/40",
              )}
            >
              {uploading ? (
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              ) : (
                <Upload className="size-5 text-muted-foreground" />
              )}
              <span className="text-xs font-medium text-foreground">
                {uploading
                  ? "正在上传音频..."
                  : "勾选下方风格一键后台生成，或拖拽上传本地音频"}
              </span>
              <span className="text-[11px] text-muted-foreground">
                支持 MP3 / WAV / M4A / AAC / OGG / FLAC · 自动带风格命名对比试听
              </span>
            </button>
          ) : (
            <div className="min-h-0 space-y-1.5 overflow-y-auto pr-0.5">
              {audioVersions.map((version, idx) => {
                const isActive = activeVersionId === version.id;
                const isNew = newVersionIdSet.has(version.id);
                const isAuditioningThis = auditionId === version.id;
                const isPlayingThis = isAuditioningThis && auditionPlaying;
                const isEditingThis = editingId === version.id;
                const isDeletingThis = deletingId === version.id;
                const displayDuration =
                  isAuditioningThis && auditionDuration > 0
                    ? auditionDuration
                    : version.durationSec;

                return (
                  <div
                    key={version.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (!isEditingThis) {
                        void handleSelectVersion(version);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (!isEditingThis && e.key === "Enter") {
                        e.preventDefault();
                        void handleSelectVersion(version);
                      }
                    }}
                    className={cn(
                      "group flex items-center gap-2.5 rounded-md border px-3 py-2 text-left transition-colors",
                      isEditingThis ? "cursor-default" : "cursor-pointer",
                      isActive
                        ? "border-foreground bg-accent/70 shadow-xs"
                        : isNew
                          ? "border-emerald-500/45 bg-emerald-500/5 hover:bg-emerald-500/10"
                          : "border-border bg-background/70 hover:bg-muted/60",
                    )}
                  >
                    <button
                      type="button"
                      title={isPlayingThis ? "暂停试听" : "单独试听音频"}
                      aria-label={isPlayingThis ? "暂停试听" : "单独试听音频"}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleAudition(version);
                      }}
                      className={cn(
                        "flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors",
                        isPlayingThis
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-background text-foreground hover:border-foreground/50 hover:bg-accent",
                      )}
                    >
                      {isPlayingThis ? (
                        <Pause className="size-3 fill-current" />
                      ) : (
                        <Play className="size-3 translate-x-[0.5px] fill-current" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      {isEditingThis ? (
                        <div
                          className="flex flex-wrap items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                void handleCommitEdit(version.id);
                              } else if (e.key === "Escape") {
                                handleCancelEdit();
                              }
                            }}
                            placeholder={`V${version.version}`}
                            autoFocus
                            className="h-6 w-28 rounded border border-input bg-background px-1.5 text-xs font-medium text-foreground outline-none focus:border-ring"
                          />
                          <input
                            type="text"
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                void handleCommitEdit(version.id);
                              } else if (e.key === "Escape") {
                                handleCancelEdit();
                              }
                            }}
                            placeholder="备注（如：副歌更抓耳）"
                            className="h-6 min-w-[140px] flex-1 rounded border border-input bg-background px-1.5 text-xs text-foreground outline-none focus:border-ring"
                          />
                          <Button
                            size="xs"
                            onClick={() => void handleCommitEdit(version.id)}
                          >
                            <Check className="size-3" />
                            保存
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={handleCancelEdit}
                          >
                            取消
                          </Button>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {idx < 9 && <ShortcutKbd keys={String(idx + 1)} />}
                            <span className="text-xs font-semibold text-foreground">
                              {version.label}
                            </span>
                            {isNew && (
                              <span className="inline-flex items-center rounded bg-emerald-500 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white">
                                NEW
                              </span>
                            )}
                            {isActive && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-foreground px-1.5 py-0.5 text-[10px] font-medium text-background">
                                <Check className="size-2.5" />
                                生效中
                              </span>
                            )}
                            {version.style &&
                              !version.label.includes(version.style) && (
                                <Badge variant="secondary" className="text-[10px]">
                                  {getMusicStyleShortName(version.style)}
                                </Badge>
                              )}
                            {version.bpm && (
                              <span className="font-mono-tabular text-[10px] text-muted-foreground">
                                {version.bpm} BPM
                              </span>
                            )}
                            {version.note && (
                              <span className="truncate text-[11px] text-foreground/80">
                                · {version.note}
                              </span>
                            )}
                          </div>

                          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                            <span className="font-mono-tabular">
                              {isAuditioningThis && auditionDuration > 0
                                ? `${formatMinuteSec(auditionTime)} / ${formatMinuteSec(auditionDuration)}`
                                : displayDuration
                                  ? formatMinuteSec(displayDuration)
                                  : "--:--"}
                            </span>
                            {version.filename && (
                              <span className="truncate" title={version.filename}>
                                {version.filename}
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    {!isEditingThis && (
                      <div
                        className="flex shrink-0 items-center gap-0.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          title="重命名 / 添加备注"
                          aria-label="重命名 / 添加备注"
                          onClick={() => handleStartEdit(version)}
                        >
                          <Pencil className="size-3 text-muted-foreground" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          disabled={isDeletingThis}
                          title="删除此版本及本地音频文件"
                          aria-label="删除此版本及本地音频文件"
                          onClick={() => void handleDeleteVersion(version)}
                        >
                          {isDeletingThis ? (
                            <Loader2 className="size-3 animate-spin text-muted-foreground" />
                          ) : (
                            <Trash2 className="size-3 text-muted-foreground hover:text-destructive" />
                          )}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 2: 3 Style Preset Cards for Google Flow Music */}
        <section className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3.5 xl:min-h-0 xl:flex-1 xl:overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <GoogleFlowMusicLogo />
                <span className="text-xs font-semibold text-foreground">
                  音乐风格方案
                </span>
                <Badge variant="secondary" className="font-mono-tabular text-[10px]">
                  已选 {selectedSlots.length}/{styleCards.length}
                </Badge>
                <Badge variant="muted" className="font-mono-tabular text-[10px]">
                  {formatMinuteSec(script.durationSec)}
                </Badge>
                {extConnected === true && (
                  <Badge
                    variant="secondary"
                    className="border border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
                  >
                    扩展已就绪
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                默认勾选 1 种并记住你的偏好，可同时勾选 1~3 种在后台错峰生成并自动回传
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                variant="ghost"
                size="xs"
                onClick={handleSelectAllOrSingle}
                title="快速在 1 种与全部 3 种风格间切换"
              >
                {selectedSlots.length >= styleCards.length ? "仅选 1 个" : "全选 3 个"}
              </Button>
              <Button
                size="sm"
                disabled={launchingJobs || selectedSlots.length === 0}
                title={withShortcutTitle(
                  `后台打开 ${selectedSlots.length} 个 Flow Music 标签页生成并自动回传`,
                  "O",
                )}
                onClick={() => void handleGenerateSelectedStyles()}
              >
                {launchingJobs ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Sparkles className="size-3.5" />
                )}
                去 Flow Music 生成（已选 {selectedSlots.length} 个）
                <ShortcutKbd
                  keys="O"
                  kbdClassName="border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground"
                />
              </Button>
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
            {styleCards.map((card, idx) => {
              const isChecked = selectedSlots.includes(idx);
              const isExpanded = expandedSlot === idx;
              const isCopied = copiedCardIdx === idx;
              const presetSummary = MUSIC_STYLE_PRESETS.find(
                (p) => p.id === card.presetId,
              )?.summary;
              const showCustomOption =
                card.isEpisodeCustom ||
                (idx === 0 && Boolean(script.musicPrompt?.prompt?.trim()));
              const presetSelectItems = [
                ...(showCustomOption
                  ? [
                      {
                        value: "custom",
                        label: `本集定制 · ${getMusicStyleShortName(script.musicPrompt?.style) || "自定义"}`,
                      },
                    ]
                  : []),
                ...MUSIC_STYLE_PRESETS.map((preset) => ({
                  value: preset.id,
                  label: preset.name,
                })),
              ];

              return (
                <div
                  key={`slot-${idx}`}
                  className={cn(
                    "rounded-md border transition-colors",
                    isChecked
                      ? "border-foreground/60 bg-accent/35"
                      : "border-border bg-background/60",
                  )}
                >
                  <div className="flex items-center gap-2 px-2.5 py-2">
                    <label className="flex cursor-pointer items-center">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSlotSelected(idx)}
                        aria-label={`勾选风格 ${card.shortName}`}
                        className="size-3.5 cursor-pointer rounded border-border accent-foreground"
                      />
                    </label>

                    <span className="shrink-0 font-mono-tabular text-[10px] font-semibold text-muted-foreground">
                      #{idx + 1}
                    </span>

                    <Select
                      value={card.presetId}
                      items={presetSelectItems}
                      onValueChange={(value) => {
                        if (value) {
                          handleChangeCardPreset(idx, value);
                        }
                      }}
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label={`选择第 ${idx + 1} 个音乐风格`}
                        className="h-7 min-w-0 flex-1 border-border/80 text-xs font-medium"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent align="start">
                        {presetSelectItems.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {card.bpm ? (
                      <Badge
                        variant="secondary"
                        className="hidden shrink-0 font-mono-tabular text-[10px] sm:inline-flex"
                      >
                        {card.bpm} BPM
                      </Badge>
                    ) : null}

                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title={
                        idx === (selectedSlots[0] ?? 0)
                          ? withShortcutTitle("复制该风格完整提示词 + 歌词", "C")
                          : "复制该风格完整提示词 + 歌词"
                      }
                      aria-label="复制完整提示词"
                      onClick={() => void handleCopyCard(idx)}
                    >
                      {isCopied ? (
                        <Check className="size-3 text-emerald-500" />
                      ) : (
                        <Copy className="size-3 text-muted-foreground" />
                      )}
                    </Button>

                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title={isExpanded ? "收起提示词" : "展开微调提示词"}
                      aria-label={isExpanded ? "收起提示词" : "展开微调提示词"}
                      onClick={() =>
                        setExpandedSlot((cur) => (cur === idx ? null : idx))
                      }
                    >
                      {isExpanded ? (
                        <ChevronUp className="size-3.5 text-muted-foreground" />
                      ) : (
                        <ChevronDown className="size-3.5 text-muted-foreground" />
                      )}
                    </Button>
                  </div>

                  {!isExpanded && (
                    <div className="truncate px-8 pb-2 text-[11px] text-muted-foreground">
                      {presetSummary || card.prompt.split("\n")[0] || "点击右侧箭头编辑提示词"}
                    </div>
                  )}

                  {isExpanded && (
                    <div className="border-t border-border/70 px-2.5 pt-2 pb-2.5">
                      <div className="mb-1 flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>风格提示词（点击上方生成会自动拼接右侧歌词）</span>
                        <span className="font-mono-tabular">
                          {card.prompt.length} 字符
                        </span>
                      </div>
                      <textarea
                        value={card.prompt}
                        onChange={(e) =>
                          handleEditCardPrompt(idx, e.target.value)
                        }
                        rows={5}
                        spellCheck={false}
                        placeholder="填写 Google Flow Music 风格提示词（BPM、人声质感、配器与氛围）..."
                        className="w-full resize-y rounded-md border border-border bg-background/80 p-2.5 font-mono-tabular text-[11px] leading-relaxed text-foreground outline-none focus:border-ring"
                      />
                    </div>
                  )}
                </div>
              );
            })}

            {extConnected === false && (
              <div className="flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                <ExternalLink className="size-3.5 shrink-0" />
                <span>
                  未检测到 ChatBeat Flow Music 扩展桥接：请加载 <code className="font-mono">extension/dist</code> 并在 Chrome 扩展页点击刷新，即可启用多风格后台并发与自动关闭标签页。
                </span>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Right column: Full-height Editable Lyrics */}
      <section className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3.5 xl:min-h-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Pencil className="size-3.5 text-muted-foreground" />
            <span className="font-semibold text-foreground">共用歌词</span>
            <Badge variant="secondary" className="text-[10px]">
              {hasCustomLyrics ? "已精修" : "默认 50% 抽样"}
            </Badge>
            <span className="font-mono-tabular text-[11px] text-muted-foreground">
              {lyricsStats.sectionCount} 段 · {lyricsStats.lineCount} 句
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="ghost"
              size="xs"
              title="按每场约 50% 从当前聊天重新抽取歌词"
              onClick={handleResampleLyrics}
            >
              <RotateCcw className="size-3" />
              50% 重新抽取
            </Button>
            <Button
              variant="outline"
              size="xs"
              disabled={!activeLyricsText.trim()}
              title={withShortcutTitle("仅复制歌词", "shift+C")}
              onClick={() => void handleCopyLyrics()}
            >
              {copiedLyrics ? (
                <Check className="size-3" />
              ) : (
                <Copy className="size-3" />
              )}
              {copiedLyrics ? "已复制歌词" : "仅复制歌词"}
              <ShortcutKbd keys="shift+C" />
            </Button>
          </div>
        </div>

        <textarea
          value={activeLyricsText}
          onChange={(e) =>
            updateMusicPrompt({
              ...currentConfig,
              bpm: primarySelectedCard?.bpm ?? currentConfig.bpm,
              style: primarySelectedCard?.name ?? currentConfig.style,
              lyrics: e.target.value,
            })
          }
          rows={14}
          spellCheck={false}
          placeholder="当前剧本暂无可映射的聊天对话内容，也可在此直接编写歌词..."
          className="min-h-[260px] resize-y rounded-md border border-border bg-background/60 p-3.5 font-mono-tabular text-xs leading-relaxed text-foreground outline-none focus:border-ring xl:min-h-0 xl:flex-1 xl:resize-none"
        />
      </section>
    </div>
  );
}
