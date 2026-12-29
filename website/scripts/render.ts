import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import type { Character, EpisodeScript } from "@chatbeat/shared";

const args = process.argv.slice(2);
const targetArg = args.find((a) => !a.startsWith("--")) ?? "demo/demo-overtime";
const fpsIdx = args.indexOf("--fps");
const fpsOverride = fpsIdx >= 0 ? Number(args[fpsIdx + 1]) : undefined;

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const websiteDir = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(websiteDir, "..");
const storageDir = path.join(repoRoot, "storage");
const projectsDir = path.join(storageDir, "projects");

function resolveEpisode(target: string): {
  projectSlug: string;
  episodeSlug: string;
  episodeDir: string;
  scriptPath: string;
} {
  if (target.includes("/")) {
    const [projectSlug, episodeSlug] = target.split("/");
    const episodeDir = path.join(projectsDir, projectSlug, "episodes", episodeSlug);
    const scriptPath = path.join(episodeDir, "script.json");
    if (!fs.existsSync(scriptPath)) {
      console.error(`Episode script not found: ${scriptPath}`);
      process.exit(1);
    }
    return { projectSlug, episodeSlug, episodeDir, scriptPath };
  }

  // Fallback: locate unique episode slug across all projects
  const matches: Array<{
    projectSlug: string;
    episodeSlug: string;
    episodeDir: string;
    scriptPath: string;
  }> = [];

  if (fs.existsSync(projectsDir)) {
    for (const projEntry of fs.readdirSync(projectsDir, { withFileTypes: true })) {
      if (!projEntry.isDirectory()) continue;
      const episodeDir = path.join(projectsDir, projEntry.name, "episodes", target);
      const scriptPath = path.join(episodeDir, "script.json");
      if (fs.existsSync(scriptPath)) {
        matches.push({
          projectSlug: projEntry.name,
          episodeSlug: target,
          episodeDir,
          scriptPath,
        });
      }
    }
  }

  if (matches.length === 0) {
    console.error(`Episode "${target}" not found under ${projectsDir}`);
    process.exit(1);
  }
  if (matches.length > 1) {
    console.error(
      `Multiple episodes named "${target}" found. Please specify <project>/<episode>:\n` +
        matches.map((m) => `  - ${m.projectSlug}/${m.episodeSlug}`).join("\n"),
    );
    process.exit(1);
  }
  return matches[0];
}

const { projectSlug, episodeSlug, episodeDir, scriptPath } = resolveEpisode(targetArg);

const script = JSON.parse(fs.readFileSync(scriptPath, "utf-8")) as EpisodeScript;
if (fpsOverride && Number.isFinite(fpsOverride)) {
  script.fps = fpsOverride;
}

const charactersPath = path.join(storageDir, "characters", "characters.json");
let characters: Character[] = [];
if (fs.existsSync(charactersPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(charactersPath, "utf-8"));
    if (Array.isArray(parsed)) {
      characters = parsed as Character[];
    }
  } catch {
    characters = [];
  }
}

const outPath = path.join(episodeDir, "out.mp4");
const propsPath = path.join(episodeDir, ".render-props.json");
fs.writeFileSync(
  propsPath,
  JSON.stringify({ script, projectSlug, characters }, null, 2),
  "utf-8",
);

console.log(
  `Rendering episode "${projectSlug}/${episodeSlug}" (${script.width}x${script.height} @ ${script.fps}fps, ${script.durationSec}s) -> ${outPath}`,
);

const result = spawnSync(
  "bunx",
  [
    "remotion",
    "render",
    "src/remotion/index.ts",
    "ChatBeat",
    outPath,
    `--props=${propsPath}`,
    `--public-dir=${storageDir}`,
    "--overwrite",
  ],
  {
    cwd: websiteDir,
    stdio: "inherit",
  },
);

fs.rmSync(propsPath, { force: true });

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log(`Done: ${outPath}`);
