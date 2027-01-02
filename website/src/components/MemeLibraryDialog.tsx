import type { MemeAsset, MessageMood } from "@chatbeat/shared";
import { ImagePlus, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { api } from "@/lib/api";

const MOOD_OPTIONS: ReadonlyArray<{ value: MessageMood; label: string }> = [
  { value: "angry", label: "暴怒" },
  { value: "beg", label: "跪求" },
  { value: "shock", label: "震惊" },
  { value: "speechless", label: "无语" },
  { value: "sad", label: "委屈" },
  { value: "sweet", label: "心动" },
  { value: "smug", label: "暗爽" },
  { value: "gossip", label: "吃瓜" },
  { value: "crazy", label: "发疯" },
  { value: "neutral", label: "通用" },
];

const MOOD_LABEL_MAP: Record<MessageMood, string> = Object.fromEntries(
  MOOD_OPTIONS.map((o) => [o.value, o.label]),
) as Record<MessageMood, string>;

interface MemeLibraryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  memes: MemeAsset[];
  onMemesChange: (next: MemeAsset[]) => void;
}

export function MemeLibraryDialog({
  open,
  onOpenChange,
  memes,
  onMemesChange,
}: MemeLibraryDialogProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState("");
  const [mood, setMood] = useState<MessageMood>("angry");
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File) => {
    setError(null);
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setError("仅支持 PNG、JPG、WebP 或 GIF 动图");
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("读取图片失败"));
        reader.readAsDataURL(file);
      });
      const fallbackName = file.name.replace(/\.[^.]+$/, "").slice(0, 20) || "自定义梗图";
      const created = await api.memes.upload({
        name: name.trim() || fallbackName,
        mood,
        dataUrl,
      });
      onMemesChange([created, ...memes]);
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    setDeletingId(id);
    try {
      await api.memes.delete(id);
      onMemesChange(memes.filter((m) => m.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ImagePlus className="size-4" />
            梗图伴舞素材库
          </DialogTitle>
          <DialogDescription>
            内置 9 款高魔性情绪贴纸开箱即用；也可拖拽或上传你的抖音网红 PNG / WebP / GIF 动图，立即在「切片舞台」的伴舞下拉中使用。
          </DialogDescription>
        </DialogHeader>

        {/* Upload bar */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void handleFile(f);
          }}
          className={`flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-3 transition-colors ${
            dragOver
              ? "border-foreground bg-accent/60"
              : "border-border bg-muted/30"
          }`}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="给梗图起个名（留空用文件名）"
            className="h-8 flex-1 min-w-[160px] text-xs"
          />
          <Select
            value={mood}
            items={[...MOOD_OPTIONS]}
            onValueChange={(v) => {
              if (v) setMood(v as MessageMood);
            }}
          >
            <SelectTrigger size="sm" className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {MOOD_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = "";
            }}
          />
          <Button
            size="sm"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="size-3.5" />
            {uploading ? "上传中..." : "上传图片/GIF"}
          </Button>
        </div>

        {error && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        )}

        {/* Meme grid */}
        <div className="grid max-h-[380px] grid-cols-3 gap-3 overflow-y-auto pr-1 sm:grid-cols-4">
          {memes.map((m) => (
            <div
              key={m.id}
              className="group relative flex flex-col overflow-hidden rounded-lg border border-border bg-card"
            >
              <div className="aspect-square w-full overflow-hidden bg-muted/40">
                <img
                  src={`/${m.src.replace(/^\/+/, "")}`}
                  alt={m.name}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                <span className="truncate text-[11px] font-medium text-foreground">
                  {m.name}
                </span>
                <Badge variant="muted" className="shrink-0 px-1 py-0 text-[10px]">
                  {MOOD_LABEL_MAP[m.mood] ?? m.mood}
                </Badge>
              </div>
              {!m.builtin && (
                <button
                  type="button"
                  disabled={deletingId === m.id}
                  onClick={() => void handleDelete(m.id)}
                  title="删除自定义梗图"
                  className="absolute right-1.5 top-1.5 inline-flex size-6 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition-opacity hover:bg-destructive group-hover:opacity-100"
                >
                  <Trash2 className="size-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
