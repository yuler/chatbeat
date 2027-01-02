import type {
  AudioVersion,
  StageMode,
  StripWallpaperPreset,
  ThemeMode,
} from "@chatbeat/shared";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import type { IPhoneFrameVariant } from "@/components/IPhoneProFrame";
import type { EpisodeTabId } from "@/lib/shortcuts";

export const STRIP_WALLPAPER_OPTIONS: ReadonlyArray<{
  value: StripWallpaperPreset;
  label: string;
}> = [
  { value: "default", label: "默认微信" },
  { value: "midnight-wave", label: "深海波纹" },
  { value: "obsidian", label: "暗黑曜石" },
  { value: "warm-paper", label: "暖白纸感" },
];

export const PLAYBACK_RATE_OPTIONS: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: "0.5", label: "0.5x" },
  { value: "0.75", label: "0.75x" },
  { value: "1", label: "1x" },
  { value: "1.25", label: "1.25x" },
  { value: "1.5", label: "1.5x" },
  { value: "2", label: "2x" },
];

export interface EpisodePaletteContext {
  projectSlug: string;
  projectName: string;
  episodeSlug: string;
  episodeTitle: string;
  activeTab: EpisodeTabId;
  jsonPaneOpen: boolean;
  wechatTheme: ThemeMode;
  soundEffects: boolean;
  activeFrame: IPhoneFrameVariant;
  activeFrameLabel: string;
  playbackRate: number;
  stageMode: StageMode;
  stripWallpaper: StripWallpaperPreset;
  stripWallpaperLabel: string;
  isCustomLyricPosition: boolean;
  audioVersions: AudioVersion[];
  activeAudioVersionId: string | null;
  hasExternalAudio: boolean;
  hasLyrics: boolean;
}

export interface EpisodePaletteActions {
  getContext?: () => EpisodePaletteContext | null;
  selectTab?: (tab: EpisodeTabId) => void;
  toggleJsonPane?: () => void;
  openExport?: () => void;
  toggleWechatTheme?: () => void;
  toggleSfx?: () => void;
  selectFrame?: (variant: IPhoneFrameVariant) => void;
  selectPlaybackRate?: (rate: number) => void;
  selectStageMode?: (mode: StageMode) => void;
  selectStripWallpaper?: (wallpaper: StripWallpaperPreset) => void;
  resetLyricPosition?: () => void;
  selectAudioVersion?: (versionId: string | null) => void;
  copyFullMusicPrompt?: () => void;
  copyMusicLyrics?: () => void;
  openFlowMusic?: () => void;
  uploadAudio?: () => void;
  refreshAudioVersions?: () => void;
}

interface WorkspaceActionsContextValue {
  get: () => EpisodePaletteActions;
  set: (actions: EpisodePaletteActions | null) => void;
}

const WorkspaceActionsContext =
  createContext<WorkspaceActionsContextValue | null>(null);

export function WorkspaceActionsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const actionsRef = useRef<EpisodePaletteActions>({});

  const value = useMemo<WorkspaceActionsContextValue>(
    () => ({
      get: () => actionsRef.current,
      set: (actions) => {
        actionsRef.current = actions ?? {};
      },
    }),
    [],
  );

  return (
    <WorkspaceActionsContext.Provider value={value}>
      {children}
    </WorkspaceActionsContext.Provider>
  );
}

export function useWorkspaceActions(): WorkspaceActionsContextValue {
  const ctx = useContext(WorkspaceActionsContext);
  if (!ctx) {
    throw new Error(
      "useWorkspaceActions must be used within WorkspaceActionsProvider",
    );
  }
  return ctx;
}

export function useRegisterEpisodeActions(
  actions: EpisodePaletteActions | null,
): void {
  const { set } = useWorkspaceActions();
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const active = actions !== null;

  useEffect(() => {
    if (!active) {
      set(null);
      return;
    }
    set({
      getContext: () => actionsRef.current?.getContext?.() ?? null,
      selectTab: (tab) => actionsRef.current?.selectTab?.(tab),
      toggleJsonPane: () => actionsRef.current?.toggleJsonPane?.(),
      openExport: () => actionsRef.current?.openExport?.(),
      toggleWechatTheme: () => actionsRef.current?.toggleWechatTheme?.(),
      toggleSfx: () => actionsRef.current?.toggleSfx?.(),
      selectFrame: (variant) => actionsRef.current?.selectFrame?.(variant),
      selectPlaybackRate: (rate) =>
        actionsRef.current?.selectPlaybackRate?.(rate),
      selectStageMode: (mode) => actionsRef.current?.selectStageMode?.(mode),
      selectStripWallpaper: (wallpaper) =>
        actionsRef.current?.selectStripWallpaper?.(wallpaper),
      resetLyricPosition: () => actionsRef.current?.resetLyricPosition?.(),
      selectAudioVersion: (versionId) =>
        actionsRef.current?.selectAudioVersion?.(versionId),
      copyFullMusicPrompt: () => actionsRef.current?.copyFullMusicPrompt?.(),
      copyMusicLyrics: () => actionsRef.current?.copyMusicLyrics?.(),
      openFlowMusic: () => actionsRef.current?.openFlowMusic?.(),
      uploadAudio: () => actionsRef.current?.uploadAudio?.(),
      refreshAudioVersions: () => actionsRef.current?.refreshAudioVersions?.(),
    });
    return () => set(null);
  }, [active, set]);
}
