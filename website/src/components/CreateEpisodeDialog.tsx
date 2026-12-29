import {
  slugify,
  type ProjectWithEpisodes,
  type ThemeMode,
} from "@chatbeat/shared";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface CreateEpisodeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetProject: ProjectWithEpisodes | null;
  allProjects: ProjectWithEpisodes[];
  defaultCloneFrom?: { projectSlug: string; episodeSlug: string } | null;
  onSubmit: (
    projectSlug: string,
    input: {
      title: string;
      slug?: string;
      theme?: ThemeMode;
      cloneFrom?: { projectSlug: string; episodeSlug: string } | null;
    },
  ) => Promise<void>;
}

export function CreateEpisodeDialog({
  open,
  onOpenChange,
  targetProject,
  allProjects,
  defaultCloneFrom = null,
  onSubmit,
}: CreateEpisodeDialogProps) {
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [sourceMode, setSourceMode] = useState<"blank" | "clone">("blank");
  const [cloneKey, setCloneKey] = useState("");
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const cloneableEpisodes = useMemo(
    () =>
      allProjects.flatMap((p) =>
        p.episodes.map((ep) => ({
          key: `${p.slug}/${ep.slug}`,
          projectSlug: p.slug,
          projectName: p.name,
          episodeSlug: ep.slug,
          title: ep.title,
          label: `[${p.name}] ${ep.title} (${ep.slug})`,
        })),
      ),
    [allProjects],
  );

  const cloneSelectItems = useMemo(
    () => cloneableEpisodes.map((item) => ({ value: item.key, label: item.label })),
    [cloneableEpisodes],
  );

  useEffect(() => {
    if (!open) return;
    const epIndex = (targetProject?.episodes.length ?? 0) + 1;
    const defaultTitle = defaultCloneFrom
      ? `第 ${epIndex} 集（副本）`
      : `第 ${epIndex} 集`;
    setTitle(defaultTitle);
    setSlug(`ep-${epIndex}`);
    setSlugTouched(false);
    if (defaultCloneFrom) {
      setSourceMode("clone");
      setCloneKey(`${defaultCloneFrom.projectSlug}/${defaultCloneFrom.episodeSlug}`);
    } else {
      setSourceMode("blank");
      setCloneKey(cloneableEpisodes[0]?.key ?? "");
    }
    setTheme("light");
    setError(null);
    setSubmitting(false);
  }, [open, targetProject, defaultCloneFrom, cloneableEpisodes]);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!slugTouched) {
      const derived = slugify(val, "");
      if (derived) setSlug(derived);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetProject) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("请输入剧集名称");
      return;
    }

    let cloneFrom: { projectSlug: string; episodeSlug: string } | null = null;
    if (sourceMode === "clone" && cloneKey) {
      const [pSlug, eSlug] = cloneKey.split("/");
      if (pSlug && eSlug) {
        cloneFrom = { projectSlug: pSlug, episodeSlug: eSlug };
      }
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(targetProject.slug, {
        title: trimmedTitle,
        slug: slug.trim() || undefined,
        theme,
        cloneFrom,
      });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>新建剧集</DialogTitle>
          <DialogDescription>
            所属项目：{targetProject?.name ?? "-"}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">
              剧集名称
            </label>
            <Input
              autoFocus
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="例如：凌晨两点改需求"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">
              目录 Slug（可编辑）
            </label>
            <Input
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
              placeholder="ep-1"
              className="font-mono-tabular"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">
              初始内容
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSourceMode("blank")}
                className={cn(
                  "cursor-pointer rounded-md border px-3 py-2 text-left text-xs transition-colors",
                  sourceMode === "blank"
                    ? "border-foreground bg-accent font-medium text-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                <div>空白模板</div>
                <div className="mt-0.5 text-[11px] font-normal text-muted-foreground">
                  最小可预览对话剧本
                </div>
              </button>
              <button
                type="button"
                disabled={cloneableEpisodes.length === 0}
                onClick={() => setSourceMode("clone")}
                className={cn(
                  "cursor-pointer rounded-md border px-3 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                  sourceMode === "clone"
                    ? "border-foreground bg-accent font-medium text-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                <div>复制已有剧集</div>
                <div className="mt-0.5 text-[11px] font-normal text-muted-foreground">
                  复用剧本结构与素材
                </div>
              </button>
            </div>
          </div>

          {sourceMode === "clone" && cloneableEpisodes.length > 0 && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-foreground">
                选择源剧集
              </label>
              <Select
                value={cloneKey}
                items={cloneSelectItems}
                onValueChange={(value) => {
                  if (value !== null) setCloneKey(value);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="请选择源剧集" />
                </SelectTrigger>
                <SelectContent>
                  {cloneableEpisodes.map((item) => (
                    <SelectItem key={item.key} value={item.key}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {sourceMode === "blank" && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-foreground">
                视频内微信主题
              </label>
              <div className="flex gap-2">
                {(["light", "dark"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTheme(mode)}
                    className={cn(
                      "flex-1 cursor-pointer rounded-md border px-3 py-1.5 text-xs transition-colors",
                      theme === mode
                        ? "border-foreground bg-accent font-medium text-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {mode === "light" ? "微信浅色" : "微信深色"}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              取消
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "创建中..." : "创建剧集"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
