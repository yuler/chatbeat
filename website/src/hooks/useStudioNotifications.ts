import type {
  AudioVersionAddedEvent,
  FlowMusicBatchJobItem,
  FlowMusicJobStatusEvent,
} from "@chatbeat/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { subscribeExtensionJobEvents } from "@/lib/extensionBridge";

const NOTIF_STORAGE_KEY = "chatbeat:studioNotifications:v1";
const NEW_VERSIONS_STORAGE_KEY = "chatbeat:newAudioVersions:v1";
const MAX_NOTIFICATIONS = 40;

export interface StudioNotificationItem {
  id: string;
  jobId?: string;
  status: "queued" | "running" | "success" | "error";
  projectSlug: string;
  episodeSlug: string;
  episodeTitle: string;
  styleLabel: string;
  title: string;
  detail: string;
  tabId?: number;
  versionIds?: string[];
  read: boolean;
  timestamp: string;
}

export interface StudioToastItem {
  id: string;
  notificationId?: string;
  variant: "info" | "success" | "error";
  title: string;
  detail: string;
  projectSlug?: string;
  episodeSlug?: string;
  tabId?: number;
}

type AudioAddedListener = (event: AudioVersionAddedEvent) => void;

function loadStoredNotifications(): StudioNotificationItem[] {
  try {
    const raw = localStorage.getItem(NOTIF_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_NOTIFICATIONS) as StudioNotificationItem[];
  } catch {
    return [];
  }
}

