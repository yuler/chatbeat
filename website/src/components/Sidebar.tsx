import {
  type EpisodeSummary,
  type ProjectWithEpisodes,
  formatVersionCopyText,
  formatVersionSummaryLines,
} from "@chatbeat/shared";
import {
  Check,
  Copy,
  Film,
  FolderKanban,
  ImagePlus,
  Keyboard,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  Users,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NotificationBellPanel } from "@/components/NotificationBellPanel";
import { ProjectSwitcher } from "@/components/ProjectSwitcher";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ShortcutKbd } from "@/components/ui/kbd";
import type { StudioNotificationItem } from "@/hooks/useStudioNotifications";
import {
  toggleShortcutHelpOpen,
  useShowKbdHints,
} from "@/hooks/useShortcutStore";
import { api } from "@/lib/api";
import { withShortcutTitle } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { WEBSITE_VERSION, WEBSITE_VERSION_INFO } from "@/lib/version";

interface SidebarProps {
  projects: ProjectWithEpisodes[];
  activeProject: ProjectWithEpisodes | null;
  activeEpisodeSlug: string | null;
  isLobbyActive: boolean;
  isGlobalCharactersActive: boolean;
  isGlobalMemesActive: boolean;
  isCharactersActive: boolean;
  onSelectProject: (projectSlug: string) => void;
  onOpenLobby: () => void;
  onOpenGlobalCharacters: () => void;
  onOpenGlobalMemes: () => void;
  onOpenCharacters: (projectSlug: string) => void;
  notificationItems: StudioNotificationItem[];
  notificationUnreadCount: number;
  notificationActiveJobCount: number;
  onSelectNotification: (item: StudioNotificationItem) => void;
  onMarkAllNotificationsRead: () => void;
  onClearNotifications: () => void;
  onSelectEpisode: (projectSlug: string, episodeSlug: string) => void;
  onOpenCreateProject: () => void;
  onOpenCreateEpisode: (
    project: ProjectWithEpisodes,
    cloneFrom?: { projectSlug: string; episodeSlug: string },
  ) => void;
  onRenameEpisode: (
    projectSlug: string,
    episodeSlug: string,
    title: string,
  ) => Promise<void>;
  onDeleteEpisode: (
    projectSlug: string,
    episode: EpisodeSummary,
  ) => Promise<void>;
}

