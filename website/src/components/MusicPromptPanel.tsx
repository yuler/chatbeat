import {
  buildFlowMusicHandoffUrl,
  getSortedScenes,
  type AudioVersion,
  type ChatMessage,
  type EpisodeScript,
  type MusicPromptConfig,
} from "@chatbeat/shared";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Music,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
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
import { useHotkeys } from "@/hooks/useHotkeys";
import { api } from "@/lib/api";
import { withShortcutTitle } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

const BACKFILL_POLL_INTERVAL_MS = 5_000;
const BACKFILL_POLL_DURATION_MS = 180_000;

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
      const dur = Number.isFinite(audio.duration) && audio.duration > 0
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
}: MusicPromptPanelProps) {
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedLyrics, setCopiedLyrics] = useState(false);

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
            stopBackfillPolling();
            setSyncNotice(`检测到 ${addedVersions.length} 首新回填配乐，已平滑合并到版本列表`);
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
    [projectSlug, episodeSlug, onChangeScript, stopBackfillPolling],
  );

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

  // Auto-refresh audio versions when user returns to this browser tab (e.g. after extension ingest)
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

  // Stop standalone audition if left video player starts playing
  useEffect(() => {
    if (isVideoPlaying && auditionAudioRef.current) {
      auditionAudioRef.current.pause();
      auditionAudioRef.current.src = "";
      auditionAudioRef.current = null;
      setAuditionId(null);
      setAuditionPlaying(false);
      setAuditionTime(0);
      setAuditionDuration(0);
    }
  }, [isVideoPlaying]);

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

    // Start playing a new version standalone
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

  const activeBpm = currentConfig.bpm;
  const activeStyle = currentConfig.style;

  const fullCombinedPrompt = useMemo(() => {
    const stylePart = currentConfig.prompt.trim();
    const lyricsPart = activeLyricsText.trim();
    if (!lyricsPart) return stylePart;
    return `${stylePart}\n\nLyrics:\n${lyricsPart}`;
  }, [currentConfig.prompt, activeLyricsText]);

  const updateMusicPrompt = (nextConfig: MusicPromptConfig) => {
    onChangeScript({
      ...script,
      musicPrompt: nextConfig,
    });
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
        added.push({
          id: `v${versionNum}-${shortId}`,
          version: versionNum,
          label: `V${versionNum}`,
          src: uploaded.src,
          filename: uploaded.filename,
          style: activeStyle,
          bpm: activeBpm,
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

  const handleCopyAll = async () => {
    await copyTextToClipboard(fullCombinedPrompt);
    setCopiedAll(true);
    window.setTimeout(() => setCopiedAll(false), 1800);
  };

  const handleOpenFlowMusic = () => {
    const handoffUrl = buildFlowMusicHandoffUrl({
      projectSlug,
      episodeSlug,
      webUrl: window.location.origin,
      autoRun: true,
    });

    if (fullCombinedPrompt) {
      void copyTextToClipboard(fullCombinedPrompt);
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 1800);
    }

    // Open blank tab synchronously inside the click gesture so popup blockers never trigger.
    const popup = window.open("about:blank", "_blank");
    if (popup) {
      popup.opener = null;
    }

    startBackfillPolling();
    setSyncNotice("已打开 Flow Music 新建会话，正在等待扩展自动生成并回填配乐...");

    const configToPersist: MusicPromptConfig = {
      ...currentConfig,
      bpm: activeBpm,
      style: activeStyle,
      prompt: currentConfig.prompt,
      lyrics: activeLyricsText,
    };

    void api.episodes
      .patchMusicPrompt(projectSlug, episodeSlug, configToPersist)
      .catch(() => {
        // Best-effort save before handoff; clipboard fallback is already populated.
      })
      .finally(() => {
        if (popup && !popup.closed) {
          popup.location.href = handoffUrl;
        } else {
          window.open(handoffUrl, "_blank", "noopener,noreferrer");
        }
      });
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
      bpm: activeBpm,
      style: activeStyle,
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
        handler: () => void handleCopyAll(),
      },
      {
        key: "o",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => handleOpenFlowMusic(),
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
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto pr-1 pb-2 xl:grid-cols-[minmax(380px,1fr)_minmax(420px,1.08fr)] xl:overflow-hidden xl:pr-0 xl:pb-0">
      {/* Left column: Audio versions (top) + Style prompt (bottom, fills remaining space) */}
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
            "flex shrink-0 flex-col gap-2.5 rounded-lg border bg-card p-3.5 transition-colors xl:max-h-[48%] xl:overflow-hidden",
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
              <Badge variant="secondary" className="font-mono-tabular text-[10px]">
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
              上传 Google Flow Music 生成的音频，点击卡片切换左侧视频配乐，或点播放键单独试听
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="outline"
              size="xs"
              disabled={refreshingAudio}
              onClick={() => void handleRefreshAudioVersions(false)}
              title={withShortcutTitle(
                "从本地服务拉取插件新回填的配乐版本（不覆盖当前剧本草稿）",
                "R",
              )}
            >
              <RefreshCw className={cn("size-3", refreshingAudio && "animate-spin")} />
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
              {backfillPolling && <Loader2 className="size-3 shrink-0 animate-spin" />}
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
              "flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border border-dashed px-4 py-5 text-center transition-colors",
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
                : "拖拽或点击上传本地音频（支持多选批量上传）"}
            </span>
            <span className="text-[11px] text-muted-foreground">
              支持 MP3 / WAV / M4A / AAC / OGG / FLAC · 自动生成 V1 / V2 / V3 版本
            </span>
          </button>
        ) : (
          <div className="min-h-0 space-y-1.5 overflow-y-auto pr-0.5">
            {audioVersions.map((version, idx) => {
              const isActive = activeVersionId === version.id;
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
                      : "border-border bg-background/70 hover:bg-muted/60",
                  )}
                >
                  {/* Standalone pure-audio play/pause button */}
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

                  {/* Version info / inline editor */}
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
                          {isActive && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-foreground px-1.5 py-0.5 text-[10px] font-medium text-background">
                              <Check className="size-2.5" />
                              生效中
                            </span>
                          )}
                          {version.style && (
                            <Badge variant="secondary" className="text-[10px]">
                              {version.style}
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
                            <span
                              className="truncate"
                              title={version.filename}
                            >
                              {version.filename}
                            </span>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Row actions */}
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

            <div className="pt-0.5 text-center text-[10px] text-muted-foreground">
              支持直接拖拽新音频到此卡片区域继续添加版本（自动递增编号）
            </div>
          </div>
        )}
        </section>

        {/* Section 2: Google Flow Music Style Prompt */}
        <section className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3.5 xl:min-h-0 xl:flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <GoogleFlowMusicLogo />
                <span className="text-xs font-semibold text-foreground">
                  Google Flow Music 提示词
                </span>
                {activeBpm ? (
                  <Badge variant="secondary" className="font-mono-tabular text-[10px]">
                    {activeBpm} BPM
                  </Badge>
                ) : null}
                <Badge variant="muted" className="font-mono-tabular text-[10px]">
                  {formatMinuteSec(script.durationSec)}
                </Badge>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                编辑风格提示词，点击一键复制将自动拼接右侧歌词
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                title={withShortcutTitle(
                  "复制完整提示词并在新标签页打开 Flow Music 新建歌曲",
                  "O",
                )}
                onClick={handleOpenFlowMusic}
              >
                <ExternalLink className="size-3.5" />
                去 Flow Music 新建
                <ShortcutKbd keys="O" />
              </Button>
              <Button
                size="sm"
                title={withShortcutTitle("一键复制完整提示词", "C")}
                onClick={() => void handleCopyAll()}
              >
                {copiedAll ? (
                  <Check className="size-3.5" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                {copiedAll ? "已复制完整提示词" : "一键复制"}
                <ShortcutKbd
                  keys="C"
                  kbdClassName="border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground"
                />
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 xl:min-h-0 xl:flex-1">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>风格提示词（可自由编辑）</span>
              <span className="font-mono-tabular">
                {currentConfig.prompt.length} 字符
              </span>
            </div>
            <textarea
              value={currentConfig.prompt}
              onChange={(e) =>
                updateMusicPrompt({
                  ...currentConfig,
                  bpm: activeBpm,
                  style: activeStyle,
                  prompt: e.target.value,
                })
              }
              rows={6}
              spellCheck={false}
              placeholder="在此填写 Google Flow Music 风格提示词（如 BPM、人声质感、配器与氛围）..."
              className="min-h-[140px] resize-y rounded-md border border-border bg-background/60 p-3 font-mono-tabular text-xs leading-relaxed text-foreground outline-none focus:border-ring xl:min-h-0 xl:flex-1 xl:resize-none"
            />
          </div>
        </section>
      </div>

      {/* Right column: Full-height Editable Lyrics */}
      <section className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3.5 xl:min-h-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Pencil className="size-3.5 text-muted-foreground" />
            <span className="font-semibold text-foreground">歌词内容</span>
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
              bpm: activeBpm,
              style: activeStyle,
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
