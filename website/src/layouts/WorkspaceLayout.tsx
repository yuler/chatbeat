import type {
  EpisodeSummary,
  ProjectWithEpisodes,
  ThemeMode,
} from "@chatbeat/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Outlet,
  useMatch,
  useNavigate,
  useOutletContext,
  useParams,
} from "react-router";
import { CreateEpisodeDialog } from "@/components/CreateEpisodeDialog";
import { CreateProjectDialog } from "@/components/CreateProjectDialog";
import { ShortcutHelpController } from "@/components/ShortcutHelpDialog";
import { Sidebar } from "@/components/Sidebar";
import { useConfirm, type ConfirmOptions } from "@/components/ui/confirm-dialog";
import { useGlobalShortcuts } from "@/hooks/useGlobalShortcuts";
import { useStudioTheme, type StudioTheme } from "@/hooks/useStudioTheme";
import { api } from "@/lib/api";
import type { EpisodeTabId } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

export const LAST_PROJECT_KEY = "chatbeat:lastProjectSlug";
export const LAST_EPISODE_KEY = "chatbeat:lastEpisodeSlug";
const SIDEBAR_COLLAPSED_KEY = "chatbeat:sidebarCollapsed";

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
  deleteProject: (project: ProjectWithEpisodes) => Promise<void>;
  deleteEpisode: (projectSlug: string, episode: EpisodeSummary) => Promise<void>;
  renameEpisode: (
    projectSlug: string,
    episodeSlug: string,
    title: string,
  ) => Promise<void>;
}

export function useWorkspaceContext(): WorkspaceContextValue {
  return useOutletContext<WorkspaceContextValue>();
}

export function WorkspaceLayout() {
  const navigate = useNavigate();
  const params = useParams<{ projectSlug?: string; episodeSlug?: string }>();
  const isLobbyActive = Boolean(useMatch("/projects"));
  const isGlobalCharactersActive = Boolean(useMatch("/characters"));
  const isCharactersActive = Boolean(useMatch("/projects/:projectSlug/characters"));

  const { theme: studioTheme, toggleTheme: toggleStudioTheme } = useStudioTheme();
  const { confirm, confirmDialog } = useConfirm();

  const [projects, setProjects] = useState<ProjectWithEpisodes[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
    } catch {
      return false;
    }
  });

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

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const expandSidebar = useCallback(() => {
    setSidebarCollapsed(false);
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "false");
    } catch {
      // ignore
    }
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

  const openLobby = useCallback(() => {
    navigate("/projects");
  }, [navigate]);

  const openGlobalCharacters = useCallback(() => {
    navigate("/characters");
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
    onOpenLobby: openLobby,
    onOpenGlobalCharacters: openGlobalCharacters,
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
      sidebarCollapsed,
      toggleSidebar,
      refreshProjects,
      confirm,
      selectProject,
      selectEpisode,
      openCreateProject,
      openEditProject,
      openCreateEpisode,
      deleteProject: handleDeleteProject,
      deleteEpisode: handleDeleteEpisode,
      renameEpisode: handleRenameEpisode,
    }),
    [
      projects,
      loading,
      error,
      activeProject,
      studioTheme,
      toggleStudioTheme,
      sidebarCollapsed,
      toggleSidebar,
      refreshProjects,
      confirm,
      selectProject,
      selectEpisode,
      openCreateProject,
      openEditProject,
      openCreateEpisode,
      handleDeleteProject,
      handleDeleteEpisode,
      handleRenameEpisode,
    ],
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <div
        aria-hidden={sidebarCollapsed}
        className={cn(
          "h-full shrink-0 overflow-hidden transition-[width,opacity] duration-200 ease-out",
          sidebarCollapsed
            ? "pointer-events-none w-0 opacity-0"
            : "w-56 opacity-100",
        )}
      >
        <div
          className={cn(
            "h-full w-56 transition-transform duration-200 ease-out",
            sidebarCollapsed ? "-translate-x-4" : "translate-x-0",
          )}
        >
          <Sidebar
            projects={projects}
            activeProject={activeProject}
            activeEpisodeSlug={params.episodeSlug ?? null}
            isLobbyActive={isLobbyActive}
            isGlobalCharactersActive={isGlobalCharactersActive}
            isCharactersActive={isCharactersActive}
            onSelectProject={selectProject}
            onOpenLobby={openLobby}
            onOpenGlobalCharacters={openGlobalCharacters}
            onOpenCharacters={openCharacters}
            onSelectEpisode={selectEpisode}
            onOpenCreateProject={openCreateProject}
            onOpenCreateEpisode={openCreateEpisode}
            onRenameEpisode={handleRenameEpisode}
            onDeleteEpisode={handleDeleteEpisode}
          />
        </div>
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

      {confirmDialog}
      <ShortcutHelpController hasActiveProject={Boolean(activeProject)} />
    </div>
  );
}
