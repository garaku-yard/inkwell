#!/usr/bin/env bash
# Prints the GitHub Release notes for a tag: what changed, then how to install.
#
#   scripts/release-notes.sh v0.7.0
#
# What changed comes from the annotated tag's message body (everything after
# its first line), so the narrative is written once, deliberately, at tag time.
# A tag with no body falls back to the feat/fix/perf commit subjects since the
# previous release tag. Orbit posts these notes to the project's Discord channel
# when the release is published, so they should read as an announcement.
set -euo pipefail

tag="${1:?usage: release-notes.sh <tag>}"

changes=""
if [[ "$(git cat-file -t "refs/tags/$tag")" == "tag" ]]; then
  changes="$(git tag -l --format='%(contents:body)' "$tag")"
fi

if [[ -z "${changes//[[:space:]]/}" ]]; then
  range="$tag"
  if prev="$(git describe --tags --abbrev=0 --match 'v[0-9]*' "$tag^" 2>/dev/null)"; then
    range="$prev..$tag"
  fi
  changes="$(git log --no-merges --format='- %s' "$range" |
    grep -E '^- (feat|fix|perf)(\([^)]*\))?!?: ' || true)"
fi

if [[ -n "${changes//[[:space:]]/}" ]]; then
  printf '%s\n\n' "$changes"
fi

cat <<'EOF'
## Install

Download the installer for your platform below.

- **Windows:** `.exe` (NSIS installer). Windows SmartScreen will show a warning
  on first run: click "More info", then "Run anyway". Releases are unsigned for
  now; code signing comes before public launch.
- **Linux:** `.AppImage` (portable, works on most distros) or `.deb` (for
  Debian/Ubuntu).
- **macOS:** `.dmg` for Apple Silicon or Intel. These builds are ad-hoc signed
  and not notarized yet, so on first launch Control-click, choose Open, and
  confirm the Gatekeeper prompt.

Windows and Linux builds check for signed updates in Settings → About & Legal.
macOS updates stay manual until Developer ID signing and notarization are
enabled.

Your projects stay on your machine in a local SQLite database:
`~/.config/com.inkwell.app/inkwell.db` on Linux,
`%APPDATA%\com.inkwell.app\inkwell.db` on Windows, and
`~/Library/Application Support/com.inkwell.app/inkwell.db` on macOS. No server
required.
EOF
