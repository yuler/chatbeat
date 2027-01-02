import type { CharacterWithUsage } from "@chatbeat/shared";
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Film,
  Pencil,
  Plus,
  Search,
  UserCheck,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { CharacterDialog } from "@/components/CharacterDialog";
import { SidebarToggleButton } from "@/components/SidebarToggleButton";
import { StudioThemeToggle } from "@/components/StudioThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ShortcutKbd } from "@/components/ui/kbd";
import { useHotkeys } from "@/hooks/useHotkeys";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { api } from "@/lib/api";
import { withShortcutTitle } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

type ViewFilter = "all" | "linked";

export function ProjectCharactersPage() {
  const { projectSlug } = useParams<{ projectSlug: string }>();
  const navigate = useNavigate();
  const { projects, refreshProjects } = useWorkspaceContext();

  const [allCharacters, setAllCharacters] = useState<CharacterWithUsage[]>([]);
  const [linkedIds, setLinkedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [filter, setFilter] = useState<ViewFilter>("all");
  const [query, setQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCharacter, setEditingCharacter] =
    useState<CharacterWithUsage | null>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.slug === projectSlug) ?? null,
    [projects, projectSlug],
  );

  const loadData = useCallback(async () => {
    if (!projectSlug) return;
    setLoading(true);
    setError(null);
    try {
      const [globalList, projectList] = await Promise.all([
        api.characters.list(),
        api.characters.listForProject(projectSlug),
      ]);
      setAllCharacters(globalList);
      setLinkedIds(projectList.map((c) => c.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [projectSlug]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const linkedSet = useMemo(() => new Set(linkedIds), [linkedIds]);

  const visibleCharacters = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allCharacters.filter((ch) => {
      if (filter === "linked" && !linkedSet.has(ch.id)) return false;
      if (!q) return true;
      return (
        ch.nickname.toLowerCase().includes(q) ||
        ch.id.toLowerCase().includes(q) ||
        (ch.bio ?? "").toLowerCase().includes(q)
      );
    });
  }, [allCharacters, filter, linkedSet, query]);

  const handleToggleCharacter = async (characterId: string) => {
    if (!projectSlug || savingId) return;
    const isLinked = linkedSet.has(characterId);
    const nextIds = isLinked
      ? linkedIds.filter((id) => id !== characterId)
      : [...linkedIds, characterId];

    // Optimistic update
    setLinkedIds(nextIds);
    setSavingId(characterId);
    setError(null);
    try {
      await api.projects.setCharacters(projectSlug, nextIds);
      await refreshProjects();
    } catch (err) {
      // Revert on failure
      setLinkedIds(linkedIds);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };

  const handleOpenCreate = () => {
    setEditingCharacter(null);
    setDialogOpen(true);
  };

  useHotkeys(
    [
      {
        key: "n",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => handleOpenCreate(),
      },
      {
        key: "/",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        },
      },
      {
        key: "f",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () =>
          setFilter((prev) => (prev === "all" ? "linked" : "all")),
      },
    ],
    { scope: "page", enabled: Boolean(projectSlug) },
  );

  const handleOpenEdit = (ch: CharacterWithUsage) => {
    setEditingCharacter(ch);
    setDialogOpen(true);
  };

  const handleSaved = async () => {
    await loadData();
    await refreshProjects();
  };

  if (!projectSlug) {
    return null;
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      {/* Header */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4">
        <div className="flex min-w-0 items-center gap-1.5 text-xs">
          <SidebarToggleButton />
          <div className="mx-0.5 h-4 w-px shrink-0 bg-border" />
          <button
            type="button"
            onClick={() => navigate("/projects")}
            className="cursor-pointer truncate text-muted-foreground transition-colors hover:text-foreground"
          >
            {activeProject?.name ?? projectSlug}
          </button>
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-semibold text-foreground">
            项目角色
          </span>
          <Badge variant="muted" className="ml-1 font-mono-tabular">
            {linkedIds.length} / {allCharacters.length}
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate("/characters")}
            title="全局角色库 (G → C)"
          >
            全局角色库
            <ShortcutKbd keys={["G", "C"]} />
            <ArrowUpRight className="size-3.5" />
          </Button>
          <Button
            size="sm"
            onClick={handleOpenCreate}
            title={withShortcutTitle("新建角色", "N")}
          >
            <Plus className="size-3.5" />
            新建角色
            <ShortcutKbd
              keys="N"
              kbdClassName="border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground"
            />
          </Button>
          <StudioThemeToggle />
        </div>
      </header>

      {/* Main body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-5xl space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-base font-semibold text-foreground">
                勾选关联角色
              </h1>
              <p className="mt-0.5 text-xs text-muted-foreground">
                从全局角色库勾选要在本项目中使用的角色，关联后新建剧集会自动带入，修改角色头像或昵称也会同步更新。
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div
                className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-xs"
                title={withShortcutTitle("切换全部 / 已关联", "F")}
              >
                <button
                  type="button"
                  onClick={() => setFilter("all")}
                  className={cn(
                    "cursor-pointer rounded-md px-2.5 py-1 transition-colors",
                    filter === "all"
                      ? "bg-background font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  全部 ({allCharacters.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter("linked")}
                  className={cn(
                    "cursor-pointer rounded-md px-2.5 py-1 transition-colors",
                    filter === "linked"
                      ? "bg-background font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  已关联 ({linkedIds.length})
                </button>
                <ShortcutKbd keys="F" className="mx-1" />
              </div>

              <div className="relative w-48">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={searchInputRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      if (query) {
                        setQuery("");
                      } else {
                        e.currentTarget.blur();
                      }
                    }
                  }}
                  placeholder="搜索角色..."
                  title={withShortcutTitle("聚焦搜索框", "/")}
                  className="h-8 pl-8 pr-7 text-xs"
                />
                {!query && (
                  <ShortcutKbd
                    keys="/"
                    className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2"
                  />
                )}
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-16 text-center text-xs text-muted-foreground">
              正在加载角色库...
            </div>
          ) : allCharacters.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/40 px-6 py-16 text-center">
              <div className="flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <Users className="size-5" />
              </div>
              <h2 className="mt-3 text-sm font-semibold text-foreground">
                全局角色库还是空的
              </h2>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                新建的角色会存入跨项目角色库，并自动关联到当前项目。
              </p>
              <Button size="sm" className="mt-4" onClick={handleOpenCreate}>
                <Plus className="size-3.5" />
                创建第一个角色
              </Button>
            </div>
          ) : visibleCharacters.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card/40 px-6 py-12 text-center text-xs text-muted-foreground">
              没有匹配的角色
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleCharacters.map((ch) => {
                const isLinked = linkedSet.has(ch.id);
                const epCountInThisProject = ch.usedInEpisodes.filter((ep) =>
                  ep.startsWith(`${projectSlug}/`),
                ).length;

                return (
                  <div
                    key={ch.id}
                    role="checkbox"
                    aria-checked={isLinked}
                    tabIndex={0}
                    onClick={() => void handleToggleCharacter(ch.id)}
                    onKeyDown={(e) => {
                      if (e.key === " " || e.key === "Enter") {
                        e.preventDefault();
                        void handleToggleCharacter(ch.id);
                      }
                    }}
                    className={cn(
                      "group flex cursor-pointer flex-col justify-between rounded-xl border p-4 transition-all select-none",
                      isLinked
                        ? "border-foreground/50 bg-card ring-1 ring-foreground/15"
                        : "border-border bg-card/60 opacity-85 hover:border-foreground/25 hover:opacity-100",
                      savingId === ch.id && "pointer-events-none opacity-60",
                    )}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-3">
                          <CharacterAvatar character={ch} size="lg" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <h3 className="truncate text-sm font-semibold text-foreground">
                                {ch.nickname}
                              </h3>
                              {ch.isSelf && (
                                <Badge
                                  variant="default"
                                  className="shrink-0 gap-0.5 px-1.5 py-0 text-[10px]"
                                >
                                  <UserCheck className="size-2.5" />
                                  我
                                </Badge>
                              )}
                            </div>
                            <div className="mt-0.5 truncate font-mono-tabular text-[11px] text-muted-foreground">
                              @{ch.id}
                            </div>
                          </div>
                        </div>

                        <div
                          className={cn(
                            "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                            isLinked
                              ? "border-foreground bg-foreground text-background"
                              : "border-muted-foreground/40 bg-background group-hover:border-foreground/60",
                          )}
                        >
                          {isLinked && <Check className="size-3.5 stroke-[2.5]" />}
                        </div>
                      </div>

                      <p className="mt-3 line-clamp-2 min-h-[2.25rem] text-xs leading-relaxed text-muted-foreground">
                        {ch.bio?.trim() ? (
                          ch.bio
                        ) : (
                          <span className="italic opacity-60">暂无简介</span>
                        )}
                      </p>
                    </div>

                    <div className="mt-3.5 flex items-center justify-between border-t border-border/70 pt-2.5 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        {isLinked ? (
                          <>
                            <Film className="size-3" />
                            {epCountInThisProject > 0
                              ? `本项目已用于 ${epCountInThisProject} 集`
                              : "已关联到本项目"}
                          </>
                        ) : (
                          "点击勾选关联"
                        )}
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenEdit(ch);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 font-medium text-foreground/80 transition-colors hover:text-foreground"
                      >
                        <Pencil className="size-3" />
                        编辑
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <CharacterDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        linkToProjectSlug={editingCharacter ? undefined : projectSlug}
        editingCharacter={editingCharacter}
        onSaved={handleSaved}
      />
    </div>
  );
}
