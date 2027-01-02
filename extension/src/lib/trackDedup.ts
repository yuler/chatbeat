import type { DetectedAudioTrack } from "./types.ts";

const CLIP_PATH_RE = /\/clips\/([0-9a-f-]{8,})\.(?:m4a|mp3|wav|ogg|aac|flac|webm)$/i;

export function extractTrackIdentity(track: Pick<DetectedAudioTrack, "clipId" | "src" | "key">): string {
  if (track.clipId?.trim()) {
    return `clip:${track.clipId.trim().toLowerCase()}`;
  }
  const src = track.src?.trim() ?? "";
  if (src) {
    try {
      const parsed = new URL(src);
      const match = CLIP_PATH_RE.exec(parsed.pathname);
      if (match) {
        return `clip:${match[1].toLowerCase()}`;
      }
      return `url:${parsed.origin}${parsed.pathname}`;
    } catch {
      return `src:${src}`;
    }
  }
  return `key:${track.key}`;
}

export function buildEpisodeTrackDedupKey(
  projectSlug: string,
  episodeSlug: string,
  track: Pick<DetectedAudioTrack, "clipId" | "src" | "key">,
): string {
  return `${projectSlug.trim()}/${episodeSlug.trim()}::${extractTrackIdentity(track)}`;
}

export class EpisodeTrackDeduplicator {
  private readonly ttlMs: number;
  private readonly inFlight = new Set<string>();
  private readonly uploaded = new Map<string, number>();

  constructor(ttlMs = 60 * 60 * 1000) {
    this.ttlMs = ttlMs;
  }

  private prune(now: number): void {
    for (const [k, ts] of this.uploaded) {
      if (now - ts > this.ttlMs) {
        this.uploaded.delete(k);
      }
    }
  }

  hydrate(entries: Record<string, number>, now = Date.now()): void {
    for (const [k, ts] of Object.entries(entries)) {
      if (typeof ts === "number" && now - ts <= this.ttlMs) {
        this.uploaded.set(k, ts);
      }
    }
    this.prune(now);
  }

  snapshot(now = Date.now()): Record<string, number> {
    this.prune(now);
    return Object.fromEntries(this.uploaded.entries());
  }

  tryClaim(key: string, now = Date.now()): boolean {
    this.prune(now);
    if (this.inFlight.has(key) || this.uploaded.has(key)) {
      return false;
    }
    this.inFlight.add(key);
    return true;
  }

  markUploaded(key: string, now = Date.now()): void {
    this.inFlight.delete(key);
    this.uploaded.set(key, now);
    this.prune(now);
  }

  releaseClaim(key: string): void {
    this.inFlight.delete(key);
  }
}
