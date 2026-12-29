import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import type {
  Character,
  CharacterWithUsage,
  EpisodeScript,
  EpisodeSummary,
  Participant,
  ProjectMeta,
  ProjectWithEpisodes,
  ThemeMode,
} from "@chatbeat/shared";

const STORAGE_DIR = path.resolve(__dirname, "../storage");
const PROJECTS_DIR = path.join(STORAGE_DIR, "projects");
const CHARACTERS_DIR = path.join(STORAGE_DIR, "characters");
const CHARACTERS_FILE = path.join(CHARACTERS_DIR, "characters.json");
const CHARACTER_AVATARS_DIR = path.join(CHARACTERS_DIR, "avatars");
const SLUG_RE = /^[a-z0-9][a-z0-9_-]*$/;

interface RenderJob {
  id: string;
  projectSlug: string;
  episodeSlug: string;
  status: "running" | "done" | "error" | "cancelled";
  stage: "preparing" | "bundling" | "rendering" | "encoding" | "done";
  progress: number;
  message: string;
  outputRelativePath: string;
  downloadUrl?: string;
  error?: string;
  proc?: ChildProcess;
  propsPath: string;
}

const renderJobs = new Map<string, RenderJob>();

function serializeRenderJob(job: RenderJob) {
  return {
    id: job.id,
    projectSlug: job.projectSlug,
    episodeSlug: job.episodeSlug,
    status: job.status,
    stage: job.stage,
    progress: job.progress,
    message: job.message,
    outputRelativePath: job.outputRelativePath,
    downloadUrl: job.downloadUrl,
    error: job.error,
  };
}

function parseRemotionOutput(job: RenderJob, chunk: string) {
  const lines = chunk
    .split(/\r|\n/)
    .map((l) => l.replace(/\x1b\[[0-9;]*m/g, "").trim())
    .filter(Boolean);

  for (const line of lines) {
    if (/bundl/i.test(line)) {
      job.stage = "bundling";
      const pctMatch = line.match(/(\d{1,3})%/);
      if (pctMatch) {
        const pct = Math.min(100, Number(pctMatch[1]));
        job.progress = Math.max(job.progress, Math.round(pct * 0.2));
      } else {
        job.progress = Math.max(job.progress, 8);
      }
      job.message = "正在打包 Remotion 工程...";
      continue;
    }

    const frameMatch = line.match(/(\d+)\s*\/\s*(\d+)/);
    if (frameMatch && /render/i.test(line)) {
      const done = Number(frameMatch[1]);
      const total = Math.max(1, Number(frameMatch[2]));
      job.stage = "rendering";
      job.progress = Math.max(
        job.progress,
        Math.min(90, 20 + Math.round((done / total) * 70)),
      );
      job.message = `正在渲染帧 ${done} / ${total}`;
      continue;
    }

    if (/stitch|encod|mux/i.test(line)) {
      job.stage = "encoding";
      const pctMatch = line.match(/(\d{1,3})%/);
      if (pctMatch) {
        const pct = Math.min(100, Number(pctMatch[1]));
        job.progress = Math.max(job.progress, 90 + Math.round(pct * 0.08));
      } else {
        job.progress = Math.max(job.progress, 92);
      }
      job.message = "正在合成 MP4 视频...";
      continue;
    }

    const genericPct = line.match(/(\d{1,3})%/);
    if (genericPct && job.stage === "rendering") {
      const pct = Math.min(100, Number(genericPct[1]));
      job.progress = Math.max(
        job.progress,
        Math.min(90, 20 + Math.round(pct * 0.7)),
      );
    }
  }
}

function slugify(input: string, fallback = "item"): string {
  const ascii = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ascii || fallback;
}

const AVATAR_MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
};

const AUDIO_MIME_TO_EXT: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
  "audio/webm": "webm",
};

const ALLOWED_AUDIO_EXTS = new Set([
  "mp3",
  "wav",
  "m4a",
  "aac",
  "ogg",
  "flac",
  "webm",
]);

const MAX_AUDIO_BYTES = 100 * 1024 * 1024; // 100 MB

function readBinaryBody(
  req: IncomingMessage,
  maxBytes: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let rejected = false;
    req.on("data", (chunk: Buffer) => {
      if (rejected) return;
      total += chunk.byteLength;
      if (total > maxBytes) {
        rejected = true;
        reject(new Error(`音频文件过大，不能超过 ${Math.round(maxBytes / 1024 / 1024)}MB`));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!rejected) resolve(Buffer.concat(chunks));
    });
    req.on("error", (err) => {
      if (!rejected) reject(err);
    });
  });
}

const DEFAULT_AVATAR_COLORS = [
  "#07C160",
  "#4A90E2",
  "#E5534B",
  "#D97706",
  "#7C3AED",
  "#0891B2",
  "#DB2777",
  "#27272A",
];

