import { Film, FolderKanban, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { SidebarToggleButton } from "@/components/SidebarToggleButton";
import { StudioThemeToggle } from "@/components/StudioThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ShortcutKbd } from "@/components/ui/kbd";
import { useHotkeys } from "@/hooks/useHotkeys";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { withShortcutTitle } from "@/lib/shortcuts";

export function ProjectsLobbyPage() {
  const {
    projects,
    loading,
    error,
    selectProject,
    selectEpisode,
    openCreateProject,
    openEditProject,
    openCreateEpisode,
    deleteProject,
  } = useWorkspaceContext();

  useHotkeys(
    [
      {
        key: "n",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => openCreateProject(),
      },
    ],
    { scope: "page" },
  );

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-card px-4">
        <div className="flex items-center gap-2">
          <SidebarToggleButton />
          <div className="h-4 w-px bg-border" />
          <FolderKanban className="size-4 text-muted-foreground" />
          <h1 className="text-sm font-semibold text-foreground">全部项目</h1>
          <Badge variant="muted" className="font-mono-tabular">
            {projects.length}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            onClick={openCreateProject}
            title={withShortcutTitle("新建项目", "N")}
          >
            <Plus className="size-3.5" />
            新建项目
            <ShortcutKbd
              keys="N"
              kbdClassName="border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground"
            />
          </Button>
          <StudioThemeToggle />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-6">
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-40 animate-pulse rounded-xl border border-border bg-muted/60"
              />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-xs text-destructive">
            加载项目列表失败：{error}
          </div>
        ) : projects.length === 0 ? (
          <div className="mx-auto mt-16 flex max-w-sm flex-col items-center rounded-xl border border-dashed border-border bg-card p-8 text-center">
            <FolderKanban className="size-8 text-muted-foreground" />
            <h2 className="mt-3 text-sm font-semibold text-foreground">
              还没有任何项目
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              创建一个项目来管理你的 Chatbeat 微信聊天短视频剧集。
            </p>
            <Button size="sm" className="mt-4" onClick={openCreateProject}>
              <Plus className="size-3.5" />
              新建第一个项目
            </Button>
          </div>
        ) : (
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <div
                key={project.slug}
                className="group flex flex-col justify-between rounded-xl border border-border bg-card p-4 transition-colors hover:border-foreground/30"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => selectProject(project.slug)}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <h2 className="truncate text-sm font-semibold text-foreground group-hover:underline">
                        {project.name}
                      </h2>
                      <p className="mt-0.5 truncate font-mono-tabular text-[11px] text-muted-foreground">
                        {project.slug}
                      </p>
                    </button>

                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label="项目操作"
                        className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                      >
                        <MoreHorizontal className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => openEditProject(project)}>
                          <Pencil />
                          编辑项目
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => openCreateEpisode(project)}>
                          <Plus />
                          新建剧集
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => void deleteProject(project)}
                        >
                          <Trash2 />
                          删除项目
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {project.description && (
                    <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                      {project.description}
                    </p>
                  )}

                  <div className="mt-3 space-y-1">
                    {project.episodes.length === 0 ? (
                      <div className="rounded-md bg-muted/60 px-2.5 py-2 text-[11px] text-muted-foreground">
                        暂无剧集
                      </div>
                    ) : (
                      project.episodes.slice(0, 3).map((ep) => (
                        <button
                          key={ep.slug}
                          type="button"
                          onClick={() => selectEpisode(project.slug, ep.slug)}
                          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md bg-muted/50 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-accent"
                        >
                          <span className="flex min-w-0 items-center gap-1.5 truncate text-foreground">
                            <Film className="size-3 shrink-0 text-muted-foreground" />
                            <span className="truncate">{ep.title}</span>
                          </span>
                          <span className="shrink-0 font-mono-tabular text-[10px] text-muted-foreground">
                            {ep.durationSec}s
                          </span>
                        </button>
                      ))
                    )}
                    {project.episodes.length > 3 && (
                      <div className="px-1 text-[11px] text-muted-foreground">
                        还有 {project.episodes.length - 3} 集...
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                  <span className="font-mono-tabular text-[11px] text-muted-foreground">
                    {project.episodes.length} 集
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => openCreateEpisode(project)}
                    >
                      <Plus className="size-3" />
                      新建剧集
                    </Button>
                    <Button
                      size="xs"
                      onClick={() => selectProject(project.slug)}
                    >
                      打开
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
