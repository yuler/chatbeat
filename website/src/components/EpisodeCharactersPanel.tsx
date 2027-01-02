import {
  resolveParticipants,
  type CharacterWithUsage,
  type EpisodeScript,
  type Participant,
} from "@chatbeat/shared";
import {
  ArrowUpRight,
  Link2,
  Plus,
  Trash2,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { CharacterDialog } from "@/components/CharacterDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ShortcutKbd } from "@/components/ui/kbd";
import { useHotkeys } from "@/hooks/useHotkeys";
import { withShortcutTitle } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

interface EpisodeCharactersPanelProps {
  projectSlug: string;
  script: EpisodeScript;
  /** All global characters (used to resolve any characterId referenced in this episode) */
  allCharacters: CharacterWithUsage[];
  /** Characters linked to this project (offered as quick-add candidates) */
  projectCharacters: CharacterWithUsage[];
  onChangeScript: (next: EpisodeScript) => void;
  onRefreshCharacters: () => Promise<void>;
  active?: boolean;
}

export function EpisodeCharactersPanel({
  projectSlug,
  script,
  allCharacters,
  projectCharacters,
  onChangeScript,
  onRefreshCharacters,
  active = true,
}: EpisodeCharactersPanelProps) {
  const navigate = useNavigate();
  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  useHotkeys(
    [
      {
        key: "n",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => setCreateDialogOpen(true),
      },
    ],
    { scope: "page", enabled: active },
  );

  const charMap = useMemo(() => {
    const map = new Map<string, CharacterWithUsage>();
    for (const c of allCharacters) map.set(c.id, c);
    return map;
  }, [allCharacters]);

  const resolvedMap = useMemo(
    () =>
      resolveParticipants(script.participants, allCharacters, "/characters"),
    [script.participants, allCharacters],
  );

  // Count messages per senderId so we don't remove actively referenced senders
  const messageCountBySender = useMemo(() => {
    const counts = new Map<string, number>();
    for (const scene of script.scenes) {
      for (const msg of scene.messages) {
        if ("senderId" in msg && msg.senderId) {
          counts.set(msg.senderId, (counts.get(msg.senderId) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [script.scenes]);

  const participantsList = Object.values(script.participants);

  const linkedCharIds = useMemo(() => {
    const set = new Set<string>();
    for (const p of participantsList) {
      if (p.characterId) set.add(p.characterId);
    }
    return set;
  }, [participantsList]);

  const availableProjectChars = useMemo(
    () => projectCharacters.filter((c) => !linkedCharIds.has(c.id)),
    [projectCharacters, linkedCharIds],
  );

  const updateParticipant = (
    participantId: string,
    updater: (p: Participant) => Participant,
  ) => {
    const current = script.participants[participantId];
    if (!current) return;
    const next: EpisodeScript = {
      ...script,
      participants: {
        ...script.participants,
        [participantId]: updater(current),
      },
    };
    onChangeScript(next);
  };

  const addCharacterToEpisode = (char: CharacterWithUsage) => {
    let pid = char.id;
    let suffix = 2;
    while (script.participants[pid]) {
      pid = `${char.id}-${suffix}`;
      suffix += 1;
    }

    const next: EpisodeScript = {
      ...script,
      participants: {
        ...script.participants,
        [pid]: {
          id: pid,
          characterId: char.id,
          name: char.nickname,
          avatarColor: char.avatarColor,
          avatarText: char.avatarText,
          isSelf: Boolean(char.isSelf),
        },
      },
    };
    onChangeScript(next);
  };

  const removeParticipant = (participantId: string) => {
    const nextParticipants = { ...script.participants };
    delete nextParticipants[participantId];
    onChangeScript({
      ...script,
      participants: nextParticipants,
    });
  };

  const handleCreatedCharacter = async (created: CharacterWithUsage) => {
    await onRefreshCharacters();
    addCharacterToEpisode(created);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-1">
      {/* Current episode participants */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-foreground">
              本集出场角色 ({participantsList.length})
            </h3>
            <p className="text-[11px] text-muted-foreground">
              关联项目角色后，修改角色库头像/昵称会自动同步；修改本集配置后记得点击右上角「保存」。
            </p>
          </div>

          <Button
            variant="outline"
            size="xs"
            title="管理项目角色 (G → R)"
            onClick={() => navigate(`/projects/${projectSlug}/characters`)}
          >
            管理项目角色
            <ShortcutKbd keys={["G", "R"]} />
            <ArrowUpRight className="size-3" />
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-2 2xl:grid-cols-3">
          {participantsList.map((p) => {
            const linked = p.characterId ? charMap.get(p.characterId) : undefined;
            const resolved = resolvedMap[p.id] ?? p;
            const msgCount = messageCountBySender.get(p.id) ?? 0;
            const effectiveIsSelf = Boolean(resolved.isSelf);

            return (
              <div
                key={p.id}
                className="rounded-lg border border-border bg-card p-3 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CharacterAvatar
                      character={linked ?? null}
                      previewSrc={
                        linked
                          ? undefined
                          : resolved.avatar
                            ? resolved.avatar.startsWith("http") ||
                              resolved.avatar.startsWith("/")
                              ? resolved.avatar
                              : `/${resolved.avatar}`
                            : null
                      }
                      fallbackName={resolved.name}
                      fallbackColor={resolved.avatarColor}
                      fallbackText={resolved.avatarText}
                      size="md"
                    />

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-foreground">
                          {resolved.name}
                        </span>
                        <span className="font-mono-tabular text-[11px] text-muted-foreground">
                          @{p.id}
                        </span>
                        {linked ? (
                          <Badge
                            variant="muted"
                            className="gap-0.5 px-1.5 py-0 text-[10px]"
                          >
                            <Link2 className="size-2.5" />
                            角色库同步
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="px-1.5 py-0 text-[10px]"
                          >
                            本集独立
                          </Badge>
                        )}
                      </div>

                      {linked?.bio && (
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                          {linked.bio}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      variant={effectiveIsSelf ? "default" : "outline"}
                      size="xs"
                      onClick={() =>
                        updateParticipant(p.id, (cur) => ({
                          ...cur,
                          isSelf: !effectiveIsSelf,
                        }))
                      }
                      title="切换本集是否为右侧绿色气泡「我」"
                    >
                      <UserCheck className="size-3" />
                      {effectiveIsSelf ? "本集是我" : "设为我"}
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={msgCount > 0}
                      title={
                        msgCount > 0
                          ? `本集有 ${msgCount} 条消息由该角色发送，无法直接移出`
                          : "从本集移出"
                      }
                      onClick={() => removeParticipant(p.id)}
                      className={cn(
                        "text-muted-foreground hover:text-destructive",
                        msgCount > 0 && "opacity-40",
                      )}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Per-episode display name override / inline name */}
                <div className="mt-2.5 flex items-center gap-2 border-t border-border/60 pt-2.5">
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {linked ? "本集备注名覆写" : "显示昵称"}
                  </span>
                  <Input
                    value={linked ? (p.nameOverride ?? "") : p.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateParticipant(p.id, (cur) =>
                        linked
                          ? {
                              ...cur,
                              nameOverride: val || undefined,
                            }
                          : {
                              ...cur,
                              name: val,
                            },
                      );
                    }}
                    placeholder={
                      linked
                        ? `留空则同步角色库「${linked.nickname}」`
                        : "输入角色显示昵称"
                    }
                    className="h-7 flex-1 text-xs"
                  />
                  {msgCount > 0 && (
                    <span className="shrink-0 font-mono-tabular text-[11px] text-muted-foreground">
                      {msgCount} 条消息
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Add from project character library */}
      <div className="space-y-2.5 border-t border-border pt-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-foreground">
              从项目角色库引入
            </h3>
            <p className="text-[11px] text-muted-foreground">
              一键将项目里的其他角色添加到本集，或直接新建角色。
            </p>
          </div>

          <Button
            size="xs"
            variant="outline"
            title={withShortcutTitle("新建并加入本集", "N")}
            onClick={() => setCreateDialogOpen(true)}
          >
            <Plus className="size-3" />
            新建并加入本集
            <ShortcutKbd keys="N" />
          </Button>
        </div>

        {availableProjectChars.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
            {projectCharacters.length === 0
              ? "本项目暂未关联角色，可前往「管理项目角色」勾选已有角色，或点击「新建并加入本集」。"
              : "本项目关联的角色已全部加入本集。"}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {availableProjectChars.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between gap-2.5 rounded-lg border border-border bg-card/60 p-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <CharacterAvatar character={ch} size="sm" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-foreground">
                      {ch.nickname}
                    </div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {ch.bio?.trim() || `@${ch.id}`}
                    </div>
                  </div>
                </div>

                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => addCharacterToEpisode(ch)}
                >
                  <UserPlus className="size-3" />
                  加入
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      <CharacterDialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        linkToProjectSlug={projectSlug}
        onSaved={handleCreatedCharacter}
      />
    </div>
  );
}
