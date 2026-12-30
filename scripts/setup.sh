#!/usr/bin/env bash
# Install mise-managed tools and all workspace dependencies for chatbeat.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

gum_header() {
  if command -v gum >/dev/null 2>&1; then
    gum style --border double --padding "0 2" --border-foreground 212 "$1"
  else
    printf "\n=== %s ===\n\n" "$1"
  fi
}

gum_info() {
  if command -v gum >/dev/null 2>&1; then
    gum log --level info "$@"
  else
    printf "[INFO] %s\n" "$*"
  fi
}

gum_header "Chatbeat Setup"

gum_info "Installing mise tools (bun, go, gum)..."
mise install

gum_info "Installing workspace JS/TS dependencies (bun install)..."
bun install

gum_info "Downloading Go CLI module dependencies (go mod download)..."
(cd "$ROOT/cli" && go mod download)

gum_info "Active tool versions:"
mise current 2>/dev/null | while IFS= read -r line; do
  if command -v gum >/dev/null 2>&1; then
    gum style --foreground 212 "  $line"
  else
    printf "  %s\n" "$line"
  fi
done

if command -v gum >/dev/null 2>&1; then
  gum style --margin "1 0 0 0" --foreground 10 "Setup complete."
else
  printf "\nSetup complete.\n"
fi
gum_info "Next: mise run dev | mise run test | mise run build"
