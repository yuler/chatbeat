# AGENTS.md

Guidelines for coding agents working in `chatbeat`.

## Architecture

- Monorepo managed by `mise` + `bun` workspaces.
- `packages/shared`: canonical TypeScript schema for episode scripts (`EpisodeScript`).
- `website`: React + Vite + `@remotion/player` preview studio (proxies `/api` to Go API server) and Remotion headless renderer.
- `cli`: Standalone Go CLI & HTTP API server (`chatbeat`) using pure-Go SQLite (`modernc.org/sqlite`) for projects, characters, episodes, scripts, audio, and rendering.
- `storage/chatbeat.db`: SQLite database storing structured metadata & scripts (`projects`, `characters`, `project_characters`, `episodes`, `episode_characters`, `audio_versions`).
- `storage/avatars/`, `storage/audio/`, `storage/images/`, `storage/renders/`, `storage/sfx/`: flat static media directories on disk (referenced in SQLite via paths relative to `storage/`).

## Commands

- `mise run setup` — install dependencies
- `mise run dev` — start Go API server (`chatbeat serve`) and Vite preview studio together
- `mise run render -- <project>/<slug>` — render episode to `storage/renders/<project>__<slug>.mp4` (also accepts unique `<slug>`)
- `mise run align -- <project>/<slug>` — auto-align lyrics, scenes, messages, and effects to real audio via local offline Whisper forced alignment + BPM grid (supports `--dry-run`, `--json`, `--model small|medium|turbo`)
- `mise run typecheck` — typecheck all workspaces
- `mise run build` — build website and CLI
- `mise run test` — run tests (Go CLI, store, and HTTP API server)
- `mise run cli:dev -- <args>` — run Go CLI directly via `go run`
- `mise run cli:serve` — start Go HTTP API server standalone
- `mise run cli:build` — compile Go CLI binary to `cli/dist/chatbeat`
- `mise run cli:test` — run Go CLI tests
- `mise run cli:clean` — clean Go CLI build artifacts
- `mise run cli:dev -- db migrate-json` — import legacy `storage/` JSON files into `storage/chatbeat.db`
- `mise run cli:dev -- db export -o snapshot.json` / `db import -f snapshot.json` — export/import portable JSON snapshots
