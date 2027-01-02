import type { ApiHealthResponse } from "@chatbeat/shared";
import { normalizeBaseUrl, DEFAULT_API_URL } from "./storage.ts";
import type {
  EpisodeAudioStateResponse,
  EpisodeScript,
  MusicPromptConfig,
  ProjectListItem,
  UploadAudioVersionResponse,
} from "./types.ts";

export interface UploadAudioVersionInput {
  projectSlug: string;
  episodeSlug: string;
  bytes: Uint8Array;
  filename: string;
  mimeType?: string;
  label?: string;
  style?: string;
  bpm?: number;
  note?: string;
  durationSec?: number;
  activate?: "auto" | "always" | "never";
}

export class ChatBeatClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = normalizeBaseUrl(baseUrl, DEFAULT_API_URL);
  }

  get apiUrl(): string {
    return this.baseUrl;
  }

  private async requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, init);
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const msg =
        (parsed && typeof parsed.error === "string" && parsed.error) ||
        `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return parsed as T;
  }

  async healthInfo(): Promise<ApiHealthResponse> {
    try {
      const data = await this.requestJson<ApiHealthResponse>("/api/health");
      return {
        ok: Boolean(data?.ok),
        version: typeof data?.version === "string" ? data.version : undefined,
        versionInfo: data?.versionInfo,
      };
    } catch {
      return { ok: false };
    }
  }

  async health(): Promise<boolean> {
    const res = await this.healthInfo();
    return res.ok;
  }

  async listProjects(): Promise<ProjectListItem[]> {
    const data = await this.requestJson<{ projects: ProjectListItem[] }>("/api/projects");
    return Array.isArray(data?.projects) ? data.projects : [];
  }

  async getScript(projectSlug: string, episodeSlug: string): Promise<EpisodeScript> {
    return this.requestJson<EpisodeScript>(
      `/api/projects/${encodeURIComponent(projectSlug)}/episodes/${encodeURIComponent(episodeSlug)}/script`,
    );
  }

  async getAudioVersions(
    projectSlug: string,
    episodeSlug: string,
  ): Promise<EpisodeAudioStateResponse> {
    return this.requestJson<EpisodeAudioStateResponse>(
      `/api/projects/${encodeURIComponent(projectSlug)}/episodes/${encodeURIComponent(episodeSlug)}/audio-versions`,
    );
  }

  async patchMusicPrompt(
    projectSlug: string,
    episodeSlug: string,
    musicPrompt: MusicPromptConfig,
  ): Promise<{ ok: boolean; musicPrompt: MusicPromptConfig }> {
    return this.requestJson<{ ok: boolean; musicPrompt: MusicPromptConfig }>(
      `/api/projects/${encodeURIComponent(projectSlug)}/episodes/${encodeURIComponent(episodeSlug)}/music-prompt`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(musicPrompt),
      },
    );
  }

  async uploadAudioVersion(input: UploadAudioVersionInput): Promise<UploadAudioVersionResponse> {
    const params = new URLSearchParams();
    params.set("filename", input.filename || "gemini-music.mp3");
    params.set("activate", input.activate ?? "auto");
    if (input.label) params.set("label", input.label);
    if (input.style) params.set("style", input.style);
    if (typeof input.bpm === "number" && input.bpm > 0) params.set("bpm", String(Math.round(input.bpm)));
    if (input.note) params.set("note", input.note);
    if (typeof input.durationSec === "number" && input.durationSec > 0) {
      params.set("durationSec", String(Math.round(input.durationSec * 10) / 10));
    }

    const body = new Blob([input.bytes.slice()], {
      type: input.mimeType || "audio/mpeg",
    });

    return this.requestJson<UploadAudioVersionResponse>(
      `/api/projects/${encodeURIComponent(input.projectSlug)}/episodes/${encodeURIComponent(input.episodeSlug)}/audio-versions?${params.toString()}`,
      {
        method: "POST",
        headers: {
          "Content-Type": input.mimeType || "audio/mpeg",
        },
        body,
      },
    );
  }
}
