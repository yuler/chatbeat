import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";

export function StudioThemeToggle() {
  const { studioTheme, toggleStudioTheme } = useWorkspaceContext();

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      title={studioTheme === "light" ? "切换到深色界面" : "切换到浅色界面"}
      aria-label={studioTheme === "light" ? "切换到深色界面" : "切换到浅色界面"}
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
