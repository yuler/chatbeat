import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { withShortcutTitle } from "@/lib/shortcuts";

export function SidebarToggleButton() {
  const { sidebarCollapsed, toggleSidebar } = useWorkspaceContext();
  const label = sidebarCollapsed ? "展开侧边栏" : "收起侧边栏";

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      title={withShortcutTitle(label, "mod+B")}
      aria-label={label}
      aria-expanded={!sidebarCollapsed}
      onClick={toggleSidebar}
      className="shrink-0 text-muted-foreground hover:text-foreground"
    >
      {sidebarCollapsed ? (
        <PanelLeftOpen className="size-4 transition-transform duration-200" />
      ) : (
        <PanelLeftClose className="size-4 transition-transform duration-200" />
      )}
    </Button>
  );
}
