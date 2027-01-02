import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Info,
  Music,
  X,
} from "lucide-react";
import type { StudioToastItem } from "@/hooks/useStudioNotifications";
import { cn } from "@/lib/utils";

interface StudioNotificationOverlayProps {
  toasts: StudioToastItem[];
  onDismiss: (id: string) => void;
  onAction: (toast: StudioToastItem) => void;
}

export function StudioNotificationOverlay({
  toasts,
  onDismiss,
  onAction,
}: StudioNotificationOverlayProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {toasts.map((toast) => {
        const isSuccess = toast.variant === "success";
        const isError = toast.variant === "error";
        const clickable = Boolean(
          (toast.projectSlug && toast.episodeSlug) ||
            typeof toast.tabId === "number",
        );

        return (
          <div
            key={toast.id}
            role={clickable ? "button" : "status"}
            tabIndex={clickable ? 0 : undefined}
            onClick={() => {
              if (clickable) {
                onAction(toast);
                onDismiss(toast.id);
              }
            }}
            onKeyDown={(e) => {
              if (clickable && e.key === "Enter") {
                onAction(toast);
                onDismiss(toast.id);
              }
            }}
            className={cn(
              "pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-popover/95 p-3 text-popover-foreground shadow-lg backdrop-blur-md transition-all",
              clickable && "cursor-pointer hover:bg-accent/80",
              isSuccess && "border-emerald-500/40",
              isError && "border-destructive/50",
              !isSuccess && !isError && "border-border",
            )}
          >
            <div className="mt-0.5 shrink-0">
              {isSuccess ? (
                <CheckCircle2 className="size-4 text-emerald-500" />
              ) : isError ? (
                <AlertTriangle className="size-4 text-destructive" />
              ) : (
                <Info className="size-4 text-blue-500" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-foreground">
                {toast.title}
              </div>
              <div className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                {toast.detail}
              </div>
              {clickable && (
                <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-foreground">
                  {isError && typeof toast.tabId === "number" ? (
                    <>
                      <ExternalLink className="size-3" />
                      <span>切到 Flow Music 标签页接管</span>
                    </>
                  ) : (
                    <>
                      <Music className="size-3" />
                      <span>前往音乐页试听</span>
                    </>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              aria-label="关闭通知"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss(toast.id);
              }}
              className="shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
