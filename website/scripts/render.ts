import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const cliDir = path.join(repoRoot, "cli");

const args = process.argv.slice(2);
const targetArgs = args.length > 0 ? args : ["demo/demo-overtime"];

const result = spawnSync(
  "go",
  ["run", "./cmd/chatbeat", "episode", "render", ...targetArgs],
  {
    cwd: cliDir,
    stdio: "inherit",
  },
);

process.exit(result.status ?? 1);