function createStarterEpisodeScript(
  slug: string,
  title: string,
  theme: ThemeMode = "light",
  projectCharacters: Character[] = [],
): EpisodeScript {
  const participants: Record<string, Participant> = {};
  let selfParticipantId = "me";
  let otherParticipantId = "other";
  let otherName = "对方";

  if (projectCharacters.length > 0) {
    const selfChar = projectCharacters.find((c) => c.isSelf);
    const otherChar = projectCharacters.find((c) => c.id !== selfChar?.id);

    for (const ch of projectCharacters) {
      participants[ch.id] = {
        id: ch.id,
        characterId: ch.id,
        name: ch.nickname,
        avatarColor: ch.avatarColor,
        avatarText: ch.avatarText,
        isSelf: ch.id === selfChar?.id,
      };
    }

    if (selfChar) {
      selfParticipantId = selfChar.id;
    } else {
      participants.me = {
        id: "me",
        name: "我",
        avatarColor: "#07C160",
        avatarText: "我",
        isSelf: true,
      };
      selfParticipantId = "me";
    }

    if (otherChar) {
      otherParticipantId = otherChar.id;
      otherName = otherChar.nickname;
    } else {
      participants.other = {
        id: "other",
        name: "对方",
        avatarColor: "#27272A",
        avatarText: "Ta",
      };
      otherParticipantId = "other";
      otherName = "对方";
    }
  } else {
    participants.me = {
      id: "me",
      name: "我",
      avatarColor: "#07C160",
      avatarText: "我",
      isSelf: true,
    };
    participants.other = {
      id: "other",
      name: "对方",
      avatarColor: "#27272A",
      avatarText: "Ta",
    };
  }

  return {
    slug,
    title,
    theme,
    fps: 30,
    width: 1080,
    height: 1920,
    durationSec: 12,
    soundEffects: true,
    participants,
    scenes: [
      {
        id: "scene-1",
        title: otherName,
        unreadCount: 1,
        statusTime: "21:30",
        battery: 82,
        startTime: 0,
        transition: "none",
        typingSpans: [
          {
            id: "typing-1",
            startTime: 0.3,
            endTime: 1.2,
            label: "对方正在输入...",
          },
        ],
        messages: [
          {
            id: "m1",
            type: "time-divider",
            time: 0.1,
            text: "21:30",
          },
          {
            id: "m2",
            type: "text",
            senderId: otherParticipantId,
            time: 1.3,
            text: "在吗？有个事想跟你说",
          },
          {
            id: "m3",
            type: "text",
            senderId: selfParticipantId,
            time: 3.5,
            text: "在的，怎么啦？",
          },
        ],
      },
    ],
    lyrics: [
      {
        id: "l1",
        startTime: 1.3,
        endTime: 3.4,
        text: "每次收到「在吗」心跳就漏一拍",
        intensity: "normal",
      },
      {
        id: "l2",
        startTime: 3.5,
        endTime: 6.5,
        text: "表面波澜不惊，内心已经写完三套预案",
        intensity: "chorus",
      },
    ],
  };
}

function readGlobalCharacters(): Character[] {
  if (!fs.existsSync(CHARACTERS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(CHARACTERS_FILE, "utf-8"));
    return Array.isArray(parsed) ? (parsed as Character[]) : [];
  } catch {
    return [];
  }
}

function writeGlobalCharacters(characters: Character[]) {
  fs.mkdirSync(CHARACTERS_DIR, { recursive: true });
  fs.writeFileSync(
    CHARACTERS_FILE,
    `${JSON.stringify(characters, null, 2)}\n`,
    "utf-8",
  );
}

function readProjectMetaFile(projectSlug: string): ProjectMeta | null {
  const projectDir = path.join(PROJECTS_DIR, projectSlug);
  if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory()) {
    return null;
  }
  const metaPath = path.join(projectDir, "project.json");
  if (fs.existsSync(metaPath)) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(metaPath, "utf-8"),
      ) as Partial<ProjectMeta>;
      const stat = fs.statSync(metaPath);
      return {
        slug: projectSlug,
        name: parsed.name || projectSlug,
        description: parsed.description ?? "",
        wechatTheme: parsed.wechatTheme === "dark" ? "dark" : "light",
        characterIds: Array.isArray(parsed.characterIds)
          ? parsed.characterIds.filter((id): id is string => typeof id === "string")
          : [],
        createdAt: parsed.createdAt || stat.birthtime.toISOString(),
        updatedAt: parsed.updatedAt || stat.mtime.toISOString(),
      };
    } catch {
      // fallback below
    }
  }
  const stat = fs.statSync(projectDir);
  return {
    slug: projectSlug,
    name: projectSlug,
    description: "",
    wechatTheme: "light",
    characterIds: [],
    createdAt: stat.birthtime.toISOString(),
    updatedAt: stat.mtime.toISOString(),
  };
}

function writeProjectMetaFile(projectSlug: string, meta: ProjectMeta) {
  const projectDir = path.join(PROJECTS_DIR, projectSlug);
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(
    path.join(projectDir, "project.json"),
    `${JSON.stringify(meta, null, 2)}\n`,
    "utf-8",
  );
}

function readProjectLinkedCharacters(projectSlug: string): Character[] {
  const meta = readProjectMetaFile(projectSlug);
  if (!meta?.characterIds || meta.characterIds.length === 0) return [];
  const all = readGlobalCharacters();
  const byId = new Map(all.map((c) => [c.id, c]));
  const result: Character[] = [];
  for (const id of meta.characterIds) {
    const ch = byId.get(id);
    if (ch) result.push(ch);
  }
  return result;
}

function computeGlobalCharacterUsage(): {
  projects: Map<string, string[]>;
  episodes: Map<string, string[]>;
} {
  const projectsMap = new Map<string, string[]>();
  const episodesMap = new Map<string, string[]>();
  if (!fs.existsSync(PROJECTS_DIR)) {
    return { projects: projectsMap, episodes: episodesMap };
  }

  for (const projEntry of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
    if (!projEntry.isDirectory()) continue;
    const projectSlug = projEntry.name;

    const meta = readProjectMetaFile(projectSlug);
    if (meta?.characterIds) {
      for (const cid of new Set(meta.characterIds)) {
        const list = projectsMap.get(cid) ?? [];
        list.push(projectSlug);
        projectsMap.set(cid, list);
      }
    }

    const episodesDir = path.join(PROJECTS_DIR, projectSlug, "episodes");
    if (!fs.existsSync(episodesDir)) continue;

    for (const epEntry of fs.readdirSync(episodesDir, { withFileTypes: true })) {
      if (!epEntry.isDirectory()) continue;
      const scriptPath = path.join(episodesDir, epEntry.name, "script.json");
      if (!fs.existsSync(scriptPath)) continue;
      try {
        const script = JSON.parse(
          fs.readFileSync(scriptPath, "utf-8"),
        ) as EpisodeScript;
        const seenInEp = new Set<string>();
        for (const p of Object.values(script.participants ?? {})) {
          if (p.characterId && !seenInEp.has(p.characterId)) {
            seenInEp.add(p.characterId);
            const list = episodesMap.get(p.characterId) ?? [];
            list.push(`${projectSlug}/${epEntry.name}`);
            episodesMap.set(p.characterId, list);
          }
        }
      } catch {
        // ignore malformed script
      }
    }
  }

  return { projects: projectsMap, episodes: episodesMap };
}

