<p align="left">
  <img src="assets/brand/logo.svg" alt="ChatBeat Logo" width="64" height="64" />
</p>

# ChatBeat

WeChat-style interactive chat animation + music video factory powered by React, Remotion, and `mise`.

## Layout

```text
chatbeat/
├── mise.toml                  # Toolchain & workspace tasks
├── packages/shared/           # Shared episode JSON schema & helpers
├── website/                   # Preview Studio + Remotion renderer
└── storage/episodes/<slug>/   # Episode scripts, audio tracks, assets, and rendered MP4s
```

## Quick Start

```bash
mise trust
mise run setup
mise run dev
```

Open `http://localhost:5173` to preview the built-in `demo-overtime` episode, switch themes/scenes, and inspect the timeline or script JSON.

## Render MP4

```bash
mise run render -- demo-overtime
# Or at 60fps:
mise run render -- demo-overtime --fps 60
```

Output is saved to `storage/episodes/<slug>/out.mp4`.
