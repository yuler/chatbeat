import type { CharacterWithUsage } from "@chatbeat/shared";
import {
  Film,
  FolderKanban,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { CharacterDialog } from "@/components/CharacterDialog";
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
import { api } from "@/lib/api";
import { withShortcutTitle } from "@/lib/shortcuts";

export function CharactersLibraryPage() {
  const { confirm, refreshProjects } = useWorkspaceContext();

  const [characters, setCharacters] = useState<CharacterWithUsage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCharacter, setEditingCharacter] =
    useState<CharacterWithUsage | null>(null);

  const loadCharacters = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.characters.list();
      setCharacters(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCharacters();
  }, [loadCharacters]);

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
    ],
    { scope: "page" },
  );

  const handleOpenEdit = (ch: CharacterWithUsage) => {
    setEditingCharacter(ch);
    setDialogOpen(true);
  };

  const handleSaved = async () => {
    await loadCharacters();
    await refreshProjects();
  };

  const handleDelete = async (ch: CharacterWithUsage) => {
    const projCount = ch.usedInProjects.length;
    const epCount = ch.usedInEpisodes.length;
    const parts: string[] = [];
    if (projCount > 0) {
      parts.push(`${projCount} 个项目（${ch.usedInProjects.join("、")}）`);
    }
    if (epCount > 0) {
      parts.push(`${epCount} 个剧集`);
    }
    const description =
      parts.length > 0
        ? `该角色正被 ${parts.join("、")} 引用。删除后会自动取消项目关联，并为已引用的剧集保留当前昵称与头像快照，确保旧剧集不受影响。`
        : "将永久删除该角色及其头像文件，此操作无法撤销。";

    const ok = await confirm({
      title: `删除全局角色「${ch.nickname}」？`,
      description,
      confirmLabel: "删除角色",
      destructive: true,
    });
    if (!ok) return;

    await api.characters.delete(ch.id);
    await loadCharacters();
    await refreshProjects();
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      {/* Header */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <SidebarToggleButton />
          <div className="h-4 w-px shrink-0 bg-border" />
          <Users className="size-4 shrink-0 text-muted-foreground" />
          <h1 className="truncate text-sm font-semibold text-foreground">
            全局角色库
          </h1>
          <Badge variant="muted" className="font-mono-tabular">
            {characters.length}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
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
          <div>
            <h2 className="text-base font-semibold text-foreground">
              跨项目角色库
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              角色统一保存在{" "}
              <code className="rounded bg-muted px-1 py-0.5 font-mono-tabular text-[11px]">
                storage/chatbeat.db &amp; storage/avatars/
              </code>
              ，可在任意项目的「项目角色」页勾选关联并同步更新。
            </p>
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
          ) : characters.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/40 px-6 py-16 text-center">
              <div className="flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <Users className="size-5" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-foreground">
                还没有创建角色
              </h3>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                先创建几个常驻角色（昵称、头像、简单人设 Bio），之后可在不同项目中勾选关联复用。
              </p>
              <Button size="sm" className="mt-4" onClick={handleOpenCreate}>
                <Plus className="size-3.5" />
                创建第一个角色
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {characters.map((ch) => (
                <div
                  key={ch.id}
                  className="group flex flex-col justify-between rounded-xl border border-border bg-card p-4 transition-colors hover:border-foreground/25"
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

                      <DropdownMenu>
                        <DropdownMenuTrigger
                          aria-label="角色操作"
                          className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          <MoreHorizontal className="size-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => handleOpenEdit(ch)}>
                            <Pencil />
                            编辑角色
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => void handleDelete(ch)}
                          >
                            <Trash2 />
                            删除角色
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    <p className="mt-3 line-clamp-3 min-h-[2.75rem] text-xs leading-relaxed text-muted-foreground">
                      {ch.bio?.trim() ? (
                        ch.bio
                      ) : (
                        <span className="italic opacity-60">暂无简介</span>
                      )}
                    </p>
                  </div>

                  <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-[11px] text-muted-foreground">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center gap-1">
                        <FolderKanban className="size-3" />
                        {ch.usedInProjects.length} 项目
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Film className="size-3" />
                        {ch.usedInEpisodes.length} 集
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenEdit(ch)}
                      className="cursor-pointer font-medium text-foreground/80 transition-colors hover:text-foreground"
                    >
                      编辑
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <CharacterDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingCharacter={editingCharacter}
        onSaved={handleSaved}
      />
    </div>
  );
}
