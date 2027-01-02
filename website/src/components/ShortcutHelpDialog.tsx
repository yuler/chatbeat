import { Keyboard } from "lucide-react";
import { Fragment } from "react";
import { useLocation } from "react-router";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd, ShortcutToken } from "@/components/ui/kbd";
import {
  hasOpenFloatingMenu,
  hasOpenModalDialog,
  isEditableTarget,
  useHotkeys,
} from "@/hooks/useHotkeys";
import {
  usePendingChord,
  useShortcutHelpOpen,
  useShowKbdHints,
} from "@/hooks/useShortcutStore";
import {
  formatShortcutToken,
  G_CHORD_ITEMS,
  SHORTCUT_GROUPS,
  type ShortcutEntry,
  type ShortcutGroup,
  type ShortcutGroupId,
} from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

interface ShortcutHelpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function resolveActiveGroups(pathname: string): Set<ShortcutGroupId> {
  if (/\/projects\/[^/]+\/episodes\/[^/]+/.test(pathname)) {
    return new Set(["episode-player", "episode-tabs"]);
  }
  if (
    pathname === "/projects" ||
    pathname === "/characters" ||
    /\/projects\/[^/]+(\/characters)?$/.test(pathname)
  ) {
    return new Set(["pages"]);
  }
  return new Set(["navigation"]);
}

function ShortcutKeys({ item }: { item: ShortcutEntry }) {
  const sep =
    item.separator === "then"
      ? "then"
      : item.separator === "plus"
        ? "+"
        : item.separator === "or"
          ? "/"
          : null;

  return (
    <span className="flex shrink-0 items-center gap-1">
      {item.keys.map((token, idx) => (
        <Fragment key={`${item.id}-${token}-${idx}`}>
          {idx > 0 && sep && (
            <span className="text-[10px] text-muted-foreground/70">
              {sep === "then" ? "→" : sep}
            </span>
          )}
          <ShortcutToken
            token={token}
            className="h-5 min-w-5 bg-background px-1.5 text-[11px] text-foreground"
          />
        </Fragment>
      ))}
    </span>
  );
}

