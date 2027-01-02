#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
MODE="build"
FORMAT="text"

usage() {
  cat <<'EOF' >&2
Usage: scripts/version.sh [--mode dev|build] [--dir <path>] [--format text|json|ldflags] [--json] [--ldflags]
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      MODE="$2"
      shift 2
      ;;
    --dir)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      REPO_DIR="$2"
      shift 2
      ;;
    --format)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      FORMAT="$2"
      shift 2
      ;;
    --json)
      FORMAT="json"
      shift
      ;;
    --ldflags)
      FORMAT="ldflags"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage
      exit 2
      ;;
  esac
done

case "$MODE" in
  dev|build) ;;
  *)
    echo "Invalid --mode: $MODE (expected dev or build)" >&2
    exit 2
    ;;
esac

case "$FORMAT" in
  text|json|ldflags) ;;
  *)
    echo "Invalid --format: $FORMAT (expected text, json, or ldflags)" >&2
    exit 2
    ;;
esac

trim() {
  local s="$1"
  s="${s#"${s%%[![:space:]]*}"}"
  s="${s%"${s##*[![:space:]]}"}"
  printf '%s' "$s"
}

json_escape() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  s="${s//$'\n'/\\n}"
  s="${s//$'\r'/\\r}"
  s="${s//$'\t'/\\t}"
  printf '%s' "$s"
}

ld_escape() {
  local s="$1"
  s="${s//\'/}"
  printf '%s' "$s"
}

OVERRIDE="$(trim "${CHATBEAT_VERSION:-}")"
TAG=""
BRANCH=""
COMMIT=""
DIRTY="false"

if command -v git >/dev/null 2>&1 && git -C "$REPO_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  COMMIT="$(git -C "$REPO_DIR" rev-parse --short=7 HEAD 2>/dev/null || true)"
  BRANCH="$(git -C "$REPO_DIR" symbolic-ref --quiet --short HEAD 2>/dev/null || true)"
  if [[ -z "$BRANCH" ]]; then
    if [[ -n "${GITHUB_HEAD_REF:-}" ]]; then
      BRANCH="$GITHUB_HEAD_REF"
    elif [[ "${GITHUB_REF_TYPE:-}" == "branch" && -n "${GITHUB_REF_NAME:-}" ]]; then
      BRANCH="$GITHUB_REF_NAME"
    elif [[ -n "$COMMIT" ]]; then
      BRANCH="detached"
    fi
  fi
  TAG="$(git -C "$REPO_DIR" describe --tags --abbrev=0 --match "v*" 2>/dev/null || true)"
  if [[ -n "$(git -C "$REPO_DIR" status --porcelain 2>/dev/null || true)" ]]; then
    DIRTY="true"
  fi
fi

DIRTY_SUFFIX=""
if [[ "$DIRTY" == "true" ]]; then
  DIRTY_SUFFIX="-dirty"
fi

EFFECTIVE_MODE="$MODE"
if [[ -n "$OVERRIDE" ]]; then
  VERSION="$OVERRIDE"
  EFFECTIVE_MODE="override"
elif [[ "$MODE" == "build" && -n "$TAG" ]]; then
  VERSION="${TAG}${DIRTY_SUFFIX}"
elif [[ -n "$COMMIT" ]]; then
  BRANCH_LABEL="${BRANCH:-detached}"
  VERSION="${BRANCH_LABEL}@${COMMIT}${DIRTY_SUFFIX}"
else
  VERSION="$MODE"
fi

case "$FORMAT" in
  text)
    printf '%s\n' "$VERSION"
    ;;
  json)
    printf '{"version":"%s","mode":"%s","tag":"%s","branch":"%s","commit":"%s","dirty":%s}\n' \
      "$(json_escape "$VERSION")" \
      "$(json_escape "$EFFECTIVE_MODE")" \
      "$(json_escape "$TAG")" \
      "$(json_escape "$BRANCH")" \
      "$(json_escape "$COMMIT")" \
      "$DIRTY"
    ;;
  ldflags)
    PKG="chatbeat/cli/internal/version"
    printf -- "-X '%s.Version=%s' -X '%s.Mode=%s' -X '%s.Tag=%s' -X '%s.Branch=%s' -X '%s.Commit=%s' -X '%s.Dirty=%s'\n" \
      "$PKG" "$(ld_escape "$VERSION")" \
      "$PKG" "$(ld_escape "$EFFECTIVE_MODE")" \
      "$PKG" "$(ld_escape "$TAG")" \
      "$PKG" "$(ld_escape "$BRANCH")" \
      "$PKG" "$(ld_escape "$COMMIT")" \
      "$PKG" "$DIRTY"
    ;;
esac
