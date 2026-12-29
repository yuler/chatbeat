# AGENTS.md

Guidelines for coding agents working in `chatbeat`.

## Architecture

- Monorepo managed by `mise` + `bun` workspaces.
- `packages/shared`: canonical TypeScript schema for episode scripts (`script.json`).
- `website`: React + Vite + `@remotion/player` preview studio and Remotion headless renderer.
- `cli`: Standalone Go CLI (`chatbeat`) for managing projects, characters, episodes, scripts, audio, and rendering directly against `storage/`.
- `storage/projects/<project>/project.json` & `storage/projects/<project>/episodes/<slug>/`: per-project & per-episode assets (`script.json`, `assets/`, `out.mp4`).

## Commands

- `mise run setup` — install dependencies
- `mise run dev` — start preview studio
- `mise run render -- <project>/<slug>` — render episode to `storage/projects/<project>/episodes/<slug>/out.mp4` (also accepts unique `<slug>`)
- `mise run typecheck` — typecheck all workspaces
- `mise run build` — build website and CLI
- `mise run test` — run tests (Go CLI)
- `mise run cli:dev -- <args>` — run Go CLI directly via `go run`
- `mise run cli:build` — compile Go CLI binary to `cli/dist/chatbeat`
- `mise run cli:test` — run Go CLI tests
- `mise run cli:clean` — clean Go CLI build artifacts
