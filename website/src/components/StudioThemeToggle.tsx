import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { withShortcutTitle } from "@/lib/shortcuts";

export function StudioThemeToggle() {
  const { studioTheme, toggleStudioTheme } = useWorkspaceContext();
  const label = studioTheme === "light" ? "切换到深色界面" : "切换到浅色界面";

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      title={withShortcutTitle(label, "alt+shift+T")}
      aria-label={label}
      onClick={toggleStudioTheme}
      className="shrink-0 text-muted-foreground hover:text-foreground"
    >
      {studioTheme === "light" ? (
        <Moon className="size-3.5" />
      ) : (
        <Sun className="size-3.5" />
      )}
    </Button>
  );
}