function saveStoredNotifications(items: StudioNotificationItem[]): void {
  try {
    localStorage.setItem(
      NOTIF_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_NOTIFICATIONS)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

function loadNewVersionMap(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(NEW_VERSIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, string[]>;
  } catch {
    return {};
  }
}

function saveNewVersionMap(map: Record<string, string[]>): void {
  try {
    localStorage.setItem(NEW_VERSIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export function episodeKeyOf(projectSlug: string, episodeSlug: string): string {
  return `${projectSlug}/${episodeSlug}`;
}

export function useStudioNotifications() {
  const [items, setItems] = useState<StudioNotificationItem[]>(() =>
    loadStoredNotifications(),
  );
  const [toasts, setToasts] = useState<StudioToastItem[]>([]);
  const [newVersionIdsByEpisode, setNewVersionIdsByEpisode] = useState<
    Record<string, string[]>
  >(() => loadNewVersionMap());

  const audioListenersRef = useRef<Set<AudioAddedListener>>(new Set());
  const seenVersionIdsRef = useRef<Set<string>>(new Set());
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    saveStoredNotifications(items);
  }, [items]);

  useEffect(() => {
    saveNewVersionMap(newVersionIdsByEpisode);
  }, [newVersionIdsByEpisode]);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<StudioToastItem, "id">, durationMs?: number) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const entry: StudioToastItem = { ...toast, id };
      setToasts((prev) => [entry, ...prev].slice(0, 4));

      const ttl = durationMs ?? (toast.variant === "error" ? 10_000 : 6_000);
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, ttl);
      toastTimersRef.current.set(id, timer);
    },
    [],
  );

  useEffect(() => {
    return () => {
      for (const timer of toastTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      toastTimersRef.current.clear();
    };
  }, []);

  const markVersionAsNew = useCallback(
    (projectSlug: string, episodeSlug: string, versionIds: string[]) => {
      if (versionIds.length === 0) return;
      const key = episodeKeyOf(projectSlug, episodeSlug);
      setNewVersionIdsByEpisode((prev) => {
        const existing = prev[key] ?? [];
        const merged = Array.from(new Set([...existing, ...versionIds]));
        return { ...prev, [key]: merged };
      });
    },
    [],
  );

  const clearNewVersionsForEpisode = useCallback(
    (projectSlug: string, episodeSlug: string, versionId?: string) => {
      const key = episodeKeyOf(projectSlug, episodeSlug);
      setNewVersionIdsByEpisode((prev) => {
        const existing = prev[key];
        if (!existing || existing.length === 0) return prev;
        if (!versionId) {
          const next = { ...prev };
          delete next[key];
          return next;
        }
        const filtered = existing.filter((id) => id !== versionId);
        if (filtered.length === existing.length) return prev;
        const next = { ...prev };
        if (filtered.length === 0) {
          delete next[key];
        } else {
          next[key] = filtered;
        }
        return next;
      });
    },
    [],
  );

  const registerOptimisticJobs = useCallback((jobs: FlowMusicBatchJobItem[]) => {
    const now = new Date().toISOString();
    setItems((prev) => {
      const next = [...prev];
      for (const job of jobs) {
        const styleLabel = job.styleShortName || job.styleName || "默认风格";
        const idx = next.findIndex((item) => item.jobId === job.jobId);
        const entry: StudioNotificationItem = {
          id: `job:${job.jobId}`,
          jobId: job.jobId,
          status: "queued",
          projectSlug: job.projectSlug,
          episodeSlug: job.episodeSlug,
          episodeTitle: job.episodeTitle || job.episodeSlug,
          styleLabel,
          title: `${job.episodeTitle || job.episodeSlug} · ${styleLabel}`,
          detail: "排队中，即将后台打开 Flow Music 自动生成...",
          read: true,
          timestamp: now,
        };
        if (idx >= 0) {
          next[idx] = entry;
        } else {
          next.unshift(entry);
        }
      }
      return next.slice(0, MAX_NOTIFICATIONS);
    });
  }, []);

  const handleJobEvent = useCallback(
    (ev: FlowMusicJobStatusEvent) => {
      const styleLabel = ev.styleShortName || ev.styleName || "默认风格";
      const epTitle = ev.episodeTitle || ev.episodeSlug;

      if (ev.status === "success" && ev.uploadedVersionIds?.length) {
        for (const vid of ev.uploadedVersionIds) {
          seenVersionIdsRef.current.add(vid);
        }
        markVersionAsNew(ev.projectSlug, ev.episodeSlug, ev.uploadedVersionIds);
      }

      const detail =
        ev.status === "queued"
          ? "排队中，即将后台打开 Flow Music..."
          : ev.status === "running"
            ? "后台生成中（约 30~90 秒，完成后自动回传并关标签页）..."
            : ev.status === "success"
              ? `已回传 ${ev.uploadedCount ?? 1} 首（${(ev.uploadedLabels ?? []).join("、") || "新版本"}），标签页已自动关闭`
              : `${ev.error || "生成失败"}（已保留 Flow Music 标签页，点击可切过去接管）`;

      const notifId = `job:${ev.jobId}`;
      setItems((prev) => {
        const idx = prev.findIndex(
          (item) => item.id === notifId || item.jobId === ev.jobId,
        );
        const updated: StudioNotificationItem = {
          id: notifId,
          jobId: ev.jobId,
          status: ev.status,
          projectSlug: ev.projectSlug,
          episodeSlug: ev.episodeSlug,
          episodeTitle: epTitle,
          styleLabel,
          title: `${epTitle} · ${styleLabel}`,
          detail,
          tabId: ev.tabId,
          versionIds: ev.uploadedVersionIds,
          read: ev.status === "queued" || ev.status === "running",
          timestamp: ev.timestamp || new Date().toISOString(),
        };
        if (idx >= 0) {
          const copy = [...prev];
          copy.splice(idx, 1);
          return [updated, ...copy].slice(0, MAX_NOTIFICATIONS);
        }
        return [updated, ...prev].slice(0, MAX_NOTIFICATIONS);
      });

      if (ev.status === "success") {
        pushToast({
          notificationId: notifId,
          variant: "success",
          title: `配乐已回传 · ${epTitle}`,
          detail: `「${styleLabel}」新增 ${ev.uploadedCount ?? 1} 首（${(ev.uploadedLabels ?? []).join("、") || "新版本"}），点击试听`,
          projectSlug: ev.projectSlug,
          episodeSlug: ev.episodeSlug,
        });
      } else if (ev.status === "error") {
        pushToast({
          notificationId: notifId,
          variant: "error",
          title: `配乐生成失败 · ${epTitle}`,
          detail: `「${styleLabel}」${ev.error || "未完成"}，点击切到该标签页处理`,
          projectSlug: ev.projectSlug,
          episodeSlug: ev.episodeSlug,
          tabId: ev.tabId,
        });
      }
    },
    [markVersionAsNew, pushToast],
  );

  // Subscribe to extension job events
  useEffect(() => {
    return subscribeExtensionJobEvents(handleJobEvent);
  }, [handleJobEvent]);

  // Subscribe to Go server SSE stream (/api/events)
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource("/api/events");

    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data) as AudioVersionAddedEvent;
        if (parsed?.type !== "audio_version_added" || !parsed.audioVersion) {
          return;
        }

        // Notify live subscribers (e.g. active MusicPromptPanel)
        for (const listener of audioListenersRef.current) {
          listener(parsed);
        }

        const vid = parsed.audioVersion.id;
        markVersionAsNew(parsed.projectSlug, parsed.episodeSlug, [vid]);

        // If extension already emitted a job success notification for this exact version, skip duplicate toast/item.
        if (seenVersionIdsRef.current.has(vid)) {
          return;
        }

        // Delay briefly (600ms) so if the extension success event arrives right after upload, it takes precedence with job grouping.
        window.setTimeout(() => {
          if (seenVersionIdsRef.current.has(vid)) return;
          seenVersionIdsRef.current.add(vid);

          const epTitle = parsed.episodeTitle || parsed.episodeSlug;
          const styleLabel = parsed.audioVersion.style || parsed.audioVersion.label;
          const notifId = `sse:${vid}`;

          setItems((prev) => {
            if (prev.some((i) => i.id === notifId || i.versionIds?.includes(vid))) {
              return prev;
            }
            const entry: StudioNotificationItem = {
              id: notifId,
              status: "success",
              projectSlug: parsed.projectSlug,
              episodeSlug: parsed.episodeSlug,
              episodeTitle: epTitle,
              styleLabel,
              title: `${epTitle} · ${parsed.audioVersion.label}`,
              detail: parsed.activated
                ? "新配乐已回传并自动设为生效，点击试听"
                : "新配乐版本已回传，点击进入对比试听",
              versionIds: [vid],
              read: false,
              timestamp: parsed.timestamp || new Date().toISOString(),
            };
            return [entry, ...prev].slice(0, MAX_NOTIFICATIONS);
          });

          pushToast({
            notificationId: notifId,
            variant: "success",
            title: `新配乐已回传 · ${epTitle}`,
            detail: `${parsed.audioVersion.label} 已入库，点击前往试听`,
            projectSlug: parsed.projectSlug,
            episodeSlug: parsed.episodeSlug,
          });
        }, 600);
      } catch {
        // Ignore malformed SSE messages
      }
    };

    return () => {
      es.close();
    };
  }, [markVersionAsNew, pushToast]);

  const subscribeAudioVersionAdded = useCallback(
    (listener: AudioAddedListener) => {
      audioListenersRef.current.add(listener);
      return () => {
        audioListenersRef.current.delete(listener);
      };
    },
    [],
  );

  const markRead = useCallback((id: string) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, read: true } : item)),
    );
  }, []);

  const markAllRead = useCallback(() => {
    setItems((prev) => prev.map((item) => ({ ...item, read: true })));
  }, []);

  const clearNotifications = useCallback(() => {
    setItems((prev) =>
      prev.filter((item) => item.status === "queued" || item.status === "running"),
    );
  }, []);

  const unreadCount = useMemo(
    () =>
      items.filter(
        (item) =>
          !item.read && (item.status === "success" || item.status === "error"),
      ).length,
    [items],
  );

  const activeJobCount = useMemo(
    () =>
      items.filter(
        (item) => item.status === "queued" || item.status === "running",
      ).length,
    [items],
  );

  return {
    items,
    unreadCount,
    activeJobCount,
    toasts,
    newVersionIdsByEpisode,
    pushToast,
    dismissToast,
    markRead,
    markAllRead,
    clearNotifications,
    registerOptimisticJobs,
    clearNewVersionsForEpisode,
    subscribeAudioVersionAdded,
  };
}
