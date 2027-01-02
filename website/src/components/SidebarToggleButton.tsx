import { PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { openCommandPalette } from "@/hooks/useShortcutStore";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { withShortcutTitle } from "@/lib/shortcuts";

export function SidebarToggleButton() {
  const { sidebarCollapsed, toggleSidebar, notifications } =
    useWorkspaceContext();
  const label = sidebarCollapsed ? "展开侧边栏" : "收起侧边栏";
  const showDot =
    sidebarCollapsed &&
    (notifications.unreadCount > 0 || notifications.activeJobCount > 0);

  return (
    <div className="inline-flex shrink-0 items-center gap-0.5">
      <Button
        variant="ghost"
        size="icon-sm"
        title={
          showDot
            ? `${withShortcutTitle(label, "mod+B")} · ${
                notifications.unreadCount > 0
                  ? `${notifications.unreadCount} 条未读配乐通知`
                  : `${notifications.activeJobCount} 首后台生成中`
              }`
            : withShortcutTitle(label, "mod+B")
        }
        aria-label={label}
        aria-expanded={!sidebarCollapsed}
        onClick={toggleSidebar}
        className="relative shrink-0 text-muted-foreground hover:text-foreground"
      >
        {sidebarCollapsed ? (
          <PanelLeftOpen className="size-4 transition-transform duration-200" />
        ) : (
          <PanelLeftClose className="size-4 transition-transform duration-200" />
        )}
        {showDot && (
          <span
            className={
              notifications.unreadCount > 0
                ? "absolute top-1 right-1 size-2 rounded-full bg-rose-500 ring-2 ring-card"
                : "absolute top-1 right-1 size-2 animate-pulse rounded-full bg-blue-500 ring-2 ring-card"
            }
          />
        )}
      </Button>

      {sidebarCollapsed && (
        <Button
          variant="ghost"
          size="icon-sm"
          title={withShortcutTitle("快速操作与搜索", "mod+K")}
          aria-label="打开快速操作面板"
          onClick={openCommandPalette}
          className="shrink-0 text-muted-foreground hover:text-foreground"
        >
          <Search className="size-4" />
        </Button>
      )}
    </div>
  );
}
