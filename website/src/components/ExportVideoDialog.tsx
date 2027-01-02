import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  Film,
  Loader2,
  RotateCcw,
  Zap,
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

function formatDurationSec(ms?: number): string {
  if (ms === undefined || ms <= 0) return "0.0s";
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  return `${mins}m ${rem.toFixed(0)}s`;
}

function formatEncoderLabel(encoder?: string): string {
  if (!encoder) return "";
  if (encoder === "videotoolbox") return "VideoToolbox 硬编";
  if (encoder === "x264") return "x264 veryfast";
  return encoder;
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
      }, 350);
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
      ? 2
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

  const showLiveMetrics =
    phase === "rendering" &&
    job &&
    job.status === "running" &&
    (job.renderFps || job.elapsedMs || job.etaMs);

  const showBadges =
    job &&
    (job.bundleCacheHit !== undefined ||
      job.browserReused !== undefined ||
      Boolean(job.encoder));

  const timingParts: string[] = [];
  if (phase === "done" && job) {
    if (job.totalMs !== undefined && job.totalMs > 0) {
      timingParts.push(`总耗时 ${formatDurationSec(job.totalMs)}`);
    }
    if (job.bundleMs !== undefined) {
      timingParts.push(
        `打包 ${formatDurationSec(job.bundleMs)}${job.bundleCacheHit ? " (缓存)" : ""}`,
      );
    }
    if (job.renderMs !== undefined && job.renderMs > 0) {
      const fpsStr = job.renderFps ? ` @ ${job.renderFps.toFixed(1)} fps` : "";
      timingParts.push(`渲染 ${formatDurationSec(job.renderMs)}${fpsStr}`);
    }
    if (job.muxMs !== undefined && job.muxMs > 0) {
      timingParts.push(`音轨 ${formatDurationSec(job.muxMs)}`);
    }
  }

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

            {showLiveMetrics && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono-tabular text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1">
                  <Zap className="size-3 text-amber-500" />
                  {job.renderFps ? `${job.renderFps.toFixed(1)} fps` : "—"}
                </span>
                <span className="flex items-center gap-1">
                  <Clock className="size-3" />
                  已用 {formatDurationSec(job.elapsedMs)}
                  {job.etaMs && job.etaMs > 0
                    ? ` · 剩余约 ${formatDurationSec(job.etaMs)}`
                    : ""}
                </span>
              </div>
            )}

            {showBadges && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                {job.bundleCacheHit !== undefined && (
                  <span className="inline-flex items-center rounded border border-border bg-background px-1.5 py-0.5 text-muted-foreground">
                    {job.bundleCacheHit ? "打包缓存命中" : "已重建打包缓存"}
                  </span>
                )}
                {job.browserReused && (
                  <span className="inline-flex items-center rounded border border-border bg-background px-1.5 py-0.5 text-muted-foreground">
                    复用渲染器
                  </span>
                )}
                {job.encoder && (
                  <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-muted-foreground">
                    <Cpu className="size-2.5" />
                    {formatEncoderLabel(job.encoder)}
                    {job.concurrency ? ` · ${job.concurrency} 并发` : ""}
                  </span>
                )}
              </div>
            )}

            {phase === "done" && timingParts.length > 0 && (
              <div className="mt-2.5 rounded-md border border-border/80 bg-background/70 px-2.5 py-1.5 font-mono-tabular text-[11px] text-muted-foreground">
                {timingParts.join(" · ")}
              </div>
            )}

            {phase === "done" && job?.outputRelativePath && (
              <div className="mt-2 truncate rounded-md border border-border bg-background px-2.5 py-1.5 font-mono-tabular text-[11px] text-muted-foreground">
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
