import type { ProjectWithEpisodes } from "@chatbeat/shared";
import { useHotkeys } from "@/hooks/useHotkeys";
import {
  clearPendingChord,
  getPendingChord,
  requestOpenProjectSwitcher,
  requestToggleJsonPane,
  startPendingChord,
} from "@/hooks/useShortcutStore";
import type { EpisodeTabId } from "@/lib/shortcuts";

interface UseGlobalShortcutsArgs {
  projects: ProjectWithEpisodes[];
  activeProject: ProjectWithEpisodes | null;
  activeEpisodeSlug: string | null;
  onToggleSidebar: () => void;
  onExpandSidebar: () => void;
  onToggleStudioTheme: () => void;
  onSelectProject: (projectSlug: string) => void;
  onSelectEpisode: (projectSlug: string, episodeSlug: string) => void;
  onSwitchEpisodeTab: (
    projectSlug: string,
    episodeSlug: string,
    tab: EpisodeTabId,
  ) => void;
  onOpenEpisodeJson: (projectSlug: string, episodeSlug: string) => void;
  onOpenLobby: () => void;
  onOpenGlobalCharacters: () => void;
  onOpenGlobalMemes: () => void;
  onOpenProjectCharacters: (projectSlug: string) => void;
}

const DIGIT_CODES = [
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "Digit5",
  "Digit6",
  "Digit7",
  "Digit8",
  "Digit9",
] as const;

