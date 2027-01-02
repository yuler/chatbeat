import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Music,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { StudioNotificationItem } from "@/hooks/useStudioNotifications";
import { cn } from "@/lib/utils";

interface NotificationBellPanelProps {
  items: StudioNotificationItem[];
  unreadCount: number;
  activeJobCount: number;
  onSelectItem: (item: StudioNotificationItem) => void;
  onMarkAllRead: () => void;
  onClear: () => void;
}

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 15) return "刚刚";
  if (diffSec < 60) return `${diffSec} 秒前`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  return new Date(ts).toLocaleDateString();
}

export function NotificationBellPanel({
  items,
  unreadCount,
  activeJobCount,
  onSelectItem,
  onMarkAllRead,
  onClear,
}: NotificationBellPanelProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title={
          activeJobCount > 0
            ? `配乐通知（${activeJobCount} 个后台生成中）`
            : unreadCount > 0
              ? `配乐通知（${unreadCount} 条未读）`
              : "配乐通知"
        }
        className={cn(
          "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors",
          open
            ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
            : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
        )}
      >
        <span className="relative flex shrink-0 items-center justify-center">
          <Bell className="size-3.5" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 size-2 rounded-full bg-rose-500 ring-2 ring-sidebar" />
          )}
        </span>
        <span className="flex-1 truncate text-left">配乐通知</span>
        {activeJobCount > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/15 px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium text-blue-600 dark:text-blue-400">
            <Loader2 className="size-2.5 animate-spin" />
            {activeJobCount}
          </span>
        )}
        {unreadCount > 0 && (
          <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 py-0.5 font-mono-tabular text-[10px] font-semibold leading-none text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed bottom-12 left-4 z-50 flex max-h-[420px] w-[350px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl sm:left-[236px]">
          <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
            <div className="flex items-center gap-1.5">
              <Bell className="size-3.5 text-foreground" />
              <span className="text-xs font-semibold text-foreground">
                配乐任务与通知
              </span>
              {activeJobCount > 0 && (
                <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400">
                  {activeJobCount} 首生成中
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={onMarkAllRead}
                  title="全部标为已读"
                  className="h-6 px-1.5 text-[11px]"
                >
                  <CheckCheck className="size-3" />
                  全读
                </Button>
              )}
              {items.some(
                (i) => i.status === "success" || i.status === "error",
              ) && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={onClear}
                  title="清空已完成记录"
                  aria-label="清空已完成记录"
                >
                  <Trash2 className="size-3 text-muted-foreground" />
                </Button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-border/60">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                暂无配乐生成任务或回传通知
              </div>
            ) : (
              items.map((item) => {
                const isRunning =
                  item.status === "queued" || item.status === "running";
                const isSuccess = item.status === "success";
                const isError = item.status === "error";

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectItem(item);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full cursor-pointer items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-accent/70",
                      !item.read && !isRunning && "bg-accent/35",
                    )}
                  >
                    <div className="mt-0.5 shrink-0">
                      {isRunning ? (
                        <Loader2 className="size-3.5 animate-spin text-blue-500" />
                      ) : isSuccess ? (
                        <CheckCircle2 className="size-3.5 text-emerald-500" />
                      ) : (
                        <AlertTriangle className="size-3.5 text-destructive" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-medium text-foreground">
                          {item.title}
                        </span>
                        <span className="shrink-0 font-mono-tabular text-[10px] text-muted-foreground">
                          {formatRelativeTime(item.timestamp)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                        {item.detail}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 text-[10px] font-medium text-foreground/80">
                        {isError && typeof item.tabId === "number" ? (
                          <>
                            <ExternalLink className="size-2.5" />
                            <span>切到保留的 Flow Music 标签页</span>
                          </>
                        ) : (
                          <>
                            <Music className="size-2.5" />
                            <span>打开剧集音乐页</span>
                          </>
                        )}
                      </div>
                    </div>

                    {!item.read && !isRunning && (
                      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-rose-500" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
