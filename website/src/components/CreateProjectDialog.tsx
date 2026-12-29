import { slugify, type ProjectWithEpisodes } from "@chatbeat/shared";
import { useEffect, useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";

interface CreateProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingProject?: ProjectWithEpisodes | null;
  onSubmit: (input: {
    name: string;
    slug?: string;
    description?: string;
  }) => Promise<void>;
}

export function CreateProjectDialog({
  open,
  onOpenChange,
  editingProject,
  onSubmit,
}: CreateProjectDialogProps) {
  const isEdit = Boolean(editingProject);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(editingProject?.name ?? "");
    setSlug(editingProject?.slug ?? "");
    setSlugTouched(Boolean(editingProject));
    setDescription(editingProject?.description ?? "");
    setError(null);
    setSubmitting(false);
  }, [open, editingProject]);

  const handleNameChange = (val: string) => {
    setName(val);
    if (!isEdit && !slugTouched) {
      setSlug(slugify(val, ""));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("请输入项目名称");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        name: trimmedName,
        slug: !isEdit && slug.trim() ? slug.trim() : undefined,
        description: description.trim(),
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
          <DialogTitle>{isEdit ? "编辑项目" : "新建项目"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "修改项目的显示名称与简介。"
              : "项目用于组织同系列的多集 Chatbeat 聊天短视频。"}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">
              项目名称
            </label>
            <Input
              autoFocus
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="例如：职场反差系列"
            />
          </div>

          {!isEdit && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-foreground">
                目录 Slug（可选，留空自动生成）
              </label>
              <Input
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value);
                }}
                placeholder="workplace-drama"
                className="font-mono-tabular"
              />
              <p className="text-[11px] text-muted-foreground">
                项目标识：{slug.trim() || "<auto>"}（存入 storage/chatbeat.db）
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">
              简介（可选）
            </label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="简单记录项目主题或风格定位"
              rows={2}
            />
          </div>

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
              {submitting ? "保存中..." : isEdit ? "保存修改" : "创建项目"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
