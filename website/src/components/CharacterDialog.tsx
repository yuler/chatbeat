import type { CharacterWithUsage } from "@chatbeat/shared";
import { ImagePlus, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  CharacterAvatar,
  resolveCharacterAvatarUrl,
} from "@/components/CharacterAvatar";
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
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const AVATAR_COLOR_PRESETS = [
  "#07C160",
  "#4A90E2",
  "#E5534B",
  "#D97706",
  "#7C3AED",
  "#0891B2",
  "#DB2777",
  "#27272A",
];

const ACCEPTED_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_AVATAR_BYTES = 8 * 1024 * 1024;

interface CharacterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Optional: when creating from inside a project, automatically link the new character to it */
  linkToProjectSlug?: string;
  editingCharacter?: CharacterWithUsage | null;
  onSaved: (character: CharacterWithUsage) => void | Promise<void>;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("读取图片文件失败"));
    reader.readAsDataURL(file);
  });
}

export function CharacterDialog({
  open,
  onOpenChange,
  linkToProjectSlug,
  editingCharacter,
  onSaved,
}: CharacterDialogProps) {
  const isEdit = Boolean(editingCharacter);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [nickname, setNickname] = useState("");
  const [bio, setBio] = useState("");
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLOR_PRESETS[0]);
  const [avatarText, setAvatarText] = useState("");
  const [isSelf, setIsSelf] = useState(false);

  // Pending image changes
  const [pendingDataUrl, setPendingDataUrl] = useState<string | null>(null);
  const [clearAvatar, setClearAvatar] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNickname(editingCharacter?.nickname ?? "");
    setBio(editingCharacter?.bio ?? "");
    setAvatarColor(
      editingCharacter?.avatarColor ??
        AVATAR_COLOR_PRESETS[
          Math.floor(Math.random() * AVATAR_COLOR_PRESETS.length)
        ],
    );
    setAvatarText(editingCharacter?.avatarText ?? "");
    setIsSelf(Boolean(editingCharacter?.isSelf));
    setPendingDataUrl(null);
    setClearAvatar(false);
    setDragging(false);
    setError(null);
    setSubmitting(false);
  }, [open, editingCharacter]);

  const existingAvatarUrl = !clearAvatar
    ? resolveCharacterAvatarUrl(editingCharacter)
    : null;
  const effectivePreviewSrc = pendingDataUrl ?? existingAvatarUrl;

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    if (!ACCEPTED_MIME.has(file.type)) {
      setError("仅支持 PNG、JPG、WebP 格式图片");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError("图片大小不能超过 8MB");
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPendingDataUrl(dataUrl);
      setClearAvatar(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    void handleFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedNickname = nickname.trim();
    if (!trimmedNickname) {
      setError("请输入角色昵称");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      let saved: CharacterWithUsage;
      if (editingCharacter) {
        saved = await api.characters.update(editingCharacter.id, {
          nickname: trimmedNickname,
          bio: bio.trim(),
          avatarColor,
          avatarText: avatarText.trim() || trimmedNickname.slice(0, 1),
          isSelf,
          clearAvatar: clearAvatar && !pendingDataUrl,
        });
      } else {
        saved = await api.characters.create({
          nickname: trimmedNickname,
          bio: bio.trim(),
          avatarColor,
          avatarText: avatarText.trim() || trimmedNickname.slice(0, 1),
          isSelf,
          linkToProjectSlug,
        });
      }

      if (pendingDataUrl) {
        saved = await api.characters.uploadAvatar(saved.id, pendingDataUrl);
      }

      await onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "编辑角色" : "新建角色"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "修改后将自动同步到所有关联该角色的项目与剧集。"
              : linkToProjectSlug
                ? "创建角色到全局角色库，并自动关联到当前项目。"
                : "创建角色到全局角色库，可在任意项目中勾选关联复用。"}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Avatar uploader + fallback color/text */}
          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-foreground">
              头像 (Avatar)
            </label>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={cn(
                "flex items-center gap-3.5 rounded-xl border border-dashed p-3 transition-colors",
                dragging
                  ? "border-foreground bg-accent"
                  : "border-border bg-muted/30",
              )}
            >
              <CharacterAvatar
                previewSrc={effectivePreviewSrc}
                fallbackName={nickname}
                fallbackColor={avatarColor}
                fallbackText={avatarText}
                size="xl"
              />

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {effectivePreviewSrc ? (
                      <>
                        <Upload className="size-3" />
                        更换图片
                      </>
                    ) : (
                      <>
                        <ImagePlus className="size-3" />
                        上传图片
                      </>
                    )}
                  </Button>

                  {effectivePreviewSrc && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setPendingDataUrl(null);
                        setClearAvatar(true);
                      }}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3" />
                      移除
                    </Button>
                  )}
                </div>

                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  支持拖拽或选择 PNG / JPG / WebP，自动居中裁切为正方形；未上传时使用下方配色与文字。
                </p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    void handleFile(file);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>

            {!effectivePreviewSrc && (
              <div className="flex items-center justify-between gap-3 pt-0.5">
                <div className="flex items-center gap-1.5">
                  {AVATAR_COLOR_PRESETS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setAvatarColor(color)}
                      aria-label={`选择背景色 ${color}`}
                      className={cn(
                        "size-5 cursor-pointer rounded-full transition-transform",
                        avatarColor === color
                          ? "scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-background"
                          : "opacity-80 hover:opacity-100",
                      )}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>

                <Input
                  value={avatarText}
                  onChange={(e) => setAvatarText(e.target.value.slice(0, 2))}
                  placeholder="首字/Emoji"
                  className="h-7 w-24 text-center text-xs"
                />
              </div>
            )}
          </div>

          {/* Nickname */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">
              昵称 (Nickname)
            </label>
            <Input
              autoFocus
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="例如：张总 / 林小满 / 房东阿姨"
            />
          </div>

          {/* Bio */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">
              简介 (Bio，可选)
            </label>
            <Textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="简单描述角色性格、口癖或人设背景（仅作创作与 AI 写剧本参考，不渲染到视频中）"
              rows={3}
            />
          </div>

          {/* Default isSelf */}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5">
            <input
              type="checkbox"
              checked={isSelf}
              onChange={(e) => setIsSelf(e.target.checked)}
              className="mt-0.5 size-3.5 rounded accent-foreground"
            />
            <div className="space-y-0.5">
              <div className="text-xs font-medium text-foreground">
                默认作为「我」(isSelf)
              </div>
              <div className="text-[11px] text-muted-foreground">
                在聊天界面显示在右侧绿色气泡；不同剧集仍可按需单独切换。
              </div>
            </div>
          </label>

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
              {submitting ? "保存中..." : isEdit ? "保存修改" : "创建角色"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
