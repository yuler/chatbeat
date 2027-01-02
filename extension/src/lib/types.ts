import type {
  AudioVersion,
  EpisodeScript,
  FlowMusicBatchJobItem,
  FlowMusicJobStatusEvent,
  MusicPromptConfig,
} from "@chatbeat/shared";

export interface EpisodeSummaryItem {
  projectSlug: string;
  slug: string;
  title: string;
  theme: "light" | "dark";
  durationSec: number;
  sceneCount: number;
  hasVideo?: boolean;
  updatedAt?: string;
}

export interface ProjectListItem {
  slug: string;
  name: string;
  description?: string;
  episodes: EpisodeSummaryItem[];
}

export interface EpisodeAudioStateResponse {
  ok: boolean;
  audio: string;
  activeAudioVersionId: string;
  audioVersions: AudioVersion[];
}

export interface UploadAudioVersionResponse {
  ok: boolean;
  audioVersion: AudioVersion;
  activated: boolean;
  size: number;
  audio?: string;
  activeAudioVersionId?: string;
  audioVersions?: AudioVersion[];
}

export interface ExtensionPrefs {
  apiUrl: string;
  webUrl: string;
  selectedProjectSlug: string;
  selectedEpisodeSlug: string;
  batchCount: number;
  autoNewChat: boolean;
}

export interface FlowMusicSelectorHealth {
  ok: boolean;
  isFlowMusicPage: boolean;
  editorFound: boolean;
  composerAreaFound: boolean;
  chatUrl: string;
  warnings: string[];
}

export interface ResponseTurnSnapshot {
  turnCount: number;
  lastTurnKey: string;
  url?: string;
  songIds?: string[];
}

export interface DetectedAudioTrack {
  /** Deduplication key (canonicalized song:<clipId> or URL/element signature) */
  key: string;
  /** Flow Music clip UUID extracted from div#song-<uuid> when detected from a chat card */
  clipId?: string;
  /** Where this track was discovered */
  source?: "song-card" | "audio-element" | "media-link" | "download-button";
  /** Direct URL if available (https://, blob:, data:) */
  src: string;
  /** Suggested filename */
  filename: string;
  /** MIME type if known */
  mimeType: string;
  /** Duration in seconds if readable from song card or HTMLAudioElement */
  durationSec?: number;
  /** Whether the track comes from a download button without direct audio src */
  requiresDownloadClick?: boolean;
  /** Index of the card / download button in the turn for fallback click */
  downloadButtonIndex?: number;
  /** Human-readable title/label scraped near the player */
  title?: string;
}

export interface FetchedAudioPayload {
  base64: string;
  mimeType: string;
  filename: string;
  size: number;
}

export interface WaitForAudioResult {
  ok: boolean;
  tracks: DetectedAudioTrack[];
  chatUrl: string;
  error?: string;
  aborted?: boolean;
}

export type ContentMessage =
  | { type: "HEALTH_CHECK" }
  | { type: "START_NEW_CHAT" }
  | { type: "INJECT_COMPOSER"; text: string; waitForSendReadyMs?: number }
  | { type: "SUBMIT_COMPOSER"; verifyTimeoutMs?: number }
  | { type: "SCAN_AUDIO_TRACKS"; mode?: "latest-group" | "all" }
  | {
      type: "WAIT_FOR_NEW_AUDIO";
      baselineKeys: string[];
      baselineTurn: ResponseTurnSnapshot;
      timeoutMs?: number;
      settleMs?: number;
    }
  | { type: "ABORT_WAIT_AUDIO" }
  | { type: "FETCH_AUDIO_AS_BASE64"; src: string; filename?: string }
  | { type: "RESOLVE_SONG_TRACK_SRC"; clipId: string }
  | { type: "RENAME_SESSION"; title: string }
  | { type: "TRIGGER_AUDIO_DOWNLOAD"; downloadButtonIndex: number };

export type BackgroundHandoffMessage =
  | {
      type: "HANDOFF_LOAD_EPISODE";
      projectSlug: string;
      episodeSlug: string;
      jobId?: string;
      apiUrl?: string;
      webUrl?: string;
    }
  | {
      type: "HANDOFF_UPLOAD_TRACK";
      projectSlug: string;
      episodeSlug: string;
      jobId?: string;
      apiUrl?: string;
      track: DetectedAudioTrack;
      base64?: string;
      mimeType?: string;
      filename?: string;
      styleName?: string;
      styleShortName?: string;
      bpm?: number;
      chatUrl?: string;
    }
  | {
      type: "HANDOFF_OPEN_STUDIO";
      projectSlug: string;
      episodeSlug: string;
      webUrl?: string;
    }
  | {
      type: "HANDOFF_CLOSE_SELF_TAB";
    }
  | {
      type: "HANDOFF_REPORT_JOB_STATUS";
      event: FlowMusicJobStatusEvent;
    }
  | {
      type: "STUDIO_PING";
    }
  | {
      type: "STUDIO_LAUNCH_JOBS";
      jobs: FlowMusicBatchJobItem[];
      staggerMs?: number;
    }
  | {
      type: "STUDIO_FOCUS_TAB";
      tabId: number;
    };

export type HandoffLoadEpisodeResponse =
  | {
      ok: true;
      title: string;
      promptText: string;
      styleName: string;
      styleShortName: string;
      bpm?: number;
      webUrl: string;
      apiUrl: string;
      autoClose?: boolean;
    }
  | {
      ok: false;
      error: string;
    };

export type HandoffUploadTrackResponse =
  | {
      ok: true;
      audioVersion: AudioVersion;
      activated: boolean;
    }
  | {
      ok: false;
      error: string;
      needsContentFetch?: boolean;
      skippedDuplicate?: boolean;
    };

export type BatchPauseDecision = "retry" | "skip" | "abort";

export interface BatchStepProgress {
  phase:
    | "idle"
    | "new-chat"
    | "inject"
    | "submit"
    | "waiting"
    | "uploading"
    | "paused"
    | "done"
    | "aborted";
  currentRound: number;
  totalRounds: number;
  uploadedCount: number;
  message: string;
  error?: string;
}

export type { AudioVersion, EpisodeScript, MusicPromptConfig };
