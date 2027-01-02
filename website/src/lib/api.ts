import type {
  ApiHealthResponse,
  CharacterWithUsage,
  EpisodeScript,
  EpisodeSummary,
  MemeAsset,
  MemeSearchResultItem,
  MemeSearchSource,
  MessageMood,
  MusicPromptConfig,
  ProjectWithEpisodes,
  ThemeMode,
} from "@chatbeat/shared";

export interface RenderJobStatus {
  id: string;
  projectSlug: string;
  episodeSlug: string;
  status: "queued" | "running" | "done" | "error" | "cancelled";
  stage:
    | "queued"
    | "preparing"
    | "bundling"
    | "rendering"
    | "encoding"
    | "muxing"
    | "done";
  queuePosition?: number;
  progress: number;
  message: string;
  outputRelativePath: string;
  downloadUrl?: string;
  error?: string;
  renderedFrames?: number;
  totalFrames?: number;
  renderFps?: number;
  elapsedMs?: number;
  etaMs?: number;
  bundleCacheHit?: boolean;
  browserReused?: boolean;
  encoder?: string;
  concurrency?: number;
  bundleMs?: number;
  initMs?: number;
  renderMs?: number;
  muxMs?: number;
  totalMs?: number;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export const api = {
  async health(): Promise<ApiHealthResponse> {
    const res = await fetch("/api/health");
    return parseJson<ApiHealthResponse>(res);
  },

  projects: {
    async list(): Promise<ProjectWithEpisodes[]> {
      const res = await fetch("/api/projects");
      const data = await parseJson<{ projects: ProjectWithEpisodes[] }>(res);
      return data.projects;
    },

    async create(input: {
      name: string;
      slug?: string;
      description?: string;
    }): Promise<ProjectWithEpisodes> {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await parseJson<{ project: ProjectWithEpisodes }>(res);
      return data.project;
    },

    async update(
      projectSlug: string,
      patch: { name?: string; description?: string; wechatTheme?: ThemeMode },
    ): Promise<ProjectWithEpisodes> {
      const res = await fetch(`/api/projects/${projectSlug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await parseJson<{ project: ProjectWithEpisodes }>(res);
      return data.project;
    },

    async delete(projectSlug: string): Promise<void> {
      const res = await fetch(`/api/projects/${projectSlug}`, {
        method: "DELETE",
      });
      await parseJson<{ ok: boolean }>(res);
    },

    async setCharacters(
      projectSlug: string,
      characterIds: string[],
    ): Promise<ProjectWithEpisodes> {
      const res = await fetch(`/api/projects/${projectSlug}/characters`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterIds }),
      });
      const data = await parseJson<{ project: ProjectWithEpisodes }>(res);
      return data.project;
    },
  },

  characters: {
    async list(): Promise<CharacterWithUsage[]> {
      const res = await fetch("/api/characters");
      const data = await parseJson<{ characters: CharacterWithUsage[] }>(res);
      return data.characters;
    },

    async listForProject(projectSlug: string): Promise<CharacterWithUsage[]> {
      const res = await fetch(`/api/projects/${projectSlug}/characters`);
      const data = await parseJson<{ characters: CharacterWithUsage[] }>(res);
      return data.characters;
    },

    async create(input: {
      nickname: string;
      id?: string;
      bio?: string;
      avatarColor?: string;
      avatarText?: string;
      isSelf?: boolean;
      linkToProjectSlug?: string;
    }): Promise<CharacterWithUsage> {
      const res = await fetch("/api/characters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await parseJson<{ character: CharacterWithUsage }>(res);
      return data.character;
    },

    async update(
      characterId: string,
      patch: {
        nickname?: string;
        bio?: string;
        avatarColor?: string;
        avatarText?: string;
        isSelf?: boolean;
        clearAvatar?: boolean;
      },
    ): Promise<CharacterWithUsage> {
      const res = await fetch(`/api/characters/${characterId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await parseJson<{ character: CharacterWithUsage }>(res);
      return data.character;
    },

    async uploadAvatar(
      characterId: string,
      dataUrl: string,
    ): Promise<CharacterWithUsage> {
      const res = await fetch(`/api/characters/${characterId}/avatar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl }),
      });
      const data = await parseJson<{ character: CharacterWithUsage }>(res);
      return data.character;
    },

    async delete(characterId: string): Promise<{
      ok: boolean;
      detachedEpisodes: string[];
      detachedProjects: string[];
    }> {
      const res = await fetch(`/api/characters/${characterId}`, {
        method: "DELETE",
      });
      return parseJson<{
        ok: boolean;
        detachedEpisodes: string[];
        detachedProjects: string[];
      }>(res);
    },
  },

  episodes: {
    async getScript(
      projectSlug: string,
      episodeSlug: string,
    ): Promise<EpisodeScript> {
      const res = await fetch(
        `/api/projects/${projectSlug}/episodes/${episodeSlug}/script`,
      );
      if (!res.ok) {
        throw new Error(`加载剧集失败 (HTTP ${res.status})`);
      }
      return (await res.json()) as EpisodeScript;
    },

    async create(
      projectSlug: string,
      input: {
        title: string;
        slug?: string;
        theme?: ThemeMode;
        cloneFrom?: { projectSlug: string; episodeSlug: string } | null;
      },
    ): Promise<{ episode: EpisodeSummary; script: EpisodeScript }> {
      const res = await fetch(`/api/projects/${projectSlug}/episodes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      return parseJson<{ episode: EpisodeSummary; script: EpisodeScript }>(res);
    },

    async rename(
      projectSlug: string,
      episodeSlug: string,
      title: string,
    ): Promise<EpisodeSummary> {
      const res = await fetch(
        `/api/projects/${projectSlug}/episodes/${episodeSlug}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title }),
        },
      );
      const data = await parseJson<{ episode: EpisodeSummary }>(res);
      return data.episode;
    },

    async delete(projectSlug: string, episodeSlug: string): Promise<void> {
      const res = await fetch(
        `/api/projects/${projectSlug}/episodes/${episodeSlug}`,
        {
          method: "DELETE",
        },
      );
      await parseJson<{ ok: boolean }>(res);
    },

    async saveScript(
      projectSlug: string,
      episodeSlug: string,
      script: EpisodeScript,
    ): Promise<{ ok: boolean; episode?: EpisodeSummary }> {
      const res = await fetch(
        `/api/projects/${projectSlug}/episodes/${episodeSlug}/script`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(script),
        },
      );
      return parseJson<{ ok: boolean; episode?: EpisodeSummary }>(res);
    },

    async patchMusicPrompt(
      projectSlug: string,
      episodeSlug: string,
      musicPrompt: MusicPromptConfig,
    ): Promise<{ ok: boolean; musicPrompt: MusicPromptConfig }> {
      const res = await fetch(
        `/api/projects/${projectSlug}/episodes/${episodeSlug}/music-prompt`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(musicPrompt),
        },
      );
      return parseJson<{ ok: boolean; musicPrompt: MusicPromptConfig }>(res);
    },

    async getAudioVersions(
      projectSlug: string,
      episodeSlug: string,
    ): Promise<{
      audio: string;
      activeAudioVersionId: string;
      audioVersions: import("@chatbeat/shared").AudioVersion[];
    }> {
      const res = await fetch(
        `/api/projects/${projectSlug}/episodes/${episodeSlug}/audio-versions`,
      );
      return parseJson<{
        audio: string;
        activeAudioVersionId: string;
        audioVersions: import("@chatbeat/shared").AudioVersion[];
      }>(res);
    },

    async uploadAudio(
      projectSlug: string,
      episodeSlug: string,
      file: File,
      version: number,
    ): Promise<{ src: string; filename: string; size: number }> {
      const params = new URLSearchParams({
        filename: file.name || `music-v${version}.mp3`,
        version: String(version),
      });
      const res = await fetch(
        `/api/projects/${projectSlug}/episodes/${episodeSlug}/audio?${params.toString()}`,
        {
          method: "POST",
          headers: {
            "Content-Type": file.type || "application/octet-stream",
          },
          body: file,
        },
      );
      return parseJson<{ src: string; filename: string; size: number }>(res);
    },

    async deleteAudio(
      projectSlug: string,
      episodeSlug: string,
      src: string,
    ): Promise<void> {
      const res = await fetch(
        `/api/projects/${projectSlug}/episodes/${episodeSlug}/audio`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ src }),
        },
      );
      await parseJson<{ ok: boolean }>(res);
    },

    async startRender(
      projectSlug: string,
      episodeSlug: string,
    ): Promise<RenderJobStatus> {
      const res = await fetch(
        `/api/projects/${projectSlug}/episodes/${episodeSlug}/render`,
        {
          method: "POST",
        },
      );
      const data = await parseJson<{ job: RenderJobStatus }>(res);
      return data.job;
    },

    async getRenderJob(jobId: string): Promise<RenderJobStatus> {
      const res = await fetch(`/api/render-jobs/${jobId}`);
      const data = await parseJson<{ job: RenderJobStatus }>(res);
      return data.job;
    },

    async cancelRenderJob(jobId: string): Promise<RenderJobStatus> {
      const res = await fetch(`/api/render-jobs/${jobId}`, {
        method: "DELETE",
      });
      const data = await parseJson<{ job: RenderJobStatus }>(res);
      return data.job;
    },
  },

  memes: {
    async list(): Promise<MemeAsset[]> {
      const res = await fetch("/api/memes");
      const data = await parseJson<{ memes: MemeAsset[] }>(res);
      return data.memes;
    },

    async upload(input: {
      name: string;
      mood: MessageMood;
      tags?: string[];
      dataUrl: string;
    }): Promise<MemeAsset> {
      const res = await fetch("/api/memes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await parseJson<{ meme: MemeAsset }>(res);
      return data.meme;
    },

    async update(
      memeId: string,
      patch: { name?: string; mood?: MessageMood; tags?: string[] },
    ): Promise<MemeAsset> {
      const res = await fetch(`/api/memes/${memeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await parseJson<{ meme: MemeAsset }>(res);
      return data.meme;
    },

    async delete(memeId: string): Promise<void> {
      const res = await fetch(`/api/memes/${memeId}`, {
        method: "DELETE",
      });
      await parseJson<{ ok: boolean }>(res);
    },

    async search(
      query: string,
      source: MemeSearchSource = "fabiaoqing",
      page = 1,
    ): Promise<{
      source: MemeSearchSource;
      fallbackUsed: boolean;
      items: MemeSearchResultItem[];
    }> {
      const params = new URLSearchParams({
        q: query,
        source,
        page: String(page),
      });
      const res = await fetch(`/api/memes/search?${params.toString()}`);
      return parseJson<{
        source: MemeSearchSource;
        fallbackUsed: boolean;
        items: MemeSearchResultItem[];
      }>(res);
    },

    async importUrl(input: {
      url: string;
      name: string;
      mood: MessageMood;
      tags?: string[];
    }): Promise<MemeAsset> {
      const res = await fetch("/api/memes/import-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await parseJson<{ meme: MemeAsset }>(res);
      return data.meme;
    },

    proxyImageUrl(url: string): string {
      return `/api/memes/proxy?url=${encodeURIComponent(url)}`;
    },
  },
};
