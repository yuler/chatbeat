import type {
  EpisodeSummary,
  ProjectWithEpisodes,
  ThemeMode,
} from "@chatbeat/shared";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Outlet,
  useMatch,
  useNavigate,
  useOutletContext,
  useParams,
} from "react-router";
import { CommandPalette } from "@/components/CommandPalette";
import { CreateEpisodeDialog } from "@/components/CreateEpisodeDialog";
import { CreateProjectDialog } from "@/components/CreateProjectDialog";
import { ShortcutHelpController } from "@/components/ShortcutHelpDialog";
import { Sidebar } from "@/components/Sidebar";
import { StudioNotificationOverlay } from "@/components/StudioNotificationOverlay";
import { Button } from "@/components/ui/button";
import { useConfirm, type ConfirmOptions } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useGlobalShortcuts } from "@/hooks/useGlobalShortcuts";
import { useCompactLayout } from "@/hooks/useMediaQuery";
import {
  useStudioNotifications,
  type StudioNotificationItem,
  type StudioToastItem,
} from "@/hooks/useStudioNotifications";
import { useStudioTheme, type StudioTheme } from "@/hooks/useStudioTheme";
import { api } from "@/lib/api";
import { focusFlowMusicTabViaExtension } from "@/lib/extensionBridge";
import type { EpisodeTabId } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { WorkspaceActionsProvider } from "@/lib/workspaceActions";

export const LAST_PROJECT_KEY = "chatbeat:lastProjectSlug";
export const LAST_EPISODE_KEY = "chatbeat:lastEpisodeSlug";
const SIDEBAR_COLLAPSED_KEY = "chatbeat:sidebarCollapsed";
const SIDEBAR_WIDTH_KEY = "chatbeat:sidebarWidth";
const SIDEBAR_WIDTH_MIN = 180;
const SIDEBAR_WIDTH_MAX = 400;
const SIDEBAR_WIDTH_DEFAULT = 224;

function clampSidebarWidth(width: number): number {
  return Math.min(
    SIDEBAR_WIDTH_MAX,
    Math.max(SIDEBAR_WIDTH_MIN, Math.round(width)),
  );
}

function readSidebarWidth(): number {
  try {
    const raw = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    if (raw == null) return SIDEBAR_WIDTH_DEFAULT;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return SIDEBAR_WIDTH_DEFAULT;
    return clampSidebarWidth(parsed);
  } catch {
    return SIDEBAR_WIDTH_DEFAULT;
  }
}

function persistSidebarWidth(width: number) {
  try {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width));
  } catch {
    // ignore
  }
}

export interface WorkspaceContextValue {
  projects: ProjectWithEpisodes[];
  loading: boolean;
  error: string | null;
  activeProject: ProjectWithEpisodes | null;
  studioTheme: StudioTheme;
  toggleStudioTheme: () => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  refreshProjects: () => Promise<ProjectWithEpisodes[]>;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  selectProject: (projectSlug: string) => void;
  selectEpisode: (projectSlug: string, episodeSlug: string) => void;
  openCreateProject: () => void;
  openEditProject: (project: ProjectWithEpisodes) => void;
  openCreateEpisode: (
    project: ProjectWithEpisodes,
    cloneFrom?: { projectSlug: string; episodeSlug: string },
  ) => void;
  openRenameEpisode: (projectSlug: string, episode: EpisodeSummary) => void;
  deleteProject: (project: ProjectWithEpisodes) => Promise<void>;
  deleteEpisode: (projectSlug: string, episode: EpisodeSummary) => Promise<void>;
  renameEpisode: (
    projectSlug: string,
    episodeSlug: string,
    title: string,
  ) => Promise<void>;
  notifications: ReturnType<typeof useStudioNotifications>;
}

export function useWorkspaceContext(): WorkspaceContextValue {
  return useOutletContext<WorkspaceContextValue>();
}