export function useGlobalShortcuts({
  projects,
  activeProject,
  activeEpisodeSlug,
  onToggleSidebar,
  onExpandSidebar,
  onToggleStudioTheme,
  onSelectProject,
  onSelectEpisode,
  onSwitchEpisodeTab,
  onOpenEpisodeJson,
  onOpenLobby,
  onOpenGlobalCharacters,
  onOpenGlobalMemes,
  onOpenProjectCharacters,
}: UseGlobalShortcutsArgs): void {
  const cycleProject = (delta: -1 | 1) => {
    if (projects.length <= 1) return;
    const idx = activeProject
      ? projects.findIndex((p) => p.slug === activeProject.slug)
      : -1;
    const nextIdx =
      idx < 0 ? 0 : (idx + delta + projects.length) % projects.length;
    const target = projects[nextIdx];
    if (target) onSelectProject(target.slug);
  };

  const cycleEpisode = (delta: -1 | 1) => {
    if (!activeProject) return;
    const eps = activeProject.episodes;
    if (eps.length <= 1) return;
    const idx = activeEpisodeSlug
      ? eps.findIndex((ep) => ep.slug === activeEpisodeSlug)
      : -1;
    const nextIdx = idx < 0 ? 0 : (idx + delta + eps.length) % eps.length;
    const target = eps[nextIdx];
    if (target) onSelectEpisode(activeProject.slug, target.slug);
  };

  const switchTab = (tab: EpisodeTabId) => {
    if (!activeProject) return;
    const eps = activeProject.episodes;
    const targetEpSlug =
      (activeEpisodeSlug && eps.some((ep) => ep.slug === activeEpisodeSlug)
        ? activeEpisodeSlug
        : eps[0]?.slug) ?? null;
    if (!targetEpSlug) return;
    onSwitchEpisodeTab(activeProject.slug, targetEpSlug, tab);
  };

  const toggleEpisodeJson = () => {
    if (requestToggleJsonPane()) return;
    if (!activeProject) return;
    const eps = activeProject.episodes;
    const targetEpSlug =
      (activeEpisodeSlug && eps.some((ep) => ep.slug === activeEpisodeSlug)
        ? activeEpisodeSlug
        : eps[0]?.slug) ?? null;
    if (!targetEpSlug) return;
    onOpenEpisodeJson(activeProject.slug, targetEpSlug);
  };

  const openCurrentEpisode = () => {
    if (!activeProject) return;
    const eps = activeProject.episodes;
    const targetEpSlug =
      (activeEpisodeSlug && eps.some((ep) => ep.slug === activeEpisodeSlug)
        ? activeEpisodeSlug
        : eps[0]?.slug) ?? null;
    if (targetEpSlug) {
      onSelectEpisode(activeProject.slug, targetEpSlug);
    } else {
      onSelectProject(activeProject.slug);
    }
  };

  useHotkeys(
    [
      // Pending G-chord consumer (must run first so second key never leaks to page shortcuts).
      {
        key: (e) => {
          if (getPendingChord() !== "g") return false;
          if (
            e.key === "Shift" ||
            e.key === "Control" ||
            e.key === "Alt" ||
            e.key === "Meta"
          ) {
            return false;
          }
          return true;
        },
        handler: (e) => {
          clearPendingChord();
          if (e.key === "Escape") {
            e.preventDefault();
            return;
          }
          if (e.metaKey || e.ctrlKey || e.altKey) return;
          const k = e.key.toLowerCase();
          if (k === "p") {
            e.preventDefault();
            onExpandSidebar();
            requestOpenProjectSwitcher();
          } else if (k === "h") {
            e.preventDefault();
            onOpenLobby();
          } else if (k === "c") {
            e.preventDefault();
            onOpenGlobalCharacters();
          } else if (k === "m") {
            e.preventDefault();
            onOpenGlobalMemes();
          } else if (k === "r" && activeProject) {
            e.preventDefault();
            onOpenProjectCharacters(activeProject.slug);
          } else if (k === "e" && activeProject) {
            e.preventDefault();
            openCurrentEpisode();
          }
        },
      },
      // Start G-chord
      {
        key: "g",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => startPendingChord("g"),
      },
      // Layout & theme toggles (allowed even inside inputs)
      {
        key: "b",
        mod: true,
        shift: false,
        alt: false,
        allowInInput: true,
        preventDefault: true,
        handler: () => onToggleSidebar(),
      },
      {
        code: "KeyT",
        alt: true,
        shift: true,
        ctrl: false,
        meta: false,
        allowInInput: true,
        preventDefault: true,
        handler: () => onToggleStudioTheme(),
      },
      // Cycle projects with [ / ]
      {
        code: "BracketLeft",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => cycleProject(-1),
      },
      {
        code: "BracketRight",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => cycleProject(1),
      },
      // Jump to 1st..9th project with Ctrl+Shift+1~9
      ...DIGIT_CODES.map((code, index) => ({
        code,
        ctrl: true,
        shift: true,
        alt: false,
        meta: false,
        preventDefault: true,
        handler: () => {
          const target = projects[index];
          if (target) onSelectProject(target.slug);
        },
      })),
      // Cycle episodes with Alt+[ / Alt+]
      {
        code: "BracketLeft",
        alt: true,
        shift: false,
        ctrl: false,
        meta: false,
        preventDefault: true,
        handler: () => cycleEpisode(-1),
      },
      {
        code: "BracketRight",
        alt: true,
        shift: false,
        ctrl: false,
        meta: false,
        preventDefault: true,
        handler: () => cycleEpisode(1),
      },
      // Switch episode right-pane tabs with Alt+1..3, toggle JSON pane with Alt+4
      {
        code: "Digit1",
        alt: true,
        shift: false,
        ctrl: false,
        meta: false,
        allowInInput: true,
        preventDefault: true,
        handler: () => switchTab("timeline"),
      },
      {
        code: "Digit2",
        alt: true,
        shift: false,
        ctrl: false,
        meta: false,
        allowInInput: true,
        preventDefault: true,
        handler: () => switchTab("music-prompt"),
      },
      {
        code: "Digit3",
        alt: true,
        shift: false,
        ctrl: false,
        meta: false,
        allowInInput: true,
        preventDefault: true,
        handler: () => switchTab("characters"),
      },
      {
        code: "Digit4",
        alt: true,
        shift: false,
        ctrl: false,
        meta: false,
        allowInInput: true,
        preventDefault: true,
        handler: () => toggleEpisodeJson(),
      },
    ],
    { scope: "global" },
  );
}
