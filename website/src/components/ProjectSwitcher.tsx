import type { ProjectWithEpisodes } from "@chatbeat/shared";
import { Check, ChevronsUpDown, FolderKanban, MessageSquare, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ShortcutKbd } from "@/components/ui/kbd";
import { useHotkeys } from "@/hooks/useHotkeys";
import { subscribeProjectSwitcherOpen } from "@/hooks/useShortcutStore";
import { cn } from "@/lib/utils";

interface ProjectSwitcherProps {
  projects: ProjectWithEpisodes[];
  activeProject: ProjectWithEpisodes | null;
  isLobbyActive: boolean;
  onSelectProject: (projectSlug: string) => void;
  onOpenLobby: () => void;
  onOpenCreateProject: () => void;
}

export function ProjectSwitcher({
  projects,
  activeProject,
  isLobbyActive,
  onSelectProject,
  onOpenLobby,
  onOpenCreateProject,
}: ProjectSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return subscribeProjectSwitcherOpen(() => {
      setOpen(true);
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const activeIdx = activeProject
      ? projects.findIndex((p) => p.slug === activeProject.slug)
      : -1;
    setHighlightedIndex(activeIdx >= 0 ? activeIdx : 0);
  }, [open, activeProject, projects]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [open]);

  useHotkeys(
    [
      {
        key: "Escape",
        allowInInput: true,
        preventDefault: true,
        handler: () => setOpen(false),
      },
      {
        key: "ArrowDown",
        preventDefault: true,
        handler: () => {
          if (projects.length === 0) return;
          setHighlightedIndex((prev) => (prev + 1) % projects.length);
        },
      },
      {
        key: "ArrowUp",
        preventDefault: true,
        handler: () => {
          if (projects.length === 0) return;
          setHighlightedIndex(
            (prev) => (prev - 1 + projects.length) % projects.length,
          );
        },
      },
      {
        key: "Enter",
        preventDefault: true,
        handler: () => {
          const target = projects[highlightedIndex];
          if (!target) return;
          setOpen(false);
          onSelectProject(target.slug);
        },
      },
    ],
    { scope: "dialog", enabled: open },
  );

  return (
    <div ref={containerRef} className="relative shrink-0 border-b border-sidebar-border px-2.5 py-2.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        title={
          activeProject
            ? `切换项目（当前：${activeProject.name}） (G → P)`
            : "选择项目 (G → P)"
        }
        className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-sidebar-accent"
      >
        <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <MessageSquare className="size-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold leading-tight text-sidebar-foreground">
            {activeProject ? activeProject.name : "Chatbeat"}
          </div>
          <div className="truncate text-[10px] text-muted-foreground">
            {activeProject
              ? `${activeProject.episodes.length} 集 · ${activeProject.slug}`
              : "选择或新建项目"}
          </div>
        </div>
        <ShortcutKbd keys={["G", "P"]} />
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </button>

      {open && (
        <div
          data-slot="project-switcher-popover"
          className="absolute left-2 right-2 top-full z-50 mt-1 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg"
        >
          <div className="flex items-center justify-between px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            <span>切换项目 · {projects.length}</span>
            {projects.length > 0 && (
              <span className="font-normal normal-case text-muted-foreground/70">
                ↑↓ 选择 · ⏎ 确认
              </span>
            )}
          </div>
          <div className="max-h-60 overflow-y-auto px-1.5 pb-1.5">
            {projects.length === 0 ? (
              <div className="px-2 py-4 text-center text-xs text-muted-foreground">
                暂无项目
              </div>
            ) : (
              projects.map((project, index) => {
                const isCurrent =
                  !isLobbyActive && activeProject?.slug === project.slug;
                const isHighlighted = index === highlightedIndex;
                return (
                  <button
                    key={project.slug}
                    type="button"
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => {
                      setOpen(false);
                      onSelectProject(project.slug);
                    }}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                      isHighlighted
                        ? "bg-accent text-foreground"
                        : isCurrent
                          ? "bg-accent/60 font-medium text-foreground"
                          : "text-foreground/85 hover:bg-muted",
                      isCurrent && "font-medium",
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{project.name}</span>
                    <span className="shrink-0 font-mono-tabular text-[10px] text-muted-foreground">
                      {project.episodes.length} 集
                    </span>
                    {isCurrent && <Check className="size-3.5 shrink-0 text-foreground" />}
                  </button>
                );
              })
            )}
          </div>

          <div className="space-y-0.5 border-t border-border bg-muted/40 p-1.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenCreateProject();
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
            >
              <Plus className="size-3.5" />
              新建项目
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenLobby();
              }}
              className={cn(
                "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors",
                isLobbyActive
                  ? "bg-accent font-medium text-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <FolderKanban className="size-3.5" />
              <span className="flex-1 text-left">全部项目</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