function readGlobalCharactersWithUsage(): CharacterWithUsage[] {
  const chars = readGlobalCharacters();
  const usage = computeGlobalCharacterUsage();
  return chars.map((ch) => ({
    ...ch,
    usedInProjects: usage.projects.get(ch.id) ?? [],
    usedInEpisodes: usage.episodes.get(ch.id) ?? [],
  }));
}

function uniqueCharacterId(existing: Character[], base: string): string {
  const taken = new Set(existing.map((c) => c.id));
  const clean = slugify(base, "char");
  if (!taken.has(clean)) return clean;
  let i = 2;
  while (taken.has(`${clean}-${i}`)) {
    i += 1;
  }
  return `${clean}-${i}`;
}

function removeGlobalCharacterAvatarFiles(characterId: string) {
  if (!fs.existsSync(CHARACTER_AVATARS_DIR)) return;
  for (const entry of fs.readdirSync(CHARACTER_AVATARS_DIR)) {
    if (entry.startsWith(`${characterId}.`)) {
      fs.rmSync(path.join(CHARACTER_AVATARS_DIR, entry), { force: true });
    }
  }
}

function detachCharacterGlobally(character: Character): {
  detachedEpisodes: string[];
  detachedProjects: string[];
} {
  const detachedEpisodes: string[] = [];
  const detachedProjects: string[] = [];
  if (!fs.existsSync(PROJECTS_DIR)) {
    return { detachedEpisodes, detachedProjects };
  }

  const globalAvatarAbs = character.avatar
    ? path.join(CHARACTERS_DIR, character.avatar)
    : null;
  const hasGlobalAvatarFile = Boolean(
    globalAvatarAbs && fs.existsSync(globalAvatarAbs),
  );

  for (const projEntry of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
    if (!projEntry.isDirectory()) continue;
    const projectSlug = projEntry.name;

    // Unlink from project.json
    const meta = readProjectMetaFile(projectSlug);
    if (meta?.characterIds?.includes(character.id)) {
      meta.characterIds = meta.characterIds.filter((id) => id !== character.id);
      meta.updatedAt = new Date().toISOString();
      writeProjectMetaFile(projectSlug, meta);
      detachedProjects.push(projectSlug);
    }

    // Detach from all episodes in this project
    const episodesDir = path.join(PROJECTS_DIR, projectSlug, "episodes");
    if (!fs.existsSync(episodesDir)) continue;

    for (const epEntry of fs.readdirSync(episodesDir, { withFileTypes: true })) {
      if (!epEntry.isDirectory()) continue;
      const episodeDir = path.join(episodesDir, epEntry.name);
      const scriptPath = path.join(episodeDir, "script.json");
      if (!fs.existsSync(scriptPath)) continue;

      try {
        const script = JSON.parse(
          fs.readFileSync(scriptPath, "utf-8"),
        ) as EpisodeScript;
        let modified = false;

        for (const participant of Object.values(script.participants ?? {})) {
          if (participant.characterId !== character.id) continue;
          modified = true;

          const effectiveName =
            participant.nameOverride?.trim() ||
            character.nickname ||
            participant.name;
          participant.name = effectiveName;
          delete participant.characterId;
          delete participant.nameOverride;
          participant.avatarColor =
            character.avatarColor ?? participant.avatarColor;
          participant.avatarText =
            character.avatarText ?? participant.avatarText;
          participant.isSelf =
            participant.isSelf !== undefined
              ? participant.isSelf
              : character.isSelf;

          if (!participant.avatar && hasGlobalAvatarFile && globalAvatarAbs) {
            const ext = path.extname(globalAvatarAbs) || ".png";
            const epAssetsDir = path.join(episodeDir, "assets");
            fs.mkdirSync(epAssetsDir, { recursive: true });
            const destName = `avatar-${character.id}${ext}`;
            fs.copyFileSync(globalAvatarAbs, path.join(epAssetsDir, destName));
            participant.avatar = `assets/${destName}`;
          }
        }

        if (modified) {
          fs.writeFileSync(
            scriptPath,
            `${JSON.stringify(script, null, 2)}\n`,
            "utf-8",
          );
          detachedEpisodes.push(`${projectSlug}/${epEntry.name}`);
        }
      } catch {
        // ignore malformed script
      }
    }
  }

  return { detachedEpisodes, detachedProjects };
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      try {
        resolve(body ? (JSON.parse(body) as T) : ({} as T));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function readEpisodeSummary(
  projectSlug: string,
  episodeSlug: string,
): EpisodeSummary | null {
  const scriptPath = path.join(
    PROJECTS_DIR,
    projectSlug,
    "episodes",
    episodeSlug,
    "script.json",
  );
  if (!fs.existsSync(scriptPath)) return null;
  try {
    const raw = fs.readFileSync(scriptPath, "utf-8");
    const script = JSON.parse(raw) as EpisodeScript;
    const stat = fs.statSync(scriptPath);
    return {
      slug: episodeSlug,
      title: script.title || episodeSlug,
      theme: script.theme === "dark" ? "dark" : "light",
      durationSec: Number(script.durationSec) || 0,
      sceneCount: Array.isArray(script.scenes) ? script.scenes.length : 0,
      updatedAt: stat.mtime.toISOString(),
    };
  } catch {
    return null;
  }
}

function readProject(projectSlug: string): ProjectWithEpisodes | null {
  const meta = readProjectMetaFile(projectSlug);
  if (!meta) return null;

  const projectDir = path.join(PROJECTS_DIR, projectSlug);
  const episodesDir = path.join(projectDir, "episodes");
  const episodes: EpisodeSummary[] = [];
  if (fs.existsSync(episodesDir)) {
    for (const entry of fs.readdirSync(episodesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const summary = readEpisodeSummary(projectSlug, entry.name);
      if (summary) episodes.push(summary);
    }
  }

  episodes.sort((a, b) => a.slug.localeCompare(b.slug));
  const validGlobalIds = new Set(readGlobalCharacters().map((c) => c.id));
  const characterIds = (meta.characterIds ?? []).filter((id) =>
    validGlobalIds.has(id),
  );
  return {
    ...meta,
    characterIds,
    episodes,
    characterCount: characterIds.length,
  };
}

function listProjects(): ProjectWithEpisodes[] {
  if (!fs.existsSync(PROJECTS_DIR)) return [];
  const projects: ProjectWithEpisodes[] = [];
  for (const entry of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const proj = readProject(entry.name);
    if (proj) projects.push(proj);
  }
  projects.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return projects;
}

function uniqueSlug(parentDir: string, base: string): string {
  const clean = slugify(base, "item");
  if (!fs.existsSync(path.join(parentDir, clean))) return clean;
  let i = 2;
  while (fs.existsSync(path.join(parentDir, `${clean}-${i}`))) {
    i += 1;
  }
  return `${clean}-${i}`;
}

function storageApiPlugin(): Plugin {
  return {
    name: "chatbeat-storage-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url ?? "";
        const url = rawUrl.split("?")[0];
        const method = req.method ?? "GET";

        if (!url.startsWith("/api/")) {
          next();
          return;
        }

        try {
          // GET /api/projects
          if (method === "GET" && url === "/api/projects") {
            sendJson(res, 200, { projects: listProjects() });
            return;
          }

          // POST /api/projects
          if (method === "POST" && url === "/api/projects") {
            const body = await readJsonBody<{
              name?: string;
              slug?: string;
              description?: string;
            }>(req);
            const name = (body.name ?? "").trim();
            if (!name) {
              sendJson(res, 400, { ok: false, error: "项目名称不能为空" });
              return;
            }

            fs.mkdirSync(PROJECTS_DIR, { recursive: true });
            const requestedSlug = body.slug?.trim();
            const projectSlug = requestedSlug
              ? slugify(requestedSlug, "project")
              : uniqueSlug(PROJECTS_DIR, name);

            if (!SLUG_RE.test(projectSlug)) {
              sendJson(res, 400, { ok: false, error: "无效的项目 slug" });
              return;
            }

            const projectDir = path.join(PROJECTS_DIR, projectSlug);
            if (fs.existsSync(projectDir)) {
              sendJson(res, 409, {
                ok: false,
                error: `项目 slug "${projectSlug}" 已存在`,
              });
              return;
            }

            const now = new Date().toISOString();
            const meta: ProjectMeta = {
              slug: projectSlug,
              name,
              description: (body.description ?? "").trim(),
              createdAt: now,
              updatedAt: now,
            };

            fs.mkdirSync(path.join(projectDir, "episodes"), { recursive: true });
            fs.writeFileSync(
              path.join(projectDir, "project.json"),
              `${JSON.stringify(meta, null, 2)}\n`,
              "utf-8",
            );

            sendJson(res, 201, { ok: true, project: { ...meta, episodes: [] } });
            return;
          }

          // PATCH / DELETE /api/projects/:projectSlug
          const projectMatch = url.match(/^\/api\/projects\/([a-z0-9][a-z0-9_-]*)$/);
          if (projectMatch) {
            const projectSlug = projectMatch[1];
            const projectDir = path.join(PROJECTS_DIR, projectSlug);
            if (!fs.existsSync(projectDir)) {
              sendJson(res, 404, { ok: false, error: "项目不存在" });
              return;
            }

            if (method === "PATCH") {
              const body = await readJsonBody<{
                name?: string;
                description?: string;
                wechatTheme?: ThemeMode;
              }>(req);
              const existing = readProject(projectSlug);
              if (!existing) {
                sendJson(res, 404, { ok: false, error: "项目不存在" });
                return;
              }
              const updatedMeta: ProjectMeta = {
                slug: projectSlug,
                name: body.name !== undefined ? body.name.trim() || existing.name : existing.name,
                description:
                  body.description !== undefined
                    ? body.description.trim()
                    : existing.description,
                wechatTheme:
                  body.wechatTheme === "dark" || body.wechatTheme === "light"
                    ? body.wechatTheme
                    : (existing.wechatTheme ?? "light"),
                characterIds: existing.characterIds ?? [],
                createdAt: existing.createdAt,
                updatedAt: new Date().toISOString(),
              };
              writeProjectMetaFile(projectSlug, updatedMeta);
              sendJson(res, 200, {
                ok: true,
                project: readProject(projectSlug),
              });
              return;
            }

            if (method === "DELETE") {
              fs.rmSync(projectDir, { recursive: true, force: true });
              sendJson(res, 200, { ok: true });
              return;
            }
          }

          // GET / POST /api/characters (global character library)
          if (url === "/api/characters") {
            if (method === "GET") {
              sendJson(res, 200, {
                characters: readGlobalCharactersWithUsage(),
              });
              return;
            }

            if (method === "POST") {
              const body = await readJsonBody<{
                id?: string;
                nickname?: string;
                bio?: string;
                avatarColor?: string;
                avatarText?: string;
                isSelf?: boolean;
                linkToProjectSlug?: string;
              }>(req);

              const nickname = (body.nickname ?? "").trim();
              if (!nickname) {
                sendJson(res, 400, { ok: false, error: "角色昵称不能为空" });
                return;
              }

              const existing = readGlobalCharacters();
              const requestedId = body.id?.trim();
              const charId = requestedId
                ? slugify(requestedId, "char")
                : uniqueCharacterId(existing, nickname);

              if (!SLUG_RE.test(charId)) {
                sendJson(res, 400, { ok: false, error: "无效的角色 ID" });
                return;
              }
              if (existing.some((c) => c.id === charId)) {
                sendJson(res, 409, {
                  ok: false,
                  error: `角色 ID "${charId}" 已存在`,
                });
                return;
              }

              const now = new Date().toISOString();
              const defaultColor =
                DEFAULT_AVATAR_COLORS[
                  existing.length % DEFAULT_AVATAR_COLORS.length
                ];
              const newChar: Character = {
                id: charId,
                nickname,
                bio: (body.bio ?? "").trim(),
                avatarColor: (body.avatarColor ?? "").trim() || defaultColor,
                avatarText:
                  (body.avatarText ?? "").trim() || nickname.slice(0, 1),
                isSelf: Boolean(body.isSelf),
                createdAt: now,
                updatedAt: now,
              };

              writeGlobalCharacters([...existing, newChar]);

              const usedInProjects: string[] = [];
              if (body.linkToProjectSlug) {
                const meta = readProjectMetaFile(body.linkToProjectSlug);
                if (meta) {
                  const nextIds = Array.from(
                    new Set([...(meta.characterIds ?? []), charId]),
                  );
                  writeProjectMetaFile(body.linkToProjectSlug, {
                    ...meta,
                    characterIds: nextIds,
                    updatedAt: now,
                  });
                  usedInProjects.push(body.linkToProjectSlug);
                }
              }

              sendJson(res, 201, {
                ok: true,
                character: {
                  ...newChar,
                  usedInProjects,
                  usedInEpisodes: [],
                },
              });
              return;
            }
          }

          // PATCH / DELETE /api/characters/:characterId
          const globalCharacterMatch = url.match(
            /^\/api\/characters\/([a-z0-9][a-z0-9_-]*)$/,
          );
          if (globalCharacterMatch) {
            const characterId = globalCharacterMatch[1];
            const existing = readGlobalCharacters();
            const idx = existing.findIndex((c) => c.id === characterId);
            if (idx < 0) {
              sendJson(res, 404, { ok: false, error: "角色不存在" });
              return;
            }

            if (method === "PATCH") {
              const body = await readJsonBody<{
                nickname?: string;
                bio?: string;
                avatarColor?: string;
                avatarText?: string;
                isSelf?: boolean;
                clearAvatar?: boolean;
              }>(req);

              const current = existing[idx];
              const nextNickname =
                body.nickname !== undefined
                  ? body.nickname.trim()
                  : current.nickname;
              if (!nextNickname) {
                sendJson(res, 400, { ok: false, error: "角色昵称不能为空" });
                return;
              }

              let nextAvatar = current.avatar;
              if (body.clearAvatar) {
                removeGlobalCharacterAvatarFiles(characterId);
                nextAvatar = undefined;
              }

              const updated: Character = {
                ...current,
                nickname: nextNickname,
                bio:
                  body.bio !== undefined ? body.bio.trim() : (current.bio ?? ""),
                avatar: nextAvatar,
                avatarColor:
                  body.avatarColor !== undefined
                    ? body.avatarColor.trim() || current.avatarColor
                    : current.avatarColor,
                avatarText:
                  body.avatarText !== undefined
                    ? body.avatarText.trim() || nextNickname.slice(0, 1)
                    : current.avatarText,
                isSelf:
                  body.isSelf !== undefined
                    ? Boolean(body.isSelf)
                    : current.isSelf,
                updatedAt: new Date().toISOString(),
              };

              const nextList = [...existing];
              nextList[idx] = updated;
              writeGlobalCharacters(nextList);

              const usage = computeGlobalCharacterUsage();
              sendJson(res, 200, {
                ok: true,
                character: {
                  ...updated,
                  usedInProjects: usage.projects.get(characterId) ?? [],
                  usedInEpisodes: usage.episodes.get(characterId) ?? [],
                },
              });
              return;
            }

            if (method === "DELETE") {
              const target = existing[idx];
              const { detachedEpisodes, detachedProjects } =
                detachCharacterGlobally(target);
              removeGlobalCharacterAvatarFiles(characterId);
              const nextList = existing.filter((c) => c.id !== characterId);
              writeGlobalCharacters(nextList);
              sendJson(res, 200, {
                ok: true,
                detachedEpisodes,
                detachedProjects,
              });
              return;
            }
          }

          // POST /api/characters/:characterId/avatar
          const globalCharAvatarMatch = url.match(
            /^\/api\/characters\/([a-z0-9][a-z0-9_-]*)\/avatar$/,
          );
          if (method === "POST" && globalCharAvatarMatch) {
            const characterId = globalCharAvatarMatch[1];
            const existing = readGlobalCharacters();
            const idx = existing.findIndex((c) => c.id === characterId);
            if (idx < 0) {
              sendJson(res, 404, { ok: false, error: "角色不存在" });
              return;
            }

            const body = await readJsonBody<{ dataUrl?: string }>(req);
            const dataUrl = body.dataUrl ?? "";
            const match = dataUrl.match(
              /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/,
            );
            if (!match) {
              sendJson(res, 400, {
                ok: false,
                error: "仅支持 PNG、JPG、WebP 格式图片",
              });
              return;
            }

            const mime = match[1];
            const ext = AVATAR_MIME_TO_EXT[mime];
            const buf = Buffer.from(match[2], "base64");
            if (buf.byteLength > 8 * 1024 * 1024) {
              sendJson(res, 400, {
                ok: false,
                error: "头像图片大小不能超过 8MB",
              });
              return;
            }

            fs.mkdirSync(CHARACTER_AVATARS_DIR, { recursive: true });
            removeGlobalCharacterAvatarFiles(characterId);

            const filename = `${characterId}.${ext}`;
            fs.writeFileSync(path.join(CHARACTER_AVATARS_DIR, filename), buf);

            const updated: Character = {
              ...existing[idx],
              avatar: `avatars/${filename}`,
              updatedAt: new Date().toISOString(),
            };
            const nextList = [...existing];
            nextList[idx] = updated;
            writeGlobalCharacters(nextList);

            const usage = computeGlobalCharacterUsage();
            sendJson(res, 200, {
              ok: true,
              character: {
                ...updated,
                usedInProjects: usage.projects.get(characterId) ?? [],
                usedInEpisodes: usage.episodes.get(characterId) ?? [],
              },
            });
            return;
          }

          // GET / PUT /api/projects/:projectSlug/characters (project-linked characters)
          const projectCharactersMatch = url.match(
            /^\/api\/projects\/([a-z0-9][a-z0-9_-]*)\/characters$/,
          );
          if (projectCharactersMatch) {
            const projectSlug = projectCharactersMatch[1];
            const meta = readProjectMetaFile(projectSlug);
            if (!meta) {
              sendJson(res, 404, { ok: false, error: "项目不存在" });
              return;
            }

            if (method === "GET") {
              const allWithUsage = readGlobalCharactersWithUsage();
              const byId = new Map(allWithUsage.map((c) => [c.id, c]));
              const linked = (meta.characterIds ?? [])
                .map((id) => byId.get(id))
                .filter((c): c is CharacterWithUsage => Boolean(c));
              sendJson(res, 200, {
                characters: linked,
                characterIds: linked.map((c) => c.id),
              });
              return;
            }

            if (method === "PUT") {
              const body = await readJsonBody<{ characterIds?: string[] }>(req);
              if (!Array.isArray(body.characterIds)) {
                sendJson(res, 400, { ok: false, error: "characterIds 必须是数组" });
                return;
              }
              const validGlobalIds = new Set(
                readGlobalCharacters().map((c) => c.id),
              );
              const nextIds = Array.from(
                new Set(
                  body.characterIds.filter(
                    (id): id is string =>
                      typeof id === "string" && validGlobalIds.has(id),
                  ),
                ),
              );
              writeProjectMetaFile(projectSlug, {
                ...meta,
                characterIds: nextIds,
                updatedAt: new Date().toISOString(),
              });
              sendJson(res, 200, {
                ok: true,
                characterIds: nextIds,
                project: readProject(projectSlug),
              });
              return;
            }
          }

          // POST /api/projects/:projectSlug/episodes
          const createEpMatch = url.match(
            /^\/api\/projects\/([a-z0-9][a-z0-9_-]*)\/episodes$/,
          );
          if (method === "POST" && createEpMatch) {
            const projectSlug = createEpMatch[1];
            const projectDir = path.join(PROJECTS_DIR, projectSlug);
            if (!fs.existsSync(projectDir)) {
              sendJson(res, 404, { ok: false, error: "项目不存在" });
              return;
            }

            const body = await readJsonBody<{
              title?: string;
              slug?: string;
              theme?: ThemeMode;
              cloneFrom?: { projectSlug: string; episodeSlug: string } | null;
            }>(req);

            const title = (body.title ?? "").trim();
            if (!title) {
              sendJson(res, 400, { ok: false, error: "剧集名称不能为空" });
              return;
            }

            const episodesDir = path.join(projectDir, "episodes");
            fs.mkdirSync(episodesDir, { recursive: true });

            const requestedSlug = body.slug?.trim();
            const episodeSlug = requestedSlug
              ? slugify(requestedSlug, "episode")
              : uniqueSlug(episodesDir, title);

            if (!SLUG_RE.test(episodeSlug)) {
              sendJson(res, 400, { ok: false, error: "无效的剧集 slug" });
              return;
            }

            const episodeDir = path.join(episodesDir, episodeSlug);
            if (fs.existsSync(episodeDir)) {
              sendJson(res, 409, {
                ok: false,
                error: `剧集 slug "${episodeSlug}" 已存在`,
              });
              return;
            }

            fs.mkdirSync(path.join(episodeDir, "assets"), { recursive: true });

            let script: EpisodeScript;
            if (body.cloneFrom) {
              const srcDir = path.join(
                PROJECTS_DIR,
                body.cloneFrom.projectSlug,
                "episodes",
                body.cloneFrom.episodeSlug,
              );
              const srcScriptPath = path.join(srcDir, "script.json");
              if (!fs.existsSync(srcScriptPath)) {
                fs.rmSync(episodeDir, { recursive: true, force: true });
                sendJson(res, 404, { ok: false, error: "要复制的源剧集不存在" });
                return;
              }
              const parsed = JSON.parse(
                fs.readFileSync(srcScriptPath, "utf-8"),
              ) as EpisodeScript;
              script = {
                ...parsed,
                slug: episodeSlug,
                title,
                ...(body.theme ? { theme: body.theme } : {}),
              };
              const srcAssetsDir = path.join(srcDir, "assets");
              if (fs.existsSync(srcAssetsDir)) {
                fs.cpSync(srcAssetsDir, path.join(episodeDir, "assets"), {
                  recursive: true,
                });
              }
            } else {
              script = createStarterEpisodeScript(
                episodeSlug,
                title,
                body.theme === "dark" ? "dark" : "light",
                readProjectLinkedCharacters(projectSlug),
              );
            }

            fs.writeFileSync(
              path.join(episodeDir, "script.json"),
              `${JSON.stringify(script, null, 2)}\n`,
              "utf-8",
            );

            sendJson(res, 201, {
              ok: true,
              episode: readEpisodeSummary(projectSlug, episodeSlug),
              script,
            });
            return;
          }

          // PATCH / DELETE /api/projects/:projectSlug/episodes/:episodeSlug
          const epMatch = url.match(
            /^\/api\/projects\/([a-z0-9][a-z0-9_-]*)\/episodes\/([a-z0-9][a-z0-9_-]*)$/,
          );
          if (epMatch) {
            const [, projectSlug, episodeSlug] = epMatch;
            const episodeDir = path.join(
              PROJECTS_DIR,
              projectSlug,
              "episodes",
              episodeSlug,
            );
            const scriptPath = path.join(episodeDir, "script.json");
            if (!fs.existsSync(scriptPath)) {
              sendJson(res, 404, { ok: false, error: "剧集不存在" });
              return;
            }

            if (method === "PATCH") {
              const body = await readJsonBody<{ title?: string }>(req);
              const script = JSON.parse(
                fs.readFileSync(scriptPath, "utf-8"),
              ) as EpisodeScript;
              if (body.title !== undefined && body.title.trim()) {
                script.title = body.title.trim();
              }
              fs.writeFileSync(
                scriptPath,
                `${JSON.stringify(script, null, 2)}\n`,
                "utf-8",
              );
              sendJson(res, 200, {
                ok: true,
                episode: readEpisodeSummary(projectSlug, episodeSlug),
              });
              return;
            }

            if (method === "DELETE") {
              fs.rmSync(episodeDir, { recursive: true, force: true });
              sendJson(res, 200, { ok: true });
              return;
            }
          }

          // POST / DELETE /api/projects/:projectSlug/episodes/:episodeSlug/audio
          const epAudioMatch = url.match(
            /^\/api\/projects\/([a-z0-9][a-z0-9_-]*)\/episodes\/([a-z0-9][a-z0-9_-]*)\/audio$/,
          );
          if (epAudioMatch) {
            const [, projectSlug, episodeSlug] = epAudioMatch;
            const episodeDir = path.join(
              PROJECTS_DIR,
              projectSlug,
              "episodes",
              episodeSlug,
            );
            if (!fs.existsSync(episodeDir)) {
              sendJson(res, 404, { ok: false, error: "剧集不存在" });
              return;
            }

            if (method === "POST") {
              const parsedUrl = new URL(rawUrl, "http://localhost");
              const originalFilename = (
                parsedUrl.searchParams.get("filename") ?? "audio.mp3"
              ).trim();
              const versionRaw = Number(
                parsedUrl.searchParams.get("version") ?? "1",
              );
              const versionNum =
                Number.isFinite(versionRaw) && versionRaw > 0
                  ? Math.floor(versionRaw)
                  : 1;

              const contentType = String(req.headers["content-type"] ?? "")
                .split(";")[0]
                .trim()
                .toLowerCase();
              const extFromName = path
                .extname(originalFilename)
                .replace(/^\./, "")
                .toLowerCase();
              const ext = ALLOWED_AUDIO_EXTS.has(extFromName)
                ? extFromName
                : AUDIO_MIME_TO_EXT[contentType];

              if (!ext || !ALLOWED_AUDIO_EXTS.has(ext)) {
                sendJson(res, 400, {
                  ok: false,
                  error: "仅支持 MP3、WAV、M4A、AAC、OGG、FLAC、WebM 音频格式",
                });
                return;
              }

              const buf = await readBinaryBody(req, MAX_AUDIO_BYTES);
              if (buf.byteLength === 0) {
                sendJson(res, 400, { ok: false, error: "上传的音频文件为空" });
                return;
              }

              const assetsDir = path.join(episodeDir, "assets");
              fs.mkdirSync(assetsDir, { recursive: true });
              const shortId = crypto.randomBytes(3).toString("hex");
              const storedFilename = `music-v${versionNum}-${shortId}.${ext}`;
              fs.writeFileSync(path.join(assetsDir, storedFilename), buf);

              sendJson(res, 201, {
                ok: true,
                src: `assets/${storedFilename}`,
                filename: originalFilename,
                size: buf.byteLength,
              });
              return;
            }

            if (method === "DELETE") {
              const body = await readJsonBody<{ src?: string }>(req);
              const src = (body.src ?? "").trim();
              if (!src) {
                sendJson(res, 400, { ok: false, error: "缺少音频路径" });
                return;
              }
              const assetsDir = path.resolve(episodeDir, "assets");
              const targetAbs = path.resolve(episodeDir, src);
              if (
                !targetAbs.startsWith(`${assetsDir}${path.sep}`) &&
                targetAbs !== assetsDir
              ) {
                sendJson(res, 400, { ok: false, error: "非法的音频文件路径" });
                return;
              }
              if (fs.existsSync(targetAbs)) {
                fs.rmSync(targetAbs, { force: true });
              }
              sendJson(res, 200, { ok: true });
              return;
            }
          }

          // POST /api/projects/:projectSlug/episodes/:episodeSlug/script
          const saveScriptMatch = url.match(
            /^\/api\/projects\/([a-z0-9][a-z0-9_-]*)\/episodes\/([a-z0-9][a-z0-9_-]*)\/script$/,
          );
          if (method === "POST" && saveScriptMatch) {
            const [, projectSlug, episodeSlug] = saveScriptMatch;
            const targetPath = path.join(
              PROJECTS_DIR,
              projectSlug,
              "episodes",
              episodeSlug,
              "script.json",
            );
            const parsed = await readJsonBody<EpisodeScript>(req);
            fs.mkdirSync(path.dirname(targetPath), { recursive: true });
            fs.writeFileSync(
              targetPath,
              `${JSON.stringify({ ...parsed, slug: episodeSlug }, null, 2)}\n`,
              "utf-8",
            );
            sendJson(res, 200, {
              ok: true,
              path: targetPath,
              episode: readEpisodeSummary(projectSlug, episodeSlug),
            });
            return;
          }

          // POST /api/projects/:projectSlug/episodes/:episodeSlug/render
          const renderMatch = url.match(
            /^\/api\/projects\/([a-z0-9][a-z0-9_-]*)\/episodes\/([a-z0-9][a-z0-9_-]*)\/render$/,
          );
          if (method === "POST" && renderMatch) {
            const [, projectSlug, episodeSlug] = renderMatch;
            const episodeDir = path.join(
              PROJECTS_DIR,
              projectSlug,
              "episodes",
              episodeSlug,
            );
            const scriptPath = path.join(episodeDir, "script.json");
            if (!fs.existsSync(scriptPath)) {
              sendJson(res, 404, { ok: false, error: "剧集不存在" });
              return;
            }

            const script = JSON.parse(
              fs.readFileSync(scriptPath, "utf-8"),
            ) as EpisodeScript;
            const jobId = crypto.randomUUID();
            const outPath = path.join(episodeDir, "out.mp4");
            const propsPath = path.join(episodeDir, `.render-props-${jobId}.json`);
            const characters = readGlobalCharacters();
            fs.writeFileSync(
              propsPath,
              JSON.stringify({ script, projectSlug, characters }, null, 2),
              "utf-8",
            );

            const job: RenderJob = {
              id: jobId,
              projectSlug,
              episodeSlug,
              status: "running",
              stage: "preparing",
              progress: 3,
              message: "正在初始化 Remotion 渲染器...",
              outputRelativePath: `storage/projects/${projectSlug}/episodes/${episodeSlug}/out.mp4`,
              propsPath,
            };

            const proc = spawn(
              "bunx",
              [
                "remotion",
                "render",
                "src/remotion/index.ts",
                "ChatBeat",
                outPath,
                `--props=${propsPath}`,
                `--public-dir=${STORAGE_DIR}`,
                "--overwrite",
              ],
              {
                cwd: __dirname,
                stdio: ["ignore", "pipe", "pipe"],
              },
            );
            job.proc = proc;
            let stderrTail = "";

            proc.stdout?.on("data", (buf: Buffer) => {
              parseRemotionOutput(job, buf.toString("utf-8"));
            });
            proc.stderr?.on("data", (buf: Buffer) => {
              const text = buf.toString("utf-8");
              stderrTail = (stderrTail + text).slice(-1200);
              parseRemotionOutput(job, text);
            });
            proc.on("error", (err) => {
              fs.rmSync(propsPath, { force: true });
              if (job.status === "cancelled") return;
              job.status = "error";
              job.error = err.message;
              job.message = "启动渲染进程失败";
            });
            proc.on("close", (code) => {
              fs.rmSync(propsPath, { force: true });
              job.proc = undefined;
              if (job.status === "cancelled") return;
              if (code === 0 && fs.existsSync(outPath)) {
                job.status = "done";
                job.stage = "done";
                job.progress = 100;
                job.message = "视频渲染完成";
                job.downloadUrl = `/api/projects/${projectSlug}/episodes/${episodeSlug}/video?t=${Date.now()}`;
              } else {
                job.status = "error";
                job.error =
                  stderrTail.trim() || `Remotion 渲染退出，错误码 ${code ?? "unknown"}`;
                job.message = "视频渲染失败";
              }
            });

            renderJobs.set(jobId, job);
            sendJson(res, 202, { ok: true, job: serializeRenderJob(job) });
            return;
          }

          // GET / DELETE /api/render-jobs/:jobId
          const jobMatch = url.match(/^\/api\/render-jobs\/([a-zA-Z0-9-]+)$/);
          if (jobMatch) {
            const jobId = jobMatch[1];
            const job = renderJobs.get(jobId);
            if (!job) {
              sendJson(res, 404, { ok: false, error: "渲染任务不存在" });
              return;
            }
            if (method === "GET") {
              sendJson(res, 200, { ok: true, job: serializeRenderJob(job) });
              return;
            }
            if (method === "DELETE") {
              if (job.status === "running") {
                job.status = "cancelled";
                job.message = "已取消渲染";
                job.proc?.kill("SIGTERM");
                fs.rmSync(job.propsPath, { force: true });
              }
              sendJson(res, 200, { ok: true, job: serializeRenderJob(job) });
              return;
            }
          }

          // GET /api/projects/:projectSlug/episodes/:episodeSlug/video
          const videoMatch = url.match(
            /^\/api\/projects\/([a-z0-9][a-z0-9_-]*)\/episodes\/([a-z0-9][a-z0-9_-]*)\/video$/,
          );
          if (method === "GET" && videoMatch) {
            const [, projectSlug, episodeSlug] = videoMatch;
            const outPath = path.join(
              PROJECTS_DIR,
              projectSlug,
              "episodes",
              episodeSlug,
              "out.mp4",
            );
            if (!fs.existsSync(outPath)) {
              sendJson(res, 404, { ok: false, error: "尚未导出视频文件" });
              return;
            }
            const stat = fs.statSync(outPath);
            res.statusCode = 200;
            res.setHeader("Content-Type", "video/mp4");
            res.setHeader("Content-Length", String(stat.size));
            res.setHeader(
              "Content-Disposition",
              `attachment; filename="${episodeSlug}.mp4"`,
            );
            fs.createReadStream(outPath).pipe(res);
            return;
          }

          sendJson(res, 404, { ok: false, error: `Unknown API route: ${method} ${url}` });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: String(err) });
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), react(), storageApiPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  publicDir: STORAGE_DIR,
  server: {
    port: 5173,
    fs: {
      allow: [path.resolve(__dirname, "..")],
    },
  },
});