export function WorkspaceLayout() {
  const navigate = useNavigate();
  const params = useParams<{ projectSlug?: string; episodeSlug?: string }>();
  const isLobbyActive = Boolean(useMatch("/projects"));
  const isGlobalCharactersActive = Boolean(useMatch("/characters"));
  const isGlobalMemesActive = Boolean(useMatch("/memes"));
  const isCharactersActive = Boolean(useMatch("/projects/:projectSlug/characters"));

  const { theme: studioTheme, toggleTheme: toggleStudioTheme } = useStudioTheme();
  const { confirm, confirmDialog } = useConfirm();
  const notifications = useStudioNotifications();

  const [projects, setProjects] = useState<ProjectWithEpisodes[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const compactLayout = useCompactLayout();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [sidebarWidth, setSidebarWidth] = useState<number>(readSidebarWidth);
  const [sidebarResizing, setSidebarResizing] = useState(false);
  const [sidebarCollapseAnimating, setSidebarCollapseAnimating] =
    useState(false);
  const sidebarWidthRef = useRef(sidebarWidth);
  const sidebarDragRef = useRef<{ startX: number; startWidth: number } | null>(
    null,
  );
  const sidebarCollapseAnimTimerRef = useRef<number | null>(null);

  const [lastProjectSlug, setLastProjectSlug] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_PROJECT_KEY);
    } catch {
      return null;
    }
  });

  const [lastEpisodeSlug, setLastEpisodeSlug] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_EPISODE_KEY);
    } catch {
      return null;
    }
  });

  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [editingProject, setEditingProject] =
    useState<ProjectWithEpisodes | null>(null);

  const [episodeDialogOpen, setEpisodeDialogOpen] = useState(false);
  const [episodeDialogProject, setEpisodeDialogProject] =
    useState<ProjectWithEpisodes | null>(null);
  const [episodeDialogCloneFrom, setEpisodeDialogCloneFrom] = useState<{
    projectSlug: string;
    episodeSlug: string;
  } | null>(null);

  const [renamingTarget, setRenamingTarget] = useState<{
    projectSlug: string;
    episode: EpisodeSummary;
  } | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renaming, setRenaming] = useState(false);

  const startSidebarCollapseAnimation = useCallback(() => {
    setSidebarCollapseAnimating(true);
    if (sidebarCollapseAnimTimerRef.current !== null) {
      window.clearTimeout(sidebarCollapseAnimTimerRef.current);
    }
    sidebarCollapseAnimTimerRef.current = window.setTimeout(() => {
      setSidebarCollapseAnimating(false);
      sidebarCollapseAnimTimerRef.current = null;
    }, 220);
  }, []);

  useEffect(() => {
    return () => {
      if (sidebarCollapseAnimTimerRef.current !== null) {
        window.clearTimeout(sidebarCollapseAnimTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!compactLayout) setMobileNavOpen(false);
  }, [compactLayout]);

  useEffect(() => {
    if (compactLayout) setMobileNavOpen(false);
  }, [compactLayout, params.projectSlug, params.episodeSlug, isLobbyActive, isGlobalCharactersActive, isCharactersActive]);

  const toggleSidebar = useCallback(() => {
    if (compactLayout) {
      setMobileNavOpen((prev) => !prev);
      return;
    }
    startSidebarCollapseAnimation();
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [compactLayout, startSidebarCollapseAnimation]);

  const expandSidebar = useCallback(() => {
    if (compactLayout) {
      setMobileNavOpen(true);
      return;
    }
    startSidebarCollapseAnimation();
    setSidebarCollapsed(false);
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "false");
    } catch {
      // ignore
    }
  }, [compactLayout, startSidebarCollapseAnimation]);

  useEffect(() => {
    if (!sidebarResizing) return;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    return () => {
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
    };
  }, [sidebarResizing]);

  const handleSidebarResizePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      sidebarDragRef.current = {
        startX: event.clientX,
        startWidth: sidebarWidthRef.current,
      };
      setSidebarResizing(true);
    },
    [],
  );

  const handleSidebarResizePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = sidebarDragRef.current;
      if (!drag) return;
      const next = clampSidebarWidth(
        drag.startWidth + (event.clientX - drag.startX),
      );
      sidebarWidthRef.current = next;
      setSidebarWidth(next);
    },
    [],
  );

  const endSidebarResize = useCallback(() => {
    if (!sidebarDragRef.current) return;
    sidebarDragRef.current = null;
    setSidebarResizing(false);
    persistSidebarWidth(sidebarWidthRef.current);
  }, []);

  const handleSidebarResizePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      endSidebarResize();
    },
    [endSidebarResize],
  );

  const resetSidebarWidth = useCallback(() => {
    sidebarWidthRef.current = SIDEBAR_WIDTH_DEFAULT;
    setSidebarWidth(SIDEBAR_WIDTH_DEFAULT);
    persistSidebarWidth(SIDEBAR_WIDTH_DEFAULT);
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      setError(null);
      const list = await api.projects.list();
      setProjects(list);
      return list;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    if (params.projectSlug) {
      setLastProjectSlug(params.projectSlug);
      try {
        localStorage.setItem(LAST_PROJECT_KEY, params.projectSlug);
      } catch {
        // ignore
      }
    }
    if (params.episodeSlug) {
      setLastEpisodeSlug(params.episodeSlug);
      try {
        localStorage.setItem(LAST_EPISODE_KEY, params.episodeSlug);
      } catch {
        // ignore
      }
    }
  }, [params.projectSlug, params.episodeSlug]);

  const activeProject = useMemo(() => {
    if (params.projectSlug) {
      return projects.find((p) => p.slug === params.projectSlug) ?? null;
    }
    if (lastProjectSlug) {
      const found = projects.find((p) => p.slug === lastProjectSlug);
      if (found) return found;
    }
    return projects[0] ?? null;
  }, [projects, params.projectSlug, lastProjectSlug]);

  const selectProject = useCallback(
    (projectSlug: string) => {
      const proj = projects.find((p) => p.slug === projectSlug);
      const firstEp = proj?.episodes[0];
      if (firstEp) {
        navigate(`/projects/${projectSlug}/episodes/${firstEp.slug}`);
      } else {
        navigate(`/projects/${projectSlug}`);
      }
    },
    [navigate, projects],
  );

  const selectEpisode = useCallback(
    (projectSlug: string, episodeSlug: string) => {
      navigate(`/projects/${projectSlug}/episodes/${episodeSlug}`);
    },
    [navigate],
  );

  const switchEpisodeTab = useCallback(
    (projectSlug: string, episodeSlug: string, tab: EpisodeTabId) => {
      navigate(`/projects/${projectSlug}/episodes/${episodeSlug}?tab=${tab}`);
    },
    [navigate],
  );

  const openEpisodeJson = useCallback(
    (projectSlug: string, episodeSlug: string) => {
      navigate(`/projects/${projectSlug}/episodes/${episodeSlug}?tab=json`);
    },
    [navigate],
  );

  const openLobby = useCallback(() => {
    navigate("/projects");
  }, [navigate]);

  const openGlobalCharacters = useCallback(() => {
    navigate("/characters");
  }, [navigate]);

  const openGlobalMemes = useCallback(() => {
    navigate("/memes");
  }, [navigate]);

  const openCharacters = useCallback(
    (projectSlug: string) => {
      navigate(`/projects/${projectSlug}/characters`);
    },
    [navigate],
  );

  const openCreateProject = useCallback(() => {
    setEditingProject(null);
    setProjectDialogOpen(true);
  }, []);

  const openEditProject = useCallback((project: ProjectWithEpisodes) => {
    setEditingProject(project);
    setProjectDialogOpen(true);
  }, []);

  const openCreateEpisode = useCallback(
    (
      project: ProjectWithEpisodes,
      cloneFrom?: { projectSlug: string; episodeSlug: string },
    ) => {
      setEpisodeDialogProject(project);
      setEpisodeDialogCloneFrom(cloneFrom ?? null);
      setEpisodeDialogOpen(true);
    },
    [],
  );

  const handleProjectDialogSubmit = useCallback(
    async (input: { name: string; slug?: string; description?: string }) => {
      if (editingProject) {
        await api.projects.update(editingProject.slug, {
          name: input.name,
          description: input.description,
        });
        await refreshProjects();
      } else {
        const created = await api.projects.create(input);
        await refreshProjects();
        navigate(`/projects/${created.slug}`);
      }
    },
    [editingProject, navigate, refreshProjects],
  );

  const handleEpisodeDialogSubmit = useCallback(
    async (
      projectSlug: string,
      input: {
        title: string;
        slug?: string;
        theme?: ThemeMode;
        cloneFrom?: { projectSlug: string; episodeSlug: string } | null;
      },
    ) => {
      const res = await api.episodes.create(projectSlug, input);
      await refreshProjects();
      navigate(`/projects/${projectSlug}/episodes/${res.episode.slug}`);
    },
    [navigate, refreshProjects],
  );

  const handleRenameEpisode = useCallback(
    async (projectSlug: string, episodeSlug: string, title: string) => {
      await api.episodes.rename(projectSlug, episodeSlug, title);
      await refreshProjects();
    },
    [refreshProjects],
  );

  const openRenameEpisode = useCallback(
    (projectSlug: string, episode: EpisodeSummary) => {
      setRenamingTarget({ projectSlug, episode });
      setRenameDraft(episode.title);
    },
    [],
  );

  const handleRenameDialogSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!renamingTarget || !renameDraft.trim()) return;
      setRenaming(true);
      try {
        await handleRenameEpisode(
          renamingTarget.projectSlug,
          renamingTarget.episode.slug,
          renameDraft.trim(),
        );
        setRenamingTarget(null);
      } finally {
        setRenaming(false);
      }
    },
    [handleRenameEpisode, renameDraft, renamingTarget],
  );

  const handleDeleteProject = useCallback(
    async (project: ProjectWithEpisodes) => {
      const ok = await confirm({
        title: `删除项目「${project.name}」？`,
        description: `将永久删除该项目下的 ${project.episodes.length} 个剧集及本地存储文件，此操作无法撤销。`,
        confirmLabel: "删除项目",
        destructive: true,
      });
      if (!ok) return;
      await api.projects.delete(project.slug);
      const updated = await refreshProjects();
      if (params.projectSlug === project.slug) {
        if (updated.length > 0) {
          const next = updated[0];
          navigate(
            next.episodes[0]
              ? `/projects/${next.slug}/episodes/${next.episodes[0].slug}`
              : `/projects/${next.slug}`,
          );
        } else {
          navigate("/projects");
        }
      }
    },
    [confirm, navigate, params.projectSlug, refreshProjects],
  );

  const handleDeleteEpisode = useCallback(
    async (projectSlug: string, episode: EpisodeSummary) => {
      const ok = await confirm({
        title: `删除剧集「${episode.title}」？`,
        description: `将永久删除剧集「${projectSlug}/${episode.slug}」及其关联的音频、图片与渲染视频。`,
        confirmLabel: "删除剧集",
        destructive: true,
      });
      if (!ok) return;
      await api.episodes.delete(projectSlug, episode.slug);
      const updated = await refreshProjects();
      if (
        params.projectSlug === projectSlug &&
        params.episodeSlug === episode.slug
      ) {
        const proj = updated.find((p) => p.slug === projectSlug);
        const nextEp = proj?.episodes[0];
        if (nextEp) {
          navigate(`/projects/${projectSlug}/episodes/${nextEp.slug}`);
        } else {
          navigate(`/projects/${projectSlug}`);
        }
      }
    },
    [confirm, navigate, params.episodeSlug, params.projectSlug, refreshProjects],
  );

  const activeEpisodeSlug = useMemo(() => {
    if (params.episodeSlug) return params.episodeSlug;
    if (
      activeProject &&
      lastEpisodeSlug &&
      activeProject.episodes.some((ep) => ep.slug === lastEpisodeSlug)
    ) {
      return lastEpisodeSlug;
    }
    return null;
  }, [activeProject, lastEpisodeSlug, params.episodeSlug]);

  const handleSelectNotification = useCallback(
    (item: StudioNotificationItem) => {
      notifications.markRead(item.id);
      if (item.status === "error" && typeof item.tabId === "number") {
        void focusFlowMusicTabViaExtension(item.tabId).then((res) => {
          if (!res.ok) {
            notifications.pushToast({
              variant: "info",
              title: "标签页已关闭，已为你跳转至剧集音乐页",
              detail: res.error || "可重新发起生成",
            });
            navigate(
              `/projects/${item.projectSlug}/episodes/${item.episodeSlug}?tab=music-prompt`,
            );
          }
        });
        return;
      }
      navigate(
        `/projects/${item.projectSlug}/episodes/${item.episodeSlug}?tab=music-prompt`,
      );
    },
    [navigate, notifications],
  );

  const handleToastAction = useCallback(
    (toast: StudioToastItem) => {
      if (toast.notificationId) {
        notifications.markRead(toast.notificationId);
      }
      if (toast.variant === "error" && typeof toast.tabId === "number") {
        void focusFlowMusicTabViaExtension(toast.tabId).then((res) => {
          if (!res.ok && toast.projectSlug && toast.episodeSlug) {
            navigate(
              `/projects/${toast.projectSlug}/episodes/${toast.episodeSlug}?tab=music-prompt`,
            );
          }
        });
        return;
      }
      if (toast.projectSlug && toast.episodeSlug) {
        navigate(
          `/projects/${toast.projectSlug}/episodes/${toast.episodeSlug}?tab=music-prompt`,
        );
      }
    },
    [navigate, notifications],
  );

  useGlobalShortcuts({
    projects,
    activeProject,
    activeEpisodeSlug,
    onToggleSidebar: toggleSidebar,
    onExpandSidebar: expandSidebar,
    onToggleStudioTheme: toggleStudioTheme,
    onSelectProject: selectProject,
    onSelectEpisode: selectEpisode,
    onSwitchEpisodeTab: switchEpisodeTab,
    onOpenEpisodeJson: openEpisodeJson,
    onOpenLobby: openLobby,
    onOpenGlobalCharacters: openGlobalCharacters,
    onOpenGlobalMemes: openGlobalMemes,
    onOpenProjectCharacters: openCharacters,
  });

  const outletContext = useMemo<WorkspaceContextValue>(
    () => ({
      projects,
      loading,
      error,
      activeProject,
      studioTheme,
      toggleStudioTheme,
      sidebarCollapsed: compactLayout ? !mobileNavOpen : sidebarCollapsed,
      toggleSidebar,
      refreshProjects,
      confirm,
      selectProject,
      selectEpisode,
      openCreateProject,
      openEditProject,
      openCreateEpisode,
      openRenameEpisode,
      deleteProject: handleDeleteProject,
      deleteEpisode: handleDeleteEpisode,
      renameEpisode: handleRenameEpisode,
      notifications,
    }),
    [
      projects,
      loading,
      error,
      activeProject,
      studioTheme,
      toggleStudioTheme,
      sidebarCollapsed,
      compactLayout,
      mobileNavOpen,
      toggleSidebar,
      refreshProjects,
      confirm,
      selectProject,
      selectEpisode,
      openCreateProject,
      openEditProject,
      openCreateEpisode,
      openRenameEpisode,
      handleDeleteProject,
      handleDeleteEpisode,
      handleRenameEpisode,
      notifications,
    ],
  );

  return (
    <WorkspaceActionsProvider>
      <div className="flex h-dvh w-screen overflow-hidden bg-background text-foreground">
      {compactLayout && mobileNavOpen ? (
        <button
          type="button"
          aria-label="关闭侧边栏"
          className="fixed inset-0 z-40 bg-black/40"
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}
      <div
        aria-hidden={compactLayout ? !mobileNavOpen : sidebarCollapsed}
        className={cn(
          "relative h-full shrink-0 overflow-hidden",
          compactLayout
            ? cn(
                "fixed inset-y-0 left-0 z-50 shadow-xl transition-transform duration-200 ease-out",
                mobileNavOpen ? "translate-x-0" : "pointer-events-none -translate-x-full",
              )
            : cn(
                sidebarCollapseAnimating &&
                  !sidebarResizing &&
                  "transition-[width,opacity] duration-200 ease-out",
                sidebarCollapsed
                  ? "pointer-events-none w-0 opacity-0"
                  : "opacity-100",
              ),
        )}
        style={
          compactLayout
            ? { width: Math.min(sidebarWidth, 320) }
            : sidebarCollapsed
              ? undefined
              : { width: sidebarWidth }
        }
      >
        <div
          className={cn(
            "h-full transition-transform duration-200 ease-out",
            !compactLayout && sidebarCollapsed ? "-translate-x-4" : "translate-x-0",
          )}
          style={{ width: compactLayout ? Math.min(sidebarWidth, 320) : sidebarWidth }}
        >
          <Sidebar
            projects={projects}
            activeProject={activeProject}
            activeEpisodeSlug={params.episodeSlug ?? null}
            isLobbyActive={isLobbyActive}
            isGlobalCharactersActive={isGlobalCharactersActive}
            isGlobalMemesActive={isGlobalMemesActive}
            isCharactersActive={isCharactersActive}
            onSelectProject={selectProject}
            onOpenLobby={openLobby}
            onOpenGlobalCharacters={openGlobalCharacters}
            onOpenGlobalMemes={openGlobalMemes}
            onOpenCharacters={openCharacters}
            onSelectEpisode={selectEpisode}
            onOpenCreateProject={openCreateProject}
            onOpenCreateEpisode={openCreateEpisode}
            onOpenRenameEpisode={openRenameEpisode}
            onDeleteEpisode={handleDeleteEpisode}
            notificationItems={notifications.items}
            notificationUnreadCount={notifications.unreadCount}
            notificationActiveJobCount={notifications.activeJobCount}
            onSelectNotification={handleSelectNotification}
            onMarkAllNotificationsRead={notifications.markAllRead}
            onClearNotifications={notifications.clearNotifications}
          />
        </div>
        {!compactLayout && !sidebarCollapsed ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="调整侧边栏宽度"
            aria-valuemin={SIDEBAR_WIDTH_MIN}
            aria-valuemax={SIDEBAR_WIDTH_MAX}
            aria-valuenow={sidebarWidth}
            title="拖动调整宽度，双击恢复默认"
            onPointerDown={handleSidebarResizePointerDown}
            onPointerMove={handleSidebarResizePointerMove}
            onPointerUp={handleSidebarResizePointerUp}
            onPointerCancel={handleSidebarResizePointerUp}
            onDoubleClick={resetSidebarWidth}
            className={cn(
              "absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize touch-none",
              "bg-transparent transition-colors hover:bg-primary/20",
              sidebarResizing && "bg-primary/30",
            )}
          />
        ) : null}
      </div>

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <Outlet context={outletContext} />
      </main>

      <CreateProjectDialog
        open={projectDialogOpen}
        onOpenChange={setProjectDialogOpen}
        editingProject={editingProject}
        onSubmit={handleProjectDialogSubmit}
      />

      <CreateEpisodeDialog
        open={episodeDialogOpen}
        onOpenChange={setEpisodeDialogOpen}
        targetProject={episodeDialogProject}
        allProjects={projects}
        defaultCloneFrom={episodeDialogCloneFrom}
        onSubmit={handleEpisodeDialogSubmit}
      />

      <Dialog
        open={Boolean(renamingTarget)}
        onOpenChange={(open) => {
          if (!open) setRenamingTarget(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>重命名剧集</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRenameDialogSubmit} className="mt-3 space-y-3">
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
                onClick={() => setRenamingTarget(null)}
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

      {confirmDialog}
      <CommandPalette
        projects={projects}
        activeProject={activeProject}
        activeEpisodeSlug={activeEpisodeSlug}
        studioTheme={studioTheme}
        sidebarCollapsed={compactLayout ? !mobileNavOpen : sidebarCollapsed}
        onToggleStudioTheme={toggleStudioTheme}
        onToggleSidebar={toggleSidebar}
        onSelectProject={selectProject}
        onSelectEpisode={selectEpisode}
        onOpenLobby={openLobby}
        onOpenGlobalCharacters={openGlobalCharacters}
        onOpenGlobalMemes={openGlobalMemes}
        onOpenProjectCharacters={openCharacters}
        onOpenCreateProject={openCreateProject}
        onOpenEditProject={openEditProject}
        onOpenCreateEpisode={openCreateEpisode}
        onOpenRenameEpisode={openRenameEpisode}
      />
      <ShortcutHelpController hasActiveProject={Boolean(activeProject)} />
      <StudioNotificationOverlay
        toasts={notifications.toasts}
        onDismiss={notifications.dismissToast}
        onAction={handleToastAction}
      />
      </div>
    </WorkspaceActionsProvider>
  );
}
