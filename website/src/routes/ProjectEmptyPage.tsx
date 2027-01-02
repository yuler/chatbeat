import { Film, Plus } from "lucide-react";
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router";
import { SidebarToggleButton } from "@/components/SidebarToggleButton";
import { StudioThemeToggle } from "@/components/StudioThemeToggle";
import { Button } from "@/components/ui/button";
import { ShortcutKbd } from "@/components/ui/kbd";
import { useHotkeys } from "@/hooks/useHotkeys";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { withShortcutTitle } from "@/lib/shortcuts";

export function ProjectEmptyPage() {
  const { projectSlug } = useParams<{ projectSlug: string }>();
  const navigate = useNavigate();
  const { projects, loading, openCreateEpisode } = useWorkspaceContext();

  const project = projects.find((p) => p.slug === projectSlug) ?? null;

  useHotkeys(
    [
      {
        key: "n",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        enabled: Boolean(!loading && project),
        handler: () => {
          if (project) openCreateEpisode(project);
        },
      },
    ],
    { scope: "page" },
  );

  useEffect(() => {
    if (loading || !project) return;
    if (project.episodes.length > 0) {
      navigate(`/projects/${project.slug}/episodes/${project.episodes[0].slug}`, {
        replace: true,
      });
    }
  }, [loading, project, navigate]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        正在加载项目...
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <p className="text-sm font-medium text-foreground">
          未找到项目「{projectSlug}」
        </p>
        <Button variant="outline" size="sm" onClick={() => navigate("/projects")}>
          返回项目大厅
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-4">
        <div className="flex min-w-0 items-center gap-2">
          <SidebarToggleButton />
          <div className="h-4 w-px bg-border" />
          <span className="truncate text-sm font-semibold text-foreground">
            {project.name}
          </span>
        </div>
        <StudioThemeToggle />
      </header>
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <div className="flex max-w-sm flex-col items-center rounded-xl border border-dashed border-border bg-card p-8">
          <div className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <Film className="size-5" />
          </div>
          <h2 className="mt-3 text-sm font-semibold text-foreground">
            {project.name}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            该项目还没有剧集。新建第一集即可开始预览与编辑剧本。
          </p>
          <Button
            size="sm"
            className="mt-4"
            title={withShortcutTitle("新建剧集", "N")}
            onClick={() => openCreateEpisode(project)}
          >
            <Plus className="size-3.5" />
            新建剧集
            <ShortcutKbd
              keys="N"
              kbdClassName="border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground"
            />
          </Button>
        </div>
      </div>
    </div>
  );
}