export function Sidebar({
  projects,
  activeProject,
  activeEpisodeSlug,
  isLobbyActive,
  isGlobalCharactersActive,
  isGlobalMemesActive,
  isCharactersActive,
  onSelectProject,
  onOpenLobby,
  onOpenGlobalCharacters,
  onOpenGlobalMemes,
  onOpenCharacters,
  notificationItems,
  notificationUnreadCount,
  notificationActiveJobCount,
  onSelectNotification,
  onMarkAllNotificationsRead,
  onClearNotifications,
  onSelectEpisode,
  onOpenCreateProject,
  onOpenCreateEpisode,
  onRenameEpisode,
  onDeleteEpisode,
}: SidebarProps) {
  const [renamingEp, setRenamingEp] = useState<EpisodeSummary | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [showKbd, setShowKbd] = useShowKbdHints();
  const [apiVersion, setApiVersion] = useState<string | null>(null);
  const [copiedVersion, setCopiedVersion] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    void api
      .health()
      .then((res) => {
        if (!active) return;
        setApiVersion(res.version?.trim() || null);
      })
      .catch(() => {
        if (!active) return;
        setApiVersion(null);
      });
    return () => {
      active = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const versionTooltipLines = formatVersionSummaryLines(
    "Website",
    WEBSITE_VERSION_INFO,
    apiVersion,
  );
  const versionCopyText = formatVersionCopyText(
    "Website",
    WEBSITE_VERSION_INFO,
    apiVersion,
  );

  const handleCopyVersion = async () => {
    try {
      await navigator.clipboard.writeText(versionCopyText);
      setCopiedVersion(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedVersion(false);
        copyTimerRef.current = null;
      }, 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const openRenameDialog = (ep: EpisodeSummary) => {
    setRenamingEp(ep);
    setRenameDraft(ep.title);
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !renamingEp || !renameDraft.trim()) return;
    setRenaming(true);
    try {
      await onRenameEpisode(activeProject.slug, renamingEp.slug, renameDraft.trim());
      setRenamingEp(null);
    } finally {
      setRenaming(false);
    }
  };

  return (
    <aside className="flex h-full w-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground select-none">
      <ProjectSwitcher
        projects={projects}
        activeProject={activeProject}
        isLobbyActive={isLobbyActive}
        onSelectProject={onSelectProject}
        onOpenLobby={onOpenLobby}
        onOpenCreateProject={onOpenCreateProject}
      />

      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3">
        {activeProject ? (
          <div className="space-y-3">
            {/* Project Characters nav entry */}
            <button
              type="button"
              onClick={() => onOpenCharacters(activeProject.slug)}
              title="项目角色 (G → R)"
              className={cn(
                "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs transition-colors",
                isCharactersActive
                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                  : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Users className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">项目角色</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="font-mono-tabular text-[11px] text-muted-foreground">
                  {activeProject.characterCount ?? 0}
                </span>
                <ShortcutKbd keys={["G", "R"]} />
              </span>
            </button>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  剧集 · {activeProject.episodes.length}
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  title={withShortcutTitle("新建剧集", "shift+N")}
                  onClick={() => onOpenCreateEpisode(activeProject)}
                >
                  <Plus className="size-3.5" />
                </Button>
              </div>

            {activeProject.episodes.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border px-3 py-5 text-center">
                <p className="text-xs text-muted-foreground">暂无剧集</p>
                <Button
                  variant="outline"
                  size="xs"
                  className="mt-2.5"
                  onClick={() => onOpenCreateEpisode(activeProject)}
                >
                  <Plus className="size-3" />
                  新建剧集
                </Button>
              </div>
            ) : (
              <div className="space-y-0.5">
                {activeProject.episodes.map((ep) => {
                  const isActive =
                    !isLobbyActive &&
                    !isGlobalCharactersActive &&
                    !isGlobalMemesActive &&
                    !isCharactersActive &&
                    activeEpisodeSlug === ep.slug;
                  return (
                    <div
                      key={ep.slug}
                      className={cn(
                        "group flex items-center gap-1 rounded-md px-2 py-1.5 text-xs transition-colors",
                        isActive
                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                          : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectEpisode(activeProject.slug, ep.slug)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                      >
                        <Film className="size-3.5 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate leading-tight">{ep.title}</div>
                          <div className="truncate font-mono-tabular text-[10px] text-muted-foreground">
                            {ep.slug} · {ep.durationSec}s
                          </div>
                        </div>
                      </button>

                      <DropdownMenu>
                        <DropdownMenuTrigger
                          aria-label="剧集操作"
                          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground opacity-0 transition-opacity hover:bg-background/70 hover:text-foreground group-hover:opacity-100 data-popup-open:opacity-100"
                        >
                          <MoreHorizontal className="size-3.5" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openRenameDialog(ep)}>
                            <Pencil />
                            重命名
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              onOpenCreateEpisode(activeProject, {
                                projectSlug: activeProject.slug,
                                episodeSlug: ep.slug,
                              })
                            }
                          >
                            <Copy />
                            复制剧集
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => void onDeleteEpisode(activeProject.slug, ep)}
                          >
                            <Trash2 />
                            删除剧集
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  );
                })}
              </div>
            )}
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-border px-3 py-6 text-center">
            <p className="text-xs text-muted-foreground">还没有项目</p>
            <Button
              variant="outline"
              size="xs"
              className="mt-2.5"
              onClick={onOpenCreateProject}
            >
              <Plus className="size-3" />
              新建项目
            </Button>
          </div>
        )}
      </div>

      {/* Bottom utility bar */}
      <div className="shrink-0 space-y-0.5 border-t border-sidebar-border px-2 py-2">
        <button
          type="button"
          onClick={onOpenLobby}
          title="全部项目 (G → H)"
          className={cn(
            "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors",
            isLobbyActive
              ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
              : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
          )}
        >
          <FolderKanban className="size-3.5 shrink-0" />
          <span className="flex-1 text-left">全部项目</span>
          <ShortcutKbd keys={["G", "H"]} />
        </button>

        <button
          type="button"
          onClick={onOpenGlobalCharacters}
          title="全局角色库 (G → C)"
          className={cn(
            "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors",
            isGlobalCharactersActive
              ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
              : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
          )}
        >
          <Users className="size-3.5 shrink-0" />
          <span className="flex-1 text-left">全局角色库</span>
          <ShortcutKbd keys={["G", "C"]} />
        </button>

        <button
          type="button"
          onClick={onOpenGlobalMemes}
          title="全局梗图库 (G → M)"
          className={cn(
            "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors",
            isGlobalMemesActive
              ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
              : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
          )}
        >
          <ImagePlus className="size-3.5 shrink-0" />
          <span className="flex-1 text-left">全局梗图库</span>
          <ShortcutKbd keys={["G", "M"]} />
        </button>

        <NotificationBellPanel
          items={notificationItems}
          unreadCount={notificationUnreadCount}
          activeJobCount={notificationActiveJobCount}
          onSelectItem={onSelectNotification}
          onMarkAllRead={onMarkAllNotificationsRead}
          onClear={onClearNotifications}
        />

        <div className="flex items-center gap-1 pt-1">
          <button
            type="button"
            onClick={toggleShortcutHelpOpen}
            title="打开快捷键指南 (?)"
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-foreground"
          >
            <Keyboard className="size-3.5 shrink-0" />
            <span className="flex-1 truncate text-left">快捷键</span>
            <ShortcutKbd keys="?" alwaysShow />
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={showKbd}
            onClick={() => setShowKbd(!showKbd)}
            title={
              showKbd
                ? "当前已开启按钮 KBD 提示，点击关闭"
                : "当前已隐藏按钮 KBD 提示，点击开启"
            }
            className={cn(
              "shrink-0 cursor-pointer rounded-md border px-2 py-1 font-mono text-[10px] font-medium transition-colors",
              showKbd
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-muted/40 text-muted-foreground hover:text-foreground",
            )}
          >
            KBD
          </button>
        </div>

        <div className="group/ver relative pt-1">
          <button
            type="button"
            onClick={() => void handleCopyVersion()}
            title={`${versionCopyText}\n点击复制版本信息`}
            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-[10px] text-muted-foreground/75 transition-colors hover:bg-sidebar-accent/50 hover:text-foreground"
          >
            <span className="truncate font-mono">{WEBSITE_VERSION}</span>
            <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground/70 group-hover/ver:text-foreground">
              {copiedVersion ? (
                <>
                  <Check className="size-3 text-emerald-500" />
                  <span className="text-emerald-500">已复制</span>
                </>
              ) : (
                <Copy className="size-2.5 opacity-0 transition-opacity group-hover/ver:opacity-100" />
              )}
            </span>
          </button>

          <div
            role="tooltip"
            className="pointer-events-none invisible absolute right-1 bottom-full left-1 z-30 mb-1.5 rounded-md border border-border bg-popover px-2.5 py-2 text-[11px] text-popover-foreground opacity-0 shadow-md transition-opacity duration-150 group-hover/ver:visible group-hover/ver:opacity-100"
          >
            <div className="space-y-0.5 font-mono text-[10px] leading-relaxed">
              {versionTooltipLines.map((line) => (
                <div key={line} className="truncate">
                  {line}
                </div>
              ))}
            </div>
            <div className="mt-1 border-t border-border/60 pt-1 text-[10px] text-muted-foreground">
              点击复制版本信息
            </div>
          </div>
        </div>
      </div>

      {/* Rename Episode Dialog */}
      <Dialog
        open={Boolean(renamingEp)}
        onOpenChange={(open) => {
          if (!open) setRenamingEp(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>重命名剧集</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRenameSubmit} className="mt-3 space-y-3">
            <Input
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              placeholder="输入新的剧集名称"
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenamingEp(null)}
                disabled={renaming}
              >
                取消
              </Button>
              <Button type="submit" disabled={renaming || !renameDraft.trim()}>
                {renaming ? "保存中..." : "保存"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
