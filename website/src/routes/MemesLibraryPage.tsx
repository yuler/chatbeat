import type {
  MemeAsset,
  MemeSearchResultItem,
  MemeSearchSource,
  MessageMood,
} from "@chatbeat/shared";
import {
  Check,
  ClipboardPaste,
  Download,
  Globe,
  ImagePlus,
  Link2,
  Loader2,
  Pencil,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SidebarToggleButton } from "@/components/SidebarToggleButton";
import { StudioThemeToggle } from "@/components/StudioThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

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

const QUICK_SEARCH_CHIPS: ReadonlyArray<{ label: string; mood: MessageMood }> = [
  { label: "无语", mood: "speechless" },
  { label: "暴怒", mood: "angry" },
  { label: "滑跪求原谅", mood: "beg" },
  { label: "震惊裂开", mood: "shock" },
  { label: "吃瓜", mood: "gossip" },
  { label: "发疯", mood: "crazy" },
  { label: "委屈哭哭", mood: "sad" },
  { label: "暗爽", mood: "smug" },
  { label: "恋爱脑", mood: "sweet" },
];

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

function parseTagsInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
}

export function MemesLibraryPage() {
  const { confirm } = useWorkspaceContext();

  const [activeTab, setActiveTab] = useState<"library" | "discover">("library");
  const [memes, setMemes] = useState<MemeAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Library filters
  const [moodFilter, setMoodFilter] = useState<MessageMood | "all">("all");
  const [searchText, setSearchText] = useState("");

  // Upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadMood, setUploadMood] = useState<MessageMood>("angry");
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Edit dialog state
  const [editingMeme, setEditingMeme] = useState<MemeAsset | null>(null);
  const [editName, setEditName] = useState("");
  const [editMood, setEditMood] = useState<MessageMood>("neutral");
  const [editTags, setEditTags] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Discover / third-party search state
  const [discoverQuery, setDiscoverQuery] = useState("");
  const [discoverSource, setDiscoverSource] =
    useState<MemeSearchSource>("fabiaoqing");
  const [discoverPage, setDiscoverPage] = useState(1);
  const [discoverMood, setDiscoverMood] = useState<MessageMood>("speechless");
  const [discoverResults, setDiscoverResults] = useState<MemeSearchResultItem[]>(
    [],
  );
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverInfo, setDiscoverInfo] = useState<string | null>(null);
  const [selectedSearchIds, setSelectedSearchIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [importedSearchIds, setImportedSearchIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [importingBatch, setImportingBatch] = useState(false);
  const [importingItemId, setImportingItemId] = useState<string | null>(null);

  // Direct URL import state
  const [directUrl, setDirectUrl] = useState("");
  const [directName, setDirectName] = useState("");
  const [importingUrl, setImportingUrl] = useState(false);

  const loadMemes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.memes.list();
      setMemes(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMemes();
  }, [loadMemes]);

  const handleUploadFiles = useCallback(
    async (files: File[], targetMood: MessageMood, extraTags?: string[]) => {
      const valid = files.filter((f) =>
        /^image\/(png|jpeg|jpg|webp|gif)$/i.test(f.type),
      );
      if (valid.length === 0) {
        setError("仅支持 PNG、JPG、WebP 或 GIF 动图");
        return;
      }

      setError(null);
      setUploading(true);
      const createdList: MemeAsset[] = [];
      try {
        for (const file of valid) {
          const dataUrl = await fileToDataUrl(file);
          const fallbackName =
            file.name.replace(/\.[^.]+$/, "").slice(0, 24) || "粘贴梗图";
          const created = await api.memes.upload({
            name: fallbackName,
            mood: targetMood,
            tags: extraTags,
            dataUrl,
          });
          createdList.push(created);
        }
        if (createdList.length > 0) {
          setMemes((prev) => [...createdList, ...prev]);
          setNotice(
            createdList.length === 1
              ? `已入库「${createdList[0].name}」到全局梗图库`
              : `已批量上传 ${createdList.length} 张梗图到全局梗图库`,
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setUploading(false);
      }
    },
    [],
  );

  // Global Cmd+V clipboard image paste support anywhere on /memes
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === "file" && /^image\/(png|jpeg|jpg|webp|gif)$/i.test(item.type)) {
          const file = item.getAsFile();
          if (file) imageFiles.push(file);
        }
      }
      if (imageFiles.length === 0) return;

      e.preventDefault();
      const targetMood: MessageMood =
        activeTab === "discover"
          ? discoverMood
          : moodFilter !== "all"
            ? moodFilter
            : uploadMood;
      void handleUploadFiles(imageFiles, targetMood, ["剪贴板导入"]);
    };

    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [activeTab, discoverMood, moodFilter, uploadMood, handleUploadFiles]);

  const openEditDialog = (meme: MemeAsset) => {
    setEditingMeme(meme);
    setEditName(meme.name);
    setEditMood(meme.mood);
    setEditTags((meme.tags ?? []).join(", "));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMeme || !editName.trim()) return;
    setSavingEdit(true);
    setError(null);
    try {
      const updated = await api.memes.update(editingMeme.id, {
        name: editName.trim(),
        mood: editMood,
        tags: parseTagsInput(editTags),
      });
      setMemes((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setEditingMeme(null);
      setNotice(`已更新梗图「${updated.name}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteMeme = async (meme: MemeAsset) => {
    const ok = await confirm({
      title: `删除梗图「${meme.name}」？`,
      description: "将从本地 storage/memes/ 删除该自定义梗图文件，此操作无法撤销。",
      confirmLabel: "删除",
      destructive: true,
    });
    if (!ok) return;

    setDeletingId(meme.id);
    setError(null);
    try {
      await api.memes.delete(meme.id);
      setMemes((prev) => prev.filter((m) => m.id !== meme.id));
      setNotice(`已删除「${meme.name}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingId(null);
    }
  };

  const runSearch = async (
    query: string,
    source: MemeSearchSource,
    page: number,
    append = false,
  ) => {
    const q = query.trim();
    if (!q) return;
    setDiscoverLoading(true);
    setError(null);
    setDiscoverInfo(null);
    try {
      const res = await api.memes.search(q, source, page);
      setDiscoverPage(page);
      setDiscoverResults((prev) => {
        if (!append) return res.items;
        const existing = new Set(prev.map((i) => i.id));
        return [...prev, ...res.items.filter((i) => !existing.has(i.id))];
      });
      if (!append) {
        setSelectedSearchIds(new Set());
      }
      if (res.fallbackUsed) {
        setDiscoverInfo("发表情暂未返回结果，已自动切换 Bing 中文表情包兜底");
      } else if (res.items.length === 0) {
        setDiscoverInfo("未搜到相关表情包，可尝试换个词或切换搜索源");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDiscoverLoading(false);
    }
  };

  const handleToggleSearchSelect = (id: string) => {
    setSelectedSearchIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const importSearchItem = async (item: MemeSearchResultItem): Promise<boolean> => {
    const cleanTitle =
      item.title.replace(/[\r\n]+/g, " ").trim().slice(0, 24) ||
      discoverQuery.trim() ||
      "网络梗图";
    const tags = parseTagsInput(
      [discoverQuery.trim(), MOOD_LABEL_MAP[discoverMood] ?? ""].join(","),
    );
    const created = await api.memes.importUrl({
      url: item.imageUrl,
      name: cleanTitle,
      mood: discoverMood,
      tags,
    });
    setMemes((prev) => [created, ...prev]);
    setImportedSearchIds((prev) => new Set(prev).add(item.id));
    setSelectedSearchIds((prev) => {
      if (!prev.has(item.id)) return prev;
      const next = new Set(prev);
      next.delete(item.id);
      return next;
    });
    return true;
  };

  const handleImportSingleSearchItem = async (item: MemeSearchResultItem) => {
    setImportingItemId(item.id);
    setError(null);
    try {
      await importSearchItem(item);
      setNotice(`已下载并入库「${item.title.slice(0, 18) || "梗图"}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImportingItemId(null);
    }
  };

  const handleBatchImportSelected = async () => {
    const targets = discoverResults.filter(
      (i) => selectedSearchIds.has(i.id) && !importedSearchIds.has(i.id),
    );
    if (targets.length === 0) return;

    setImportingBatch(true);
    setError(null);
    let okCount = 0;
    let failCount = 0;
    for (const item of targets) {
      try {
        await importSearchItem(item);
        okCount += 1;
      } catch {
        failCount += 1;
      }
    }
    setImportingBatch(false);
    if (okCount > 0) {
      setNotice(
        failCount > 0
          ? `批量导入完成：成功 ${okCount} 张，失败 ${failCount} 张`
          : `已成功批量下载并入库 ${okCount} 张梗图`,
      );
    } else if (failCount > 0) {
      setError(`导入失败（${failCount} 张图片无法拉取），请换一张或切换搜索源`);
    }
  };

  const handleImportDirectUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = directUrl.trim();
    if (!url) return;
    setImportingUrl(true);
    setError(null);
    try {
      const created = await api.memes.importUrl({
        url,
        name: directName.trim() || "链接梗图",
        mood: discoverMood,
        tags: [MOOD_LABEL_MAP[discoverMood] ?? "通用"],
      });
      setMemes((prev) => [created, ...prev]);
      setDirectUrl("");
      setDirectName("");
      setNotice(`已从链接下载并入库「${created.name}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImportingUrl(false);
    }
  };

  const moodCounts = useMemo(() => {
    const counts: Record<string, number> = { all: memes.length };
    for (const m of memes) {
      counts[m.mood] = (counts[m.mood] ?? 0) + 1;
    }
    return counts;
  }, [memes]);

  const customCount = useMemo(
    () => memes.filter((m) => !m.builtin).length,
    [memes],
  );
  const builtinCount = memes.length - customCount;

  const filteredMemes = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return memes.filter((m) => {
      if (moodFilter !== "all" && m.mood !== moodFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (MOOD_LABEL_MAP[m.mood] ?? "").toLowerCase().includes(q) ||
        (m.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [memes, moodFilter, searchText]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      {/* Top Header */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4">
        <div className="flex min-w-0 items-center gap-2">
          <SidebarToggleButton />
          <div className="mx-0.5 h-4 w-px shrink-0 bg-border" />
          <ImagePlus className="size-4 shrink-0 text-foreground" />
          <h1 className="truncate text-sm font-semibold text-foreground">
            全局梗图库
          </h1>
          <Badge variant="secondary" className="font-mono-tabular text-[10px]">
            {memes.length} 张 · 自定义 {customCount} / 内置 {builtinCount}
          </Badge>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length > 0) {
                void handleUploadFiles(
                  files,
                  moodFilter !== "all" ? moodFilter : uploadMood,
                );
              }
              e.target.value = "";
            }}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setActiveTab((prev) => (prev === "library" ? "discover" : "library"))
            }
          >
            <Globe className="size-3.5" />
            {activeTab === "library" ? "三方搜图导入" : "返回我的梗图库"}
          </Button>
          <Button
            size="sm"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Upload className="size-3.5" />
            )}
            上传图片/GIF
          </Button>
          <StudioThemeToggle />
        </div>
      </header>

      {/* Main Content */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as "library" | "discover")}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
            <TabsList>
              <TabsTrigger value="library">
                <ImagePlus className="size-3.5" />
                我的梗图库 ({memes.length})
              </TabsTrigger>
              <TabsTrigger value="discover">
                <Sparkles className="size-3.5" />
                三方搜索 / 链接导入
              </TabsTrigger>
            </TabsList>

            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <ClipboardPaste className="size-3.5" />
              <span>任意位置按 ⌘V / Ctrl+V 可直接粘贴剪贴板图片入库</span>
            </div>
          </div>

          {notice && (
            <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="cursor-pointer opacity-70 hover:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}

          {error && (
            <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="cursor-pointer opacity-70 hover:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}

          {/* TAB 1: Local Meme Library */}
          <TabsContent
            value="library"
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4"
          >
            {/* Filter & Quick Upload Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMoodFilter("all")}
                  className={cn(
                    "cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                    moodFilter === "all"
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  全部 ({moodCounts.all ?? 0})
                </button>
                {MOOD_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMoodFilter(opt.value)}
                    className={cn(
                      "cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                      moodFilter === opt.value
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {opt.label}
                    {(moodCounts[opt.value] ?? 0) > 0
                      ? ` (${moodCounts[opt.value]})`
                      : ""}
                  </button>
                ))}
              </div>

              <div className="relative w-56 max-w-full">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="按名称或标签筛选..."
                  className="h-8 pl-8 text-xs"
                />
              </div>
            </div>

            {/* Drag-and-drop upload strip */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const files = Array.from(e.dataTransfer.files ?? []);
                if (files.length > 0) {
                  void handleUploadFiles(
                    files,
                    moodFilter !== "all" ? moodFilter : uploadMood,
                  );
                }
              }}
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3.5 py-2.5 text-xs transition-colors",
                dragOver
                  ? "border-foreground bg-accent/60"
                  : "border-border bg-muted/25",
              )}
            >
              <div className="flex items-center gap-2 text-muted-foreground">
                <Upload className="size-4 shrink-0" />
                <span>
                  拖拽多张 PNG / JPG / WebP / GIF 到此，或直接按 ⌘V 粘贴图片入库
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground">
                  默认归类：
                </span>
                <Select
                  value={uploadMood}
                  items={[...MOOD_OPTIONS]}
                  onValueChange={(v) => {
                    if (v) setUploadMood(v as MessageMood);
                  }}
                >
                  <SelectTrigger size="sm" className="h-7 w-24 text-xs">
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
              </div>
            </div>

            {loading ? (
              <div className="flex flex-1 items-center justify-center py-12 text-xs text-muted-foreground">
                正在加载梗图库...
              </div>
            ) : filteredMemes.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border py-14 text-center">
                <ImagePlus className="size-8 text-muted-foreground/60" />
                <p className="text-xs font-medium text-foreground">
                  当前筛选条件下暂无梗图
                </p>
                <p className="text-[11px] text-muted-foreground">
                  可切换其他情绪分类，或前往「三方搜索 / 链接导入」搜一批中文表情包
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-1"
                  onClick={() => setActiveTab("discover")}
                >
                  <Globe className="size-3.5" />
                  去搜图导入
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {filteredMemes.map((m) => (
                  <div
                    key={m.id}
                    className="group relative flex flex-col overflow-hidden rounded-lg border border-border bg-card transition-shadow hover:shadow-sm"
                  >
                    <div className="relative aspect-square w-full overflow-hidden bg-muted/40">
                      <img
                        src={`/${m.src.replace(/^\/+/, "")}`}
                        alt={m.name}
                        loading="lazy"
                        className="h-full w-full object-contain p-1.5"
                      />
                      {m.builtin ? (
                        <Badge
                          variant="secondary"
                          className="absolute top-1.5 left-1.5 bg-background/85 px-1.5 py-0 text-[10px] backdrop-blur-xs"
                        >
                          内置
                        </Badge>
                      ) : (
                        <div className="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={() => openEditDialog(m)}
                            title="编辑名称、情绪与标签"
                            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full bg-black/75 text-white hover:bg-black"
                          >
                            <Pencil className="size-3" />
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === m.id}
                            onClick={() => void handleDeleteMeme(m)}
                            title="删除自定义梗图"
                            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full bg-black/75 text-white hover:bg-destructive"
                          >
                            {deletingId === m.id ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              <Trash2 className="size-3" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col gap-1 px-2.5 py-2">
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="truncate text-xs font-medium text-foreground"
                          title={m.name}
                        >
                          {m.name}
                        </span>
                        <Badge
                          variant="muted"
                          className="shrink-0 px-1.5 py-0 text-[10px]"
                        >
                          {MOOD_LABEL_MAP[m.mood] ?? m.mood}
                        </Badge>
                      </div>
                      {m.tags && m.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {m.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-muted px-1 py-0.2 text-[10px] text-muted-foreground"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* TAB 2: Third-party Search & URL Import */}
          <TabsContent
            value="discover"
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4"
          >
            {/* Direct URL Import Card */}
            <form
              onSubmit={(e) => void handleImportDirectUrl(e)}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3"
            >
              <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Link2 className="size-3.5 text-muted-foreground" />
                <span>图片 URL 导入</span>
              </div>
              <Input
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                placeholder="粘贴 PNG / JPG / WebP / GIF 图片直链..."
                className="h-8 min-w-[220px] flex-1 text-xs"
              />
              <Input
                value={directName}
                onChange={(e) => setDirectName(e.target.value)}
                placeholder="名称（可选）"
                className="h-8 w-36 text-xs"
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={importingUrl || !directUrl.trim()}
              >
                {importingUrl ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Download className="size-3.5" />
                )}
                下载入库
              </Button>
            </form>

            {/* Chinese Meme Search Panel */}
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runSearch(discoverQuery, discoverSource, 1, false);
                  }}
                  className="flex min-w-[240px] flex-1 items-center gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={discoverQuery}
                      onChange={(e) => setDiscoverQuery(e.target.value)}
                      placeholder="搜中文表情包/梗图（如：无语猫、熊猫头暴怒、滑跪、吃瓜）"
                      className="h-9 pl-8 text-xs"
                    />
                  </div>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={discoverLoading || !discoverQuery.trim()}
                  >
                    {discoverLoading ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Search className="size-3.5" />
                    )}
                    搜索
                  </Button>
                </form>

                {/* Source selector */}
                <div className="inline-flex h-9 items-center rounded-md border border-border bg-muted/40 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setDiscoverSource("fabiaoqing");
                      if (discoverQuery.trim()) {
                        void runSearch(discoverQuery, "fabiaoqing", 1, false);
                      }
                    }}
                    className={cn(
                      "h-8 cursor-pointer rounded px-2.5 font-medium transition-colors",
                      discoverSource === "fabiaoqing"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    发表情
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDiscoverSource("bing");
                      if (discoverQuery.trim()) {
                        void runSearch(discoverQuery, "bing", 1, false);
                      }
                    }}
                    className={cn(
                      "h-8 cursor-pointer rounded px-2.5 font-medium transition-colors",
                      discoverSource === "bing"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Bing 表情包
                  </button>
                </div>

                {/* Target Mood Selector */}
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">
                    导入归类：
                  </span>
                  <Select
                    value={discoverMood}
                    items={[...MOOD_OPTIONS]}
                    onValueChange={(v) => {
                      if (v) setDiscoverMood(v as MessageMood);
                    }}
                  >
                    <SelectTrigger size="sm" className="h-9 w-24 text-xs">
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
                </div>
              </div>

              {/* Quick Mood Search Chips */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">
                  热门词：
                </span>
                {QUICK_SEARCH_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      setDiscoverQuery(chip.label);
                      setDiscoverMood(chip.mood);
                      void runSearch(chip.label, discoverSource, 1, false);
                    }}
                    className="cursor-pointer rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground/50 hover:text-foreground"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {discoverInfo && (
                <div className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                  {discoverInfo}
                </div>
              )}

              {/* Batch Action Bar */}
              {discoverResults.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                  <span className="text-xs text-muted-foreground">
                    已搜到 {discoverResults.length} 张 · 已勾选{" "}
                    <strong className="text-foreground">
                      {selectedSearchIds.size}
                    </strong>{" "}
                    张（导入时自动下载保存到本地 storage/memes/）
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        const available = discoverResults
                          .filter((i) => !importedSearchIds.has(i.id))
                          .map((i) => i.id);
                        if (selectedSearchIds.size === available.length) {
                          setSelectedSearchIds(new Set());
                        } else {
                          setSelectedSearchIds(new Set(available));
                        }
                      }}
                    >
                      {selectedSearchIds.size > 0 ? "清空勾选" : "全选当前结果"}
                    </Button>
                    <Button
                      size="sm"
                      disabled={importingBatch || selectedSearchIds.size === 0}
                      onClick={() => void handleBatchImportSelected()}
                    >
                      {importingBatch ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Download className="size-3.5" />
                      )}
                      批量导入已选 ({selectedSearchIds.size})
                    </Button>
                  </div>
                </div>
              )}

              {/* Search Results Grid */}
              {discoverResults.length > 0 && (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                    {discoverResults.map((item) => {
                      const isSelected = selectedSearchIds.has(item.id);
                      const isImported = importedSearchIds.has(item.id);
                      const isImportingThis = importingItemId === item.id;

                      return (
                        <div
                          key={item.id}
                          onClick={() => {
                            if (!isImported) handleToggleSearchSelect(item.id);
                          }}
                          className={cn(
                            "group relative flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-background transition-all",
                            isImported
                              ? "border-emerald-500/50 bg-emerald-500/5"
                              : isSelected
                                ? "border-foreground ring-2 ring-foreground/20"
                                : "border-border hover:border-foreground/40",
                          )}
                        >
                          <div className="relative aspect-square w-full overflow-hidden bg-muted/40">
                            <img
                              src={api.memes.proxyImageUrl(item.thumbUrl)}
                              alt={item.title}
                              loading="lazy"
                              className="h-full w-full object-contain p-1.5"
                            />
                            <div className="absolute top-1.5 left-1.5">
                              {isImported ? (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-medium text-white shadow-xs">
                                  <Check className="size-2.5" />
                                  已入库
                                </span>
                              ) : (
                                <span
                                  className={cn(
                                    "inline-flex size-5 items-center justify-center rounded border text-xs transition-colors",
                                    isSelected
                                      ? "border-foreground bg-foreground text-background"
                                      : "border-border bg-background/85 text-transparent",
                                  )}
                                >
                                  <Check className="size-3" />
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                            <span
                              className="truncate text-[11px] text-foreground"
                              title={item.title}
                            >
                              {item.title}
                            </span>
                            {!isImported && (
                              <Button
                                variant="outline"
                                size="xs"
                                disabled={isImportingThis || importingBatch}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleImportSingleSearchItem(item);
                                }}
                                className="h-6 shrink-0 px-1.5 text-[10px]"
                              >
                                {isImportingThis ? (
                                  <Loader2 className="size-3 animate-spin" />
                                ) : (
                                  "导入"
                                )}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex justify-center pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={discoverLoading}
                      onClick={() =>
                        void runSearch(
                          discoverQuery,
                          discoverSource,
                          discoverPage + 1,
                          true,
                        )
                      }
                    >
                      {discoverLoading ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : null}
                      加载下一页
                    </Button>
                  </div>
                </>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* Edit Custom Meme Dialog */}
      <Dialog
        open={Boolean(editingMeme)}
        onOpenChange={(open) => {
          if (!open) setEditingMeme(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>编辑梗图信息</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void handleSaveEdit(e)} className="mt-3 space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">名称</label>
              <Input
                autoFocus
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="输入梗图名称"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">
                情绪分类
              </label>
              <Select
                value={editMood}
                items={[...MOOD_OPTIONS]}
                onValueChange={(v) => {
                  if (v) setEditMood(v as MessageMood);
                }}
              >
                <SelectTrigger size="sm" className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MOOD_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">
                关键词标签（逗号或空格分隔）
              </label>
              <Input
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                placeholder="例如：无语, 猫猫, 冷漠"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingMeme(null)}
                disabled={savingEdit}
              >
                取消
              </Button>
              <Button type="submit" disabled={savingEdit || !editName.trim()}>
                {savingEdit ? "保存中..." : "保存"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
