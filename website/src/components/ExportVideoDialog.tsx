import {
  AlertCircle,
  CheckCircle2,
  Download,
  Film,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, type RenderJobStatus } from "@/lib/api";

interface ExportVideoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectSlug: string;
  episodeSlug: string;
  episodeTitle: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  onSaveBeforeExport: () => Promise<void>;
}

export function ExportVideoDialog({
  open,
  onOpenChange,
  projectSlug,
  episodeSlug,
  episodeTitle,
  width,
  height,
  fps,
  durationSec,
  onSaveBeforeExport,
}: ExportVideoDialogProps) {
  const [phase, setPhase] = useState<
    "idle" | "saving" | "rendering" | "done" | "error" | "cancelled"
  >("idle");
  const [job, setJob] = useState<RenderJobStatus | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const jobIdRef = useRef<string | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const startExport = useCallback(async () => {
    stopPolling();
    setPhase("saving");
    setErrorText(null);
    setJob(null);
    jobIdRef.current = null;

    try {
      await onSaveBeforeExport();
      setPhase("rendering");
      const started = await api.episodes.startRender(projectSlug, episodeSlug);
      setJob(started);
      jobIdRef.current = started.id;

      pollTimerRef.current = window.setInterval(async () => {
        const currentId = jobIdRef.current;
        if (!currentId) return;
        try {
          const latest = await api.episodes.getRenderJob(currentId);
          setJob(latest);
          if (latest.status === "done") {
            stopPolling();
            setPhase("done");
          } else if (latest.status === "error") {
            stopPolling();
            setPhase("error");
            setErrorText(latest.error || latest.message || "导出失败");
          } else if (latest.status === "cancelled") {
            stopPolling();
            setPhase("cancelled");
          }
        } catch (err) {
          stopPolling();
          setPhase("error");
          setErrorText(err instanceof Error ? err.message : String(err));
        }
      }, 450);
    } catch (err) {
      stopPolling();
      setPhase("error");
      setErrorText(err instanceof Error ? err.message : String(err));
    }
  }, [episodeSlug, onSaveBeforeExport, projectSlug, stopPolling]);

  useEffect(() => {
    if (open) {
      void startExport();
    } else {
      stopPolling();
    }
    return () => stopPolling();
  }, [open, startExport, stopPolling]);

  const handleCancelRender = async () => {
    const currentId = jobIdRef.current;
    stopPolling();
    if (currentId && phase === "rendering") {
      try {
        const cancelled = await api.episodes.cancelRenderJob(currentId);
        setJob(cancelled);
      } catch {
        // ignore
      }
      setPhase("cancelled");
    } else {
      onOpenChange(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && phase === "rendering") {
      void handleCancelRender();
    }
    onOpenChange(nextOpen);
  };

  const handleDownloadMp4 = () => {
    if (!job?.downloadUrl) return;
    const a = document.createElement("a");
    a.href = job.downloadUrl;
    a.download = `${episodeSlug}.mp4`;
    a.click();
  };

  const progress =
    phase === "saving"
      ? 5
      : phase === "done"
        ? 100
        : Math.max(0, Math.min(100, job?.progress ?? 0));

  const statusMessage =
    phase === "saving"
      ? "正在保存最新剧本..."
      : phase === "done"
        ? "MP4 视频已导出完成"
        : phase === "cancelled"
          ? "已取消本次导出"
          : phase === "error"
            ? "视频导出失败"
            : job?.message || "正在启动 Remotion 渲染...";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md" showCloseButton={phase !== "rendering"}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Film className="size-4 text-muted-foreground" />
            导出视频
          </DialogTitle>
          <DialogDescription>
            {episodeTitle} · {width}×{height} · {fps}fps · {durationSec}s
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-3">
          <div className="rounded-lg border border-border bg-muted/40 p-3.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 font-medium text-foreground">
                {(phase === "saving" || phase === "rendering") && (
                  <Loader2 className="size-3.5 animate-spin text-foreground" />
                )}
                {phase === "done" && (
                  <CheckCircle2 className="size-3.5 text-emerald-500" />
                )}
                {(phase === "error" || phase === "cancelled") && (
                  <AlertCircle className="size-3.5 text-destructive" />
                )}
                {statusMessage}
              </span>
              <span className="font-mono-tabular text-[11px] text-muted-foreground">
                {progress}%
              </span>
            </div>

            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full rounded-full bg-foreground transition-[width] duration-300 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>

            {phase === "done" && job?.outputRelativePath && (
              <div className="mt-2.5 truncate rounded-md border border-border bg-background px-2.5 py-1.5 font-mono-tabular text-[11px] text-muted-foreground">
                {job.outputRelativePath}
              </div>
            )}

            {phase === "error" && errorText && (
              <pre className="mt-2.5 max-h-28 overflow-y-auto whitespace-pre-wrap break-all rounded-md border border-destructive/30 bg-destructive/5 p-2 font-mono-tabular text-[11px] text-destructive">
                {errorText}
              </pre>
            )}
          </div>
        </div>

        <DialogFooter>
          {phase === "rendering" || phase === "saving" ? (
            <Button variant="outline" size="sm" onClick={handleCancelRender}>
              取消导出
            </Button>
          ) : phase === "done" ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                关闭
              </Button>
              <Button size="sm" onClick={handleDownloadMp4}>
                <Download className="size-3.5" />
                下载 MP4
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                关闭
              </Button>
              <Button size="sm" onClick={() => void startExport()}>
                <RotateCcw className="size-3.5" />
                重新导出
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
