import type {
  EpisodeSummary,
  ProjectWithEpisodes,
  StageMode,
} from "@chatbeat/shared";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Film,
  FolderKanban,
  FolderOpen,
  Gauge,
  ImagePlus,
  Keyboard,
  Layers,
  ListVideo,
  Moon,
  Music,
  PanelLeft,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { IPHONE_FRAME_OPTIONS } from "@/components/IPhoneProFrame";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { ShortcutToken } from "@/components/ui/kbd";
import { hasOpenBusinessModalDialog } from "@/hooks/useHotkeys";
import {
  clearPendingChord,
  getCommandPaletteOpen,
  setCommandPaletteOpen,
  setShortcutHelpOpen,
  useCommandPaletteOpen,
  useShowKbdHints,
} from "@/hooks/useShortcutStore";
import type { StudioTheme } from "@/hooks/useStudioTheme";
import { cn } from "@/lib/utils";
import {
  PLAYBACK_RATE_OPTIONS,
  STRIP_WALLPAPER_OPTIONS,
  useWorkspaceActions,
} from "@/lib/workspaceActions";

type PalettePage =
  | { kind: "browse-projects" }
  | { kind: "project-episodes"; projectSlug: string }
  | { kind: "audio-versions" }
  | { kind: "phone-frame" }
  | { kind: "playback-rate" }
  | { kind: "stage-mode" };

export interface CommandPaletteProps {
  projects: ProjectWithEpisodes[];
  activeProject: ProjectWithEpisodes | null;
  activeEpisodeSlug: string | null;
  studioTheme: StudioTheme;
  sidebarCollapsed: boolean;
  onToggleStudioTheme: () => void;
  onToggleSidebar: () => void;
  onSelectProject: (projectSlug: string) => void;
  onSelectEpisode: (projectSlug: string, episodeSlug: string) => void;
  onOpenLobby: () => void;
  onOpenGlobalCharacters: () => void;
  onOpenGlobalMemes: () => void;
  onOpenProjectCharacters: (projectSlug: string) => void;
  onOpenCreateProject: () => void;
  onOpenEditProject: (project: ProjectWithEpisodes) => void;
  onOpenCreateEpisode: (
    project: ProjectWithEpisodes,
    cloneFrom?: { projectSlug: string; episodeSlug: string },
  ) => void;
  onOpenRenameEpisode: (projectSlug: string, episode: EpisodeSummary) => void;
}

function ShortcutTokens({ keys }: { keys: string | readonly string[] }) {
  const list = typeof keys === "string" ? [keys] : keys;
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      {list.map((token, idx) => (
        <ShortcutToken key={`${token}-${idx}`} token={token} />
      ))}
    </span>
  );
}