function ShortcutGroupCard({
  group,
  isCurrent,
  twoColumnItems = false,
}: {
  group: ShortcutGroup;
  isCurrent: boolean;
  twoColumnItems?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden rounded-lg border",
        isCurrent
          ? "border-primary/40 bg-primary/[0.02] ring-1 ring-primary/15"
          : "border-border bg-muted/15",
      )}
    >
      <div className="flex items-center justify-between border-b border-border bg-muted/30 px-3 py-1.5">
        <h4 className="text-xs font-semibold text-foreground">{group.title}</h4>
        {isCurrent && (
          <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
            当前页面
          </span>
        )}
      </div>
      <div
        className={
          twoColumnItems
            ? "grid grid-cols-1 divide-y divide-border/70 sm:grid-cols-2 sm:divide-y-0"
            : "divide-y divide-border/70"
        }
      >
        {group.items.map((item, idx) => (
          <div
            key={item.id}
            className={cn(
              "flex items-center justify-between gap-3 px-3 py-1.5 text-xs",
              twoColumnItems && idx % 2 === 1 && "sm:border-l sm:border-border/70",
              twoColumnItems && idx >= 2 && "sm:border-t sm:border-border/70",
            )}
          >
            <span className="text-foreground/90">{item.desc}</span>
            <ShortcutKeys item={item} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ShortcutHelpDialog({
  open,
  onOpenChange,
}: ShortcutHelpDialogProps) {
  const [showKbd, setShowKbd] = useShowKbdHints();
  const { pathname } = useLocation();
  const activeGroups = resolveActiveGroups(pathname);

  const byId = new Map(SHORTCUT_GROUPS.map((g) => [g.id, g]));
  const globalGroup = byId.get("global");
  const navGroup = byId.get("navigation");
  const playerGroup = byId.get("episode-player");
  const tabsGroup = byId.get("episode-tabs");
  const pagesGroup = byId.get("pages");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-shortcut-help="true"
        className="max-h-[88vh] overflow-y-auto sm:max-w-3xl lg:max-w-5xl"
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="flex items-center gap-2">
                <Keyboard className="size-4 text-primary" />
                快捷键指南
              </DialogTitle>
              <DialogDescription className="mt-1">
                文本输入框内默认屏蔽普通快捷键（放行 Esc 失焦、
                {formatShortcutToken("mod+K")} 快速操作面板、
                {formatShortcutToken("mod+B")} 侧边栏、
                {formatShortcutToken("alt+shift+T")} 主题及 JSON 编辑应用），弹窗或菜单打开时自动暂停背景快捷键。
              </DialogDescription>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs select-none hover:bg-muted/70">
              <input
                type="checkbox"
                checked={showKbd}
                onChange={(e) => setShowKbd(e.target.checked)}
                className="size-3.5 accent-primary"
              />
              <span className="font-medium text-foreground">
                按钮显示 KBD 提示
              </span>
            </label>
          </div>
        </DialogHeader>

        <div className="mt-3 space-y-3">
          {globalGroup && (
            <ShortcutGroupCard
              group={globalGroup}
              isCurrent={activeGroups.has(globalGroup.id)}
              twoColumnItems
            />
          )}

          <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 lg:grid-cols-3">
            <div className="flex flex-col gap-3">
              {navGroup && (
                <ShortcutGroupCard
                  group={navGroup}
                  isCurrent={activeGroups.has(navGroup.id)}
                />
              )}
              {pagesGroup && (
                <ShortcutGroupCard
                  group={pagesGroup}
                  isCurrent={activeGroups.has(pagesGroup.id)}
                />
              )}
            </div>
            {playerGroup && (
              <ShortcutGroupCard
                group={playerGroup}
                isCurrent={activeGroups.has(playerGroup.id)}
              />
            )}
            {tabsGroup && (
              <ShortcutGroupCard
                group={tabsGroup}
                isCurrent={activeGroups.has(tabsGroup.id)}
              />
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Subtle bottom-right HUD shown briefly after pressing `G` to guide chord navigation. */
export function GChordHud({ hasActiveProject }: { hasActiveProject: boolean }) {
  const pending = usePendingChord();
  if (pending !== "g") return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-popover/95 px-3 py-2 text-xs text-popover-foreground shadow-lg backdrop-blur-xs"
    >
      <span className="flex items-center gap-1 font-semibold text-primary">
        <Kbd className="h-5 min-w-5 bg-primary/10 text-primary">G</Kbd>
        <span>前往</span>
      </span>
      <span className="h-3.5 w-px bg-border" />
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        {G_CHORD_ITEMS.map((item) => {
          const disabled = Boolean(item.needsProject && !hasActiveProject);
          return (
            <span
              key={item.key}
              className={cn(
                "inline-flex items-center gap-1",
                disabled && "opacity-40",
              )}
            >
              <Kbd>{item.key}</Kbd>
              <span className="text-[11px] text-muted-foreground">
                {item.label}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Self-contained `?` hotkey listener + help dialog + G-chord HUD + Esc-blur guard. */
export function ShortcutHelpController({
  hasActiveProject = true,
}: {
  hasActiveProject?: boolean;
}) {
  const [open, setOpen] = useShortcutHelpOpen();

  useHotkeys(
    [
      {
        key: "?",
        preventDefault: true,
        handler: () => {
          if (!open && (hasOpenModalDialog() || hasOpenFloatingMenu())) return;
          setOpen(!open);
        },
      },
      {
        key: "Escape",
        allowInInput: true,
        handler: (event) => {
          if (hasOpenModalDialog() || hasOpenFloatingMenu()) return;
          if (isEditableTarget(event.target) && event.target instanceof HTMLElement) {
            event.target.blur();
          }
        },
      },
    ],
    { scope: "dialog" },
  );

  return (
    <>
      <ShortcutHelpDialog open={open} onOpenChange={setOpen} />
      <GChordHud hasActiveProject={hasActiveProject} />
    </>
  );
}