export function CommandPalette({
  projects,
  activeProject,
  activeEpisodeSlug,
  studioTheme,
  sidebarCollapsed,
  onToggleStudioTheme,
  onToggleSidebar,
  onSelectProject,
  onSelectEpisode,
  onOpenLobby,
  onOpenGlobalCharacters,
  onOpenGlobalMemes,
  onOpenProjectCharacters,
  onOpenCreateProject,
  onOpenEditProject,
  onOpenCreateEpisode,
  onOpenRenameEpisode,
}: CommandPaletteProps) {
  const [open, setOpen] = useCommandPaletteOpen();
  const [showKbd, setShowKbd] = useShowKbdHints();
  const { get: getEpisodeActions } = useWorkspaceActions();

  const [search, setSearch] = useState("");
  const [pages, setPages] = useState<PalettePage[]>([]);

  const currentPage = pages[pages.length - 1] ?? null;
  const hasQuery = search.trim().length > 0;

  // Global capture listener for Cmd+K / Ctrl+K (works in inputs & over help dialog,
  // but blocked when a business modal dialog is open to prevent stacked dialogs).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== "k"
      ) {
        return;
      }

      const isOpen = getCommandPaletteOpen();
      if (!isOpen && hasOpenBusinessModalDialog()) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      clearPendingChord();
      if (!isOpen) {
        setShortcutHelpOpen(false);
      }
      setCommandPaletteOpen(!isOpen);
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // Reset search and drill-down stack when closing.
  useEffect(() => {
    if (!open) {
      setSearch("");
      setPages([]);
    }
  }, [open]);

  const episodeActions = open ? getEpisodeActions() : null;
  const episodeCtx = open ? (episodeActions?.getContext?.() ?? null) : null;

  const currentEpisodeSummary = useMemo<EpisodeSummary | null>(() => {
    if (!episodeCtx) return null;
    const proj = projects.find((p) => p.slug === episodeCtx.projectSlug);
    return (
      proj?.episodes.find((ep) => ep.slug === episodeCtx.episodeSlug) ?? null
    );
  }, [episodeCtx, projects]);

  const otherProjectEpisodes = useMemo(() => {
    const items: Array<{ project: ProjectWithEpisodes; episode: EpisodeSummary }> =
      [];
    for (const proj of projects) {
      if (activeProject && proj.slug === activeProject.slug) continue;
      for (const ep of proj.episodes) {
        items.push({ project: proj, episode: ep });
      }
    }
    return items;
  }, [projects, activeProject]);

  const activeAudioLabel = useMemo(() => {
    if (!episodeCtx) return "";
    if (episodeCtx.activeAudioVersionId) {
      const found = episodeCtx.audioVersions.find(
        (v) => v.id === episodeCtx.activeAudioVersionId,
      );
      if (found) return found.label;
    }
    if (episodeCtx.hasExternalAudio) return "外部音频";
    return "无配乐";
  }, [episodeCtx]);

  const browseProject = useMemo(() => {
    if (currentPage?.kind !== "project-episodes") return null;
    return projects.find((p) => p.slug === currentPage.projectSlug) ?? null;
  }, [currentPage, projects]);

  const pageLabel = (page: PalettePage): string => {
    switch (page.kind) {
      case "browse-projects":
        return "按项目浏览剧集";
      case "project-episodes": {
        const proj = projects.find((p) => p.slug === page.projectSlug);
        return proj ? proj.name : page.projectSlug;
      }
      case "audio-versions":
        return "切换配乐版本";
      case "phone-frame":
        return "切换手机边框";
      case "playback-rate":
        return "切换播放倍速";
      case "stage-mode":
        return "切换舞台模式与壁纸";
    }
  };

  const pushPage = (page: PalettePage) => {
    setPages((prev) => [...prev, page]);
    setSearch("");
  };

  const popPage = () => {
    setPages((prev) => prev.slice(0, -1));
    setSearch("");
  };

  const popToIndex = (index: number) => {
    setPages((prev) => prev.slice(0, index + 1));
    setSearch("");
  };

  const runAndClose = (action: () => void) => {
    setOpen(false);
    action();
  };

  const openCurrentOrFirstEpisode = () => {
    if (!activeProject) return;
    const targetEpSlug =
      (activeEpisodeSlug &&
      activeProject.episodes.some((ep) => ep.slug === activeEpisodeSlug)
        ? activeEpisodeSlug
        : activeProject.episodes[0]?.slug) ?? null;
    if (targetEpSlug) {
      onSelectEpisode(activeProject.slug, targetEpSlug);
    } else {
      onSelectProject(activeProject.slug);
    }
  };

  const placeholder = (() => {
    if (!currentPage) {
      return episodeCtx
        ? "搜索项目、剧集、当前剧集操作或输入命令..."
        : "搜索项目、剧集或输入命令...";
    }
    switch (currentPage.kind) {
      case "browse-projects":
        return "选择项目以浏览其剧集...";
      case "project-episodes":
        return `在「${browseProject?.name ?? currentPage.projectSlug}」中搜索剧集或操作...`;
      case "audio-versions":
        return "选择要应用的配乐版本...";
      case "phone-frame":
        return "选择手机边框外观...";
      case "playback-rate":
        return "选择预览播放倍速...";
      case "stage-mode":
        return "选择舞台模式或切片壁纸...";
    }
  })();

  const renderCurrentProjectEpisodesGroup = () => {
    if (!activeProject || activeProject.episodes.length === 0) return null;
    return (
      <CommandGroup
        heading={`当前项目剧集 · ${activeProject.name} (${activeProject.episodes.length})`}
      >
        {activeProject.episodes.map((ep) => {
          const isCurrent =
            episodeCtx?.projectSlug === activeProject.slug &&
            episodeCtx?.episodeSlug === ep.slug;
          return (
            <CommandItem
              key={`cur-ep-${activeProject.slug}-${ep.slug}`}
              value={`episode-current-${activeProject.slug}-${ep.slug}-${ep.title}`}
              keywords={[
                ep.title,
                ep.slug,
                activeProject.name,
                activeProject.slug,
                "剧集",
                "episode",
              ]}
              onSelect={() =>
                runAndClose(() => onSelectEpisode(activeProject.slug, ep.slug))
              }
            >
              <Film className="size-4 shrink-0 text-muted-foreground" />
              <div className="flex min-w-0 flex-1 items-baseline gap-2">
                <span className="truncate font-medium">{ep.title}</span>
                <span className="shrink-0 font-mono-tabular text-[11px] text-muted-foreground">
                  {ep.slug} · {ep.durationSec}s
                </span>
              </div>
              {isCurrent ? (
                <Check className="size-3.5 shrink-0 text-foreground" />
              ) : null}
            </CommandItem>
          );
        })}
      </CommandGroup>
    );
  };

  const renderOtherProjectEpisodesGroup = () => {
    if (!hasQuery || otherProjectEpisodes.length === 0) return null;
    return (
      <CommandGroup heading={`其他项目剧集 (${otherProjectEpisodes.length})`}>
        {otherProjectEpisodes.map(({ project, episode }) => (
          <CommandItem
            key={`other-ep-${project.slug}-${episode.slug}`}
            value={`episode-other-${project.slug}-${episode.slug}-${episode.title}-${project.name}`}
            keywords={[
              episode.title,
              episode.slug,
              project.name,
              project.slug,
              "剧集",
              "episode",
            ]}
            onSelect={() =>
              runAndClose(() => onSelectEpisode(project.slug, episode.slug))
            }
          >
            <Film className="size-4 shrink-0 text-muted-foreground" />
            <div className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className="truncate font-medium">{episode.title}</span>
              <span className="shrink-0 font-mono-tabular text-[11px] text-muted-foreground">
                {episode.slug} · {episode.durationSec}s
              </span>
            </div>
            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {project.name}
            </span>
          </CommandItem>
        ))}
      </CommandGroup>
    );
  };

  const renderSwitchProjectsGroup = () => {
    if (projects.length === 0) return null;
    return (
      <CommandGroup heading={`切换项目 (${projects.length})`}>
        {projects.map((proj) => {
          const isCurrent = activeProject?.slug === proj.slug;
          return (
            <CommandItem
              key={`proj-${proj.slug}`}
              value={`project-${proj.slug}-${proj.name}`}
              keywords={[
                proj.name,
                proj.slug,
                proj.description ?? "",
                "项目",
                "project",
                "切换项目",
              ]}
              onSelect={() => runAndClose(() => onSelectProject(proj.slug))}
            >
              <FolderKanban className="size-4 shrink-0 text-muted-foreground" />
              <div className="flex min-w-0 flex-1 items-baseline gap-2">
                <span className="truncate font-medium">{proj.name}</span>
                <span className="shrink-0 font-mono-tabular text-[11px] text-muted-foreground">
                  {proj.slug}
                </span>
              </div>
              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono-tabular text-[10px] text-muted-foreground">
                {proj.episodes.length} 集
              </span>
              {isCurrent ? (
                <Check className="size-3.5 shrink-0 text-foreground" />
              ) : null}
            </CommandItem>
          );
        })}
      </CommandGroup>
    );
  };

  const renderGlobalNavAndCreateGroup = (includeReturnToEpisode: boolean) => (
    <CommandGroup heading="全局导航与创建">
      {includeReturnToEpisode && activeProject ? (
        <CommandItem
          value="nav-current-episode"
          keywords={[
            "episode",
            "workspace",
            "当前剧集",
            "工作台",
            "返回剧集",
            "首集",
          ]}
          onSelect={() => runAndClose(openCurrentOrFirstEpisode)}
        >
          <Film className="size-4 text-muted-foreground" />
          <span>回到当前 / 首集工作台</span>
          <CommandShortcut>
            <ShortcutTokens keys={["G", "E"]} />
          </CommandShortcut>
        </CommandItem>
      ) : null}

      {projects.length > 0 ? (
        <CommandItem
          value="nav-browse-projects"
          keywords={[
            "browse",
            "projects",
            "episodes",
            "按项目浏览剧集",
            "浏览项目",
            "筛选剧集",
          ]}
          onSelect={() => pushPage({ kind: "browse-projects" })}
        >
          <FolderOpen className="size-4 text-muted-foreground" />
          <span>按项目浏览剧集...</span>
          <CommandShortcut>
            <ChevronRight className="size-3.5 opacity-60" />
          </CommandShortcut>
        </CommandItem>
      ) : null}

      <CommandItem
        value="nav-lobby"
        keywords={["lobby", "projects", "home", "全部项目", "项目大厅", "首页"]}
        onSelect={() => runAndClose(onOpenLobby)}
      >
        <FolderKanban className="size-4 text-muted-foreground" />
        <span>全部项目大厅</span>
        <CommandShortcut>
          <ShortcutTokens keys={["G", "H"]} />
        </CommandShortcut>
      </CommandItem>

      <CommandItem
        value="nav-global-characters"
        keywords={["characters", "roles", "actors", "全局角色库", "角色"]}
        onSelect={() => runAndClose(onOpenGlobalCharacters)}
      >
        <Users className="size-4 text-muted-foreground" />
        <span>全局角色库</span>
        <CommandShortcut>
          <ShortcutTokens keys={["G", "C"]} />
        </CommandShortcut>
      </CommandItem>

      <CommandItem
        value="nav-global-memes"
        keywords={["memes", "stickers", "emojis", "全局梗图库", "梗图", "表情包"]}
        onSelect={() => runAndClose(onOpenGlobalMemes)}
      >
        <ImagePlus className="size-4 text-muted-foreground" />
        <span>全局梗图库</span>
        <CommandShortcut>
          <ShortcutTokens keys={["G", "M"]} />
        </CommandShortcut>
      </CommandItem>

      {activeProject ? (
        <CommandItem
          value="nav-project-characters"
          keywords={[
            "project characters",
            "项目角色",
            "本项角色",
            activeProject.name,
          ]}
          onSelect={() =>
            runAndClose(() => onOpenProjectCharacters(activeProject.slug))
          }
        >
          <Users className="size-4 text-muted-foreground" />
          <span>当前项目角色</span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {activeProject.name}
          </span>
          <CommandShortcut>
            <ShortcutTokens keys={["G", "R"]} />
          </CommandShortcut>
        </CommandItem>
      ) : null}

      <CommandItem
        value="action-create-project"
        keywords={["new project", "create project", "新建项目", "创建项目"]}
        onSelect={() => runAndClose(onOpenCreateProject)}
      >
        <Plus className="size-4 text-muted-foreground" />
        <span>新建项目</span>
      </CommandItem>

      {activeProject ? (
        <CommandItem
          value="action-create-episode"
          keywords={[
            "new episode",
            "create episode",
            "新建剧集",
            "创建剧集",
            activeProject.name,
          ]}
          onSelect={() =>
            runAndClose(() => onOpenCreateEpisode(activeProject))
          }
        >
          <Plus className="size-4 text-muted-foreground" />
          <span>当前项目新建剧集</span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {activeProject.name}
          </span>
          <CommandShortcut>
            <ShortcutTokens keys="shift+N" />
          </CommandShortcut>
        </CommandItem>
      ) : null}

      {activeProject ? (
        <CommandItem
          value="action-edit-project"
          keywords={[
            "edit project",
            "rename project",
            "编辑当前项目",
            "修改项目",
            activeProject.name,
          ]}
          onSelect={() => runAndClose(() => onOpenEditProject(activeProject))}
        >
          <Settings2 className="size-4 text-muted-foreground" />
          <span>编辑当前项目</span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {activeProject.name}
          </span>
        </CommandItem>
      ) : null}
    </CommandGroup>
  );

  const renderSettingsGroup = () => (
    <CommandGroup heading="工作台设置">
      <CommandItem
        value="settings-studio-theme"
        keywords={[
          "theme",
          "dark",
          "light",
          "studio",
          "主题",
          "浅色",
          "深色",
          "暗黑",
        ]}
        onSelect={() => runAndClose(onToggleStudioTheme)}
      >
        {studioTheme === "dark" ? (
          <Sun className="size-4 text-muted-foreground" />
        ) : (
          <Moon className="size-4 text-muted-foreground" />
        )}
        <span>切换为{studioTheme === "dark" ? "浅色" : "深色"}工作台</span>
        <CommandShortcut>
          <ShortcutTokens keys="alt+shift+T" />
        </CommandShortcut>
      </CommandItem>

      <CommandItem
        value="settings-toggle-sidebar"
        keywords={["sidebar", "panel", "侧边栏", "折叠", "展开"]}
        onSelect={() => runAndClose(onToggleSidebar)}
      >
        <PanelLeft className="size-4 text-muted-foreground" />
        <span>{sidebarCollapsed ? "展开左侧边栏" : "折叠左侧边栏"}</span>
        <CommandShortcut>
          <ShortcutTokens keys="mod+B" />
        </CommandShortcut>
      </CommandItem>

      <CommandItem
        value="settings-toggle-kbd"
        keywords={[
          "kbd",
          "hints",
          "shortcuts",
          "快捷键提示",
          "键帽",
          "隐藏",
          "开启",
        ]}
        onSelect={() => runAndClose(() => setShowKbd(!showKbd))}
      >
        <Keyboard className="size-4 text-muted-foreground" />
        <span>{showKbd ? "隐藏按钮 KBD 提示" : "开启按钮 KBD 提示"}</span>
      </CommandItem>

      <CommandItem
        value="settings-shortcut-help"
        keywords={["shortcuts", "help", "hotkeys", "快捷键指南", "帮助"]}
        onSelect={() => runAndClose(() => setShortcutHelpOpen(true))}
      >
        <Keyboard className="size-4 text-muted-foreground" />
        <span>查看键盘快捷键指南</span>
        <CommandShortcut>
          <ShortcutTokens keys="?" />
        </CommandShortcut>
      </CommandItem>
    </CommandGroup>
  );

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="快速操作与搜索"
      description="搜索项目、剧集、当前剧集操作或工作台命令"
    >
      <Command
        loop
        onKeyDown={(e) => {
          if (e.key === "Backspace" && !search && pages.length > 0) {
            e.preventDefault();
            popPage();
          } else if (e.key === "Escape" && pages.length > 0) {
            e.preventDefault();
            e.stopPropagation();
            popPage();
          }
        }}
      >
        {pages.length > 0 ? (
          <div className="flex items-center gap-1.5 border-b border-border/70 px-2.5 py-1.5 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={popPage}
              className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-foreground transition-colors hover:bg-muted"
            >
              <ArrowLeft className="size-3" />
              <span>返回</span>
            </button>
            {pages.map((page, index) => {
              const isLast = index === pages.length - 1;
              return (
                <span
                  key={`${page.kind}-${index}`}
                  className="inline-flex items-center gap-1"
                >
                  <ChevronRight className="size-3 opacity-50" />
                  {isLast ? (
                    <span className="font-medium text-foreground">
                      {pageLabel(page)}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => popToIndex(index)}
                      className="cursor-pointer rounded px-1 py-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      {pageLabel(page)}
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        ) : null}

        <CommandInput
          value={search}
          onValueChange={setSearch}
          placeholder={placeholder}
          autoFocus
        />

        <CommandList className="min-h-72 py-1">
          <CommandEmpty>没有匹配的项目、剧集或命令</CommandEmpty>

          {currentPage === null ? (
            episodeCtx ? (
              <>
                <CommandGroup heading={`当前剧集 Tab · ${episodeCtx.episodeTitle}`}>
                  <CommandItem
                    value="ep-tab-timeline"
                    keywords={["timeline", "cues", "script", "剧本", "时间轴", "分镜", "事件"]}
                    onSelect={() =>
                      runAndClose(() => episodeActions?.selectTab?.("timeline"))
                    }
                  >
                    <ListVideo className="size-4 text-muted-foreground" />
                    <span>剧本与时间轴</span>
                    {episodeCtx.activeTab === "timeline" ? (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        当前
                      </span>
                    ) : null}
                    <CommandShortcut>
                      <ShortcutTokens keys="alt+1" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-tab-music"
                    keywords={[
                      "music",
                      "prompt",
                      "audio",
                      "flow",
                      "音乐",
                      "配乐",
                      "提示词",
                    ]}
                    onSelect={() =>
                      runAndClose(() =>
                        episodeActions?.selectTab?.("music-prompt"),
                      )
                    }
                  >
                    <Music className="size-4 text-muted-foreground" />
                    <span>音乐与提示词</span>
                    {episodeCtx.activeTab === "music-prompt" ? (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        当前
                      </span>
                    ) : null}
                    <CommandShortcut>
                      <ShortcutTokens keys="alt+2" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-tab-characters"
                    keywords={["characters", "cast", "本集角色", "角色"]}
                    onSelect={() =>
                      runAndClose(() =>
                        episodeActions?.selectTab?.("characters"),
                      )
                    }
                  >
                    <Users className="size-4 text-muted-foreground" />
                    <span>本集角色</span>
                    {episodeCtx.activeTab === "characters" ? (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        当前
                      </span>
                    ) : null}
                    <CommandShortcut>
                      <ShortcutTokens keys="alt+3" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-toggle-json-pane"
                    keywords={["json", "script", "code", "剧本", "源码", "折叠", "展开"]}
                    onSelect={() =>
                      runAndClose(() => {
                        episodeActions?.toggleJsonPane?.();
                      })
                    }
                  >
                    <Code2 className="size-4 text-muted-foreground" />
                    <span>
                      {episodeCtx.jsonPaneOpen
                        ? "折叠剧本 JSON 面板"
                        : "展开剧本 JSON 面板"}
                    </span>
                    {episodeCtx.jsonPaneOpen ? (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        已展开
                      </span>
                    ) : null}
                    <CommandShortcut>
                      <ShortcutTokens keys="alt+4" />
                    </CommandShortcut>
                  </CommandItem>
                </CommandGroup>

                <CommandSeparator />

                <CommandGroup heading="当前剧集操作">
                  <CommandItem
                    value="ep-export-video"
                    keywords={[
                      "export",
                      "render",
                      "mp4",
                      "video",
                      "导出视频",
                      "渲染",
                    ]}
                    onSelect={() =>
                      runAndClose(() => episodeActions?.openExport?.())
                    }
                  >
                    <Download className="size-4 text-muted-foreground" />
                    <span>导出视频</span>
                    <CommandShortcut>
                      <ShortcutTokens keys="E" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-switch-audio-version"
                    keywords={[
                      "audio",
                      "music",
                      "version",
                      "bgm",
                      "配乐",
                      "切换配乐版本",
                      "音频",
                      "无配乐",
                    ]}
                    onSelect={() => pushPage({ kind: "audio-versions" })}
                  >
                    <Music className="size-4 text-muted-foreground" />
                    <span>切换配乐版本...</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {activeAudioLabel}
                    </span>
                    <CommandShortcut>
                      <ChevronRight className="size-3.5 opacity-60" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-copy-music-prompt"
                    keywords={[
                      "copy",
                      "prompt",
                      "music",
                      "复制完整音乐提示词",
                      "提示词",
                    ]}
                    onSelect={() =>
                      runAndClose(() => episodeActions?.copyFullMusicPrompt?.())
                    }
                  >
                    <Copy className="size-4 text-muted-foreground" />
                    <span>复制完整音乐提示词</span>
                    <CommandShortcut>
                      <ShortcutTokens keys="C" />
                    </CommandShortcut>
                  </CommandItem>

                  {episodeCtx.hasLyrics ? (
                    <CommandItem
                      value="ep-copy-lyrics"
                      keywords={["copy", "lyrics", "复制歌词", "歌词"]}
                      onSelect={() =>
                        runAndClose(() => episodeActions?.copyMusicLyrics?.())
                      }
                    >
                      <Copy className="size-4 text-muted-foreground" />
                      <span>仅复制歌词</span>
                      <CommandShortcut>
                        <ShortcutTokens keys="shift+C" />
                      </CommandShortcut>
                    </CommandItem>
                  ) : null}

                  <CommandItem
                    value="ep-open-flow-music"
                    keywords={[
                      "flow",
                      "music",
                      "generate",
                      "google",
                      "跳转",
                      "生成配乐",
                    ]}
                    onSelect={() =>
                      runAndClose(() => episodeActions?.openFlowMusic?.())
                    }
                  >
                    <ExternalLink className="size-4 text-muted-foreground" />
                    <span>复制并跳转 Flow Music</span>
                    <CommandShortcut>
                      <ShortcutTokens keys="O" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-upload-audio"
                    keywords={["upload", "audio", "mp3", "上传音频", "导入配乐"]}
                    onSelect={() =>
                      runAndClose(() => episodeActions?.uploadAudio?.())
                    }
                  >
                    <Upload className="size-4 text-muted-foreground" />
                    <span>上传音频</span>
                    <CommandShortcut>
                      <ShortcutTokens keys="U" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-refresh-audio"
                    keywords={["refresh", "audio", "sync", "刷新配乐版本", "同步"]}
                    onSelect={() =>
                      runAndClose(() =>
                        episodeActions?.refreshAudioVersions?.(),
                      )
                    }
                  >
                    <RefreshCw className="size-4 text-muted-foreground" />
                    <span>刷新配乐版本</span>
                    <CommandShortcut>
                      <ShortcutTokens keys="R" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-wechat-theme"
                    keywords={[
                      "wechat",
                      "theme",
                      "dark",
                      "light",
                      "微信主题",
                      "明暗",
                      "深色",
                      "浅色",
                    ]}
                    onSelect={() =>
                      runAndClose(() => episodeActions?.toggleWechatTheme?.())
                    }
                  >
                    {episodeCtx.wechatTheme === "dark" ? (
                      <Sun className="size-4 text-muted-foreground" />
                    ) : (
                      <Moon className="size-4 text-muted-foreground" />
                    )}
                    <span>
                      切换微信为
                      {episodeCtx.wechatTheme === "dark" ? "浅色" : "深色"}主题
                    </span>
                    <CommandShortcut>
                      <ShortcutTokens keys="T" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-toggle-sfx"
                    keywords={[
                      "sfx",
                      "sound",
                      "audio",
                      "提示音",
                      "音效",
                      "微信声音",
                    ]}
                    onSelect={() =>
                      runAndClose(() => episodeActions?.toggleSfx?.())
                    }
                  >
                    {episodeCtx.soundEffects ? (
                      <Volume2 className="size-4 text-muted-foreground" />
                    ) : (
                      <VolumeX className="size-4 text-muted-foreground" />
                    )}
                    <span>
                      {episodeCtx.soundEffects
                        ? "关闭微信收发提示音"
                        : "开启微信收发提示音"}
                    </span>
                    <CommandShortcut>
                      <ShortcutTokens keys="S" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-phone-frame"
                    keywords={[
                      "phone",
                      "frame",
                      "iphone",
                      "bezel",
                      "手机边框",
                      "外观",
                      "无边框",
                    ]}
                    onSelect={() => pushPage({ kind: "phone-frame" })}
                  >
                    <Smartphone className="size-4 text-muted-foreground" />
                    <span>切换手机边框...</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {episodeCtx.activeFrameLabel}
                    </span>
                    <CommandShortcut>
                      <ShortcutTokens keys="V" />
                      <ChevronRight className="size-3.5 opacity-60" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-playback-rate"
                    keywords={[
                      "speed",
                      "rate",
                      "playback",
                      "倍速",
                      "播放速度",
                    ]}
                    onSelect={() => pushPage({ kind: "playback-rate" })}
                  >
                    <Gauge className="size-4 text-muted-foreground" />
                    <span>切换播放倍速...</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium text-muted-foreground">
                      {episodeCtx.playbackRate}x
                    </span>
                    <CommandShortcut>
                      <ChevronRight className="size-3.5 opacity-60" />
                    </CommandShortcut>
                  </CommandItem>

                  <CommandItem
                    value="ep-stage-mode"
                    keywords={[
                      "stage",
                      "strip",
                      "wallpaper",
                      "舞台模式",
                      "切片",
                      "壁纸",
                      "背景",
                    ]}
                    onSelect={() => pushPage({ kind: "stage-mode" })}
                  >
                    <Layers className="size-4 text-muted-foreground" />
                    <span>切换舞台模式与壁纸...</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {episodeCtx.stageMode === "strip"
                        ? `切片 · ${episodeCtx.stripWallpaperLabel}`
                        : "原生微信"}
                    </span>
                    <CommandShortcut>
                      <ChevronRight className="size-3.5 opacity-60" />
                    </CommandShortcut>
                  </CommandItem>

                  {episodeCtx.isCustomLyricPosition ? (
                    <CommandItem
                      value="ep-reset-lyric-position"
                      keywords={["lyric", "reset", "position", "复位字幕位置"]}
                      onSelect={() =>
                        runAndClose(() =>
                          episodeActions?.resetLyricPosition?.(),
                        )
                      }
                    >
                      <RotateCcw className="size-4 text-muted-foreground" />
                      <span>复位字幕位置到默认</span>
                      <CommandShortcut>
                        <ShortcutTokens keys="shift+R" />
                      </CommandShortcut>
                    </CommandItem>
                  ) : null}

                  {activeProject ? (
                    <CommandItem
                      value="ep-clone-current"
                      keywords={["clone", "duplicate", "copy", "复制当前剧集"]}
                      onSelect={() =>
                        runAndClose(() =>
                          onOpenCreateEpisode(activeProject, {
                            projectSlug: episodeCtx.projectSlug,
                            episodeSlug: episodeCtx.episodeSlug,
                          }),
                        )
                      }
                    >
                      <Copy className="size-4 text-muted-foreground" />
                      <span>复制当前剧集</span>
                    </CommandItem>
                  ) : null}

                  {currentEpisodeSummary ? (
                    <CommandItem
                      value="ep-rename-current"
                      keywords={["rename", "title", "重命名当前剧集", "改名"]}
                      onSelect={() =>
                        runAndClose(() =>
                          onOpenRenameEpisode(
                            episodeCtx.projectSlug,
                            currentEpisodeSummary,
                          ),
                        )
                      }
                    >
                      <Pencil className="size-4 text-muted-foreground" />
                      <span>重命名当前剧集</span>
                    </CommandItem>
                  ) : null}
                </CommandGroup>

                {activeProject && activeProject.episodes.length > 0 ? (
                  <>
                    <CommandSeparator />
                    {renderCurrentProjectEpisodesGroup()}
                  </>
                ) : null}

                {hasQuery && otherProjectEpisodes.length > 0 ? (
                  <>
                    <CommandSeparator />
                    {renderOtherProjectEpisodesGroup()}
                  </>
                ) : null}

                {projects.length > 0 ? (
                  <>
                    <CommandSeparator />
                    {renderSwitchProjectsGroup()}
                  </>
                ) : null}

                <CommandSeparator />
                {renderGlobalNavAndCreateGroup(false)}
                <CommandSeparator />
                {renderSettingsGroup()}
              </>
            ) : (
              <>
                {activeProject && activeProject.episodes.length > 0 ? (
                  <>
                    {renderCurrentProjectEpisodesGroup()}
                    <CommandSeparator />
                  </>
                ) : null}

                {hasQuery && otherProjectEpisodes.length > 0 ? (
                  <>
                    {renderOtherProjectEpisodesGroup()}
                    <CommandSeparator />
                  </>
                ) : null}

                {renderGlobalNavAndCreateGroup(true)}

                {projects.length > 0 ? (
                  <>
                    <CommandSeparator />
                    {renderSwitchProjectsGroup()}
                  </>
                ) : null}

                <CommandSeparator />
                {renderSettingsGroup()}
              </>
            )
          ) : null}

          {currentPage?.kind === "browse-projects" ? (
            <CommandGroup heading={`选择项目 (${projects.length})`}>
              {projects.map((proj) => {
                const isCurrent = activeProject?.slug === proj.slug;
                return (
                  <CommandItem
                    key={`browse-proj-${proj.slug}`}
                    value={`browse-proj-${proj.slug}-${proj.name}`}
                    keywords={[proj.name, proj.slug, proj.description ?? ""]}
                    onSelect={() =>
                      pushPage({
                        kind: "project-episodes",
                        projectSlug: proj.slug,
                      })
                    }
                  >
                    <FolderKanban className="size-4 shrink-0 text-muted-foreground" />
                    <div className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span className="truncate font-medium">{proj.name}</span>
                      <span className="shrink-0 font-mono-tabular text-[11px] text-muted-foreground">
                        {proj.slug}
                      </span>
                    </div>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono-tabular text-[10px] text-muted-foreground">
                      {proj.episodes.length} 集
                    </span>
                    {isCurrent ? (
                      <Check className="size-3.5 shrink-0 text-foreground" />
                    ) : null}
                    <CommandShortcut>
                      <ChevronRight className="size-3.5 opacity-60" />
                    </CommandShortcut>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          ) : null}

          {currentPage?.kind === "project-episodes" && browseProject ? (
            <>
              <CommandGroup heading={`项目操作 · ${browseProject.name}`}>
                <CommandItem
                  value={`proj-ep-chars-${browseProject.slug}`}
                  keywords={["characters", "角色", "项目角色"]}
                  onSelect={() =>
                    runAndClose(() =>
                      onOpenProjectCharacters(browseProject.slug),
                    )
                  }
                >
                  <Users className="size-4 text-muted-foreground" />
                  <span>项目角色</span>
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono-tabular text-[10px] text-muted-foreground">
                    {browseProject.characterCount ?? 0}
                  </span>
                </CommandItem>
                <CommandItem
                  value={`proj-ep-new-${browseProject.slug}`}
                  keywords={["new", "create", "新建剧集"]}
                  onSelect={() =>
                    runAndClose(() => onOpenCreateEpisode(browseProject))
                  }
                >
                  <Plus className="size-4 text-muted-foreground" />
                  <span>在此项目新建剧集</span>
                </CommandItem>
              </CommandGroup>

              <CommandSeparator />

              <CommandGroup
                heading={`剧集列表 (${browseProject.episodes.length})`}
              >
                {browseProject.episodes.map((ep) => {
                  const isCurrent =
                    episodeCtx?.projectSlug === browseProject.slug &&
                    episodeCtx?.episodeSlug === ep.slug;
                  return (
                    <CommandItem
                      key={`sub-ep-${browseProject.slug}-${ep.slug}`}
                      value={`sub-ep-${ep.slug}-${ep.title}`}
                      keywords={[ep.title, ep.slug]}
                      onSelect={() =>
                        runAndClose(() =>
                          onSelectEpisode(browseProject.slug, ep.slug),
                        )
                      }
                    >
                      <Film className="size-4 shrink-0 text-muted-foreground" />
                      <div className="flex min-w-0 flex-1 items-baseline gap-2">
                        <span className="truncate font-medium">{ep.title}</span>
                        <span className="shrink-0 font-mono-tabular text-[11px] text-muted-foreground">
                          {ep.slug} · {ep.durationSec}s
                        </span>
                      </div>
                      {isCurrent ? (
                        <Check className="size-3.5 shrink-0 text-foreground" />
                      ) : null}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </>
          ) : null}

          {currentPage?.kind === "audio-versions" && episodeCtx ? (
            <CommandGroup
              heading={`选择配乐版本 · ${episodeCtx.episodeTitle}`}
            >
              <CommandItem
                value="audio-version-none"
                keywords={["none", "mute", "no audio", "无配乐", "静音"]}
                onSelect={() =>
                  runAndClose(() => episodeActions?.selectAudioVersion?.(null))
                }
              >
                <VolumeX className="size-4 shrink-0 text-muted-foreground" />
                <span className="flex-1">无配乐（仅静音 / 提示音）</span>
                {!episodeCtx.activeAudioVersionId &&
                !episodeCtx.hasExternalAudio ? (
                  <Check className="size-3.5 shrink-0 text-foreground" />
                ) : null}
              </CommandItem>

              {episodeCtx.audioVersions.map((ver, index) => {
                const isCurrent = episodeCtx.activeAudioVersionId === ver.id;
                return (
                  <CommandItem
                    key={ver.id}
                    value={`audio-ver-${ver.id}-${ver.label}`}
                    keywords={[
                      ver.label,
                      ver.style ?? "",
                      ver.filename ?? "",
                      `v${ver.version}`,
                    ]}
                    onSelect={() =>
                      runAndClose(() =>
                        episodeActions?.selectAudioVersion?.(ver.id),
                      )
                    }
                  >
                    <Music className="size-4 shrink-0 text-muted-foreground" />
                    <div className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span className="truncate font-medium">{ver.label}</span>
                      {ver.durationSec ? (
                        <span className="shrink-0 font-mono-tabular text-[11px] text-muted-foreground">
                          {Math.round(ver.durationSec)}s
                          {ver.bpm ? ` · ${ver.bpm} BPM` : ""}
                        </span>
                      ) : null}
                    </div>
                    {isCurrent ? (
                      <Check className="size-3.5 shrink-0 text-foreground" />
                    ) : null}
                    {index < 9 ? (
                      <CommandShortcut>
                        <ShortcutTokens keys={String(index + 1)} />
                      </CommandShortcut>
                    ) : null}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          ) : null}

          {currentPage?.kind === "phone-frame" && episodeCtx ? (
            <CommandGroup heading="选择手机边框外观">
              {IPHONE_FRAME_OPTIONS.map((opt) => {
                const isCurrent = episodeCtx.activeFrame === opt.id;
                return (
                  <CommandItem
                    key={opt.id}
                    value={`phone-frame-${opt.id}-${opt.label}`}
                    keywords={[opt.id, opt.label, opt.model]}
                    onSelect={() =>
                      runAndClose(() => episodeActions?.selectFrame?.(opt.id))
                    }
                  >
                    {opt.swatch ? (
                      <span
                        className="size-3 shrink-0 rounded-full border border-border/70"
                        style={{ backgroundColor: opt.swatch }}
                      />
                    ) : (
                      <Smartphone className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="flex-1 font-medium">{opt.label}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {opt.model}
                    </span>
                    {isCurrent ? (
                      <Check className="size-3.5 shrink-0 text-foreground" />
                    ) : null}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          ) : null}

          {currentPage?.kind === "playback-rate" && episodeCtx ? (
            <CommandGroup heading="选择预览播放倍速">
              {PLAYBACK_RATE_OPTIONS.map((opt) => {
                const rate = Number(opt.value);
                const isCurrent = Math.abs(episodeCtx.playbackRate - rate) < 0.001;
                return (
                  <CommandItem
                    key={opt.value}
                    value={`playback-rate-${opt.value}`}
                    keywords={[opt.label, opt.value, "倍速", "speed"]}
                    onSelect={() =>
                      runAndClose(() =>
                        episodeActions?.selectPlaybackRate?.(rate),
                      )
                    }
                  >
                    <Gauge className="size-4 shrink-0 text-muted-foreground" />
                    <span className="flex-1 font-mono-tabular font-medium">
                      {opt.label}
                    </span>
                    {isCurrent ? (
                      <Check className="size-3.5 shrink-0 text-foreground" />
                    ) : null}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          ) : null}

          {currentPage?.kind === "stage-mode" && episodeCtx ? (
            <>
              <CommandGroup heading="舞台模式">
                {(
                  [
                    {
                      mode: "phone" as StageMode,
                      label: "全屏原生微信舞台",
                      desc: "完整手机聊天气泡 + 独立歌词条",
                      keywords: ["phone", "wechat", "原生", "微信", "手机"],
                    },
                    {
                      mode: "strip" as StageMode,
                      label: "爆款切片舞台",
                      desc: "气泡即歌词，高节奏横条舞台",
                      keywords: ["strip", "切片", "爆款", "横条"],
                    },
                  ] as const
                ).map((item) => {
                  const isCurrent = episodeCtx.stageMode === item.mode;
                  return (
                    <CommandItem
                      key={item.mode}
                      value={`stage-mode-${item.mode}`}
                      keywords={[...item.keywords, item.label]}
                      onSelect={() =>
                        runAndClose(() =>
                          episodeActions?.selectStageMode?.(item.mode),
                        )
                      }
                    >
                      <Sparkles className="size-4 shrink-0 text-muted-foreground" />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="font-medium">{item.label}</span>
                        <span className="text-[11px] text-muted-foreground">
                          {item.desc}
                        </span>
                      </div>
                      {isCurrent ? (
                        <Check className="size-3.5 shrink-0 text-foreground" />
                      ) : null}
                    </CommandItem>
                  );
                })}
              </CommandGroup>

              <CommandSeparator />

              <CommandGroup heading="切片舞台壁纸预设">
                {STRIP_WALLPAPER_OPTIONS.map((opt) => {
                  const isCurrent =
                    episodeCtx.stageMode === "strip" &&
                    episodeCtx.stripWallpaper === opt.value;
                  return (
                    <CommandItem
                      key={opt.value}
                      value={`strip-wallpaper-${opt.value}-${opt.label}`}
                      keywords={[opt.value, opt.label, "壁纸", "wallpaper"]}
                      onSelect={() =>
                        runAndClose(() => {
                          if (episodeCtx.stageMode !== "strip") {
                            episodeActions?.selectStageMode?.("strip");
                          }
                          episodeActions?.selectStripWallpaper?.(opt.value);
                        })
                      }
                    >
                      <Layers className="size-4 shrink-0 text-muted-foreground" />
                      <span className="flex-1">{opt.label}</span>
                      {isCurrent ? (
                        <Check className="size-3.5 shrink-0 text-foreground" />
                      ) : null}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </>
          ) : null}
        </CommandList>

        <div className="flex items-center justify-between gap-3 border-t border-border/70 bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1">
              <ShortcutToken token="↑" />
              <ShortcutToken token="↓" />
              <span>选择</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <ShortcutToken token="enter" />
              <span>执行</span>
            </span>
            {pages.length > 0 ? (
              <span className="inline-flex items-center gap-1">
                <ShortcutToken token="backspace" />
                <span>返回</span>
              </span>
            ) : null}
          </div>
          <span className="inline-flex items-center gap-1">
            <ShortcutToken token="Esc" />
            <span>{pages.length > 0 ? "上一级" : "关闭"}</span>
          </span>
        </div>
      </Command>
    </CommandDialog>
  );
}
