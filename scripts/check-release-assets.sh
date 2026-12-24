#!/usr/bin/env bash
# Fails unless a GitHub release holds every installer, and an update manifest
# that covers each platform that updates itself.
#
#   GITHUB_REPOSITORY=garaku-yard/inkwell scripts/check-release-assets.sh <release-id>
#
# The four builds write latest.json one after another. If one of those writes
# were lost, that platform would silently stop being offered updates.
set -euo pipefail

id="${1:?usage: check-release-assets.sh <release-id>}"
repo="${GITHUB_REPOSITORY:?set GITHUB_REPOSITORY to owner/name}"

assets="$(gh api --paginate "repos/$repo/releases/$id/assets" --jq '.[] | "\(.id) \(.name)"')"

missing=()
for suffix in _x64-setup.exe _x64-setup.exe.sig _amd64.AppImage _amd64.AppImage.sig \
  _amd64.deb _amd64.deb.sig _aarch64.dmg _x64.dmg; do
  grep -qE "^[0-9]+ Inkwell_.*${suffix//./\\.}$" <<< "$assets" || missing+=("*$suffix")
done

manifest="$(awk '$2 == "latest.json" { print $1 }' <<< "$assets")"
if [[ -z "$manifest" ]]; then
  missing+=("latest.json")
else
  platforms="$(gh api -H 'Accept: application/octet-stream' "repos/$repo/releases/assets/$manifest" |
    jq -r '.platforms | keys[]')"
  for platform in linux-x86_64 windows-x86_64; do
    grep -qx "$platform" <<< "$platforms" || missing+=("latest.json entry for $platform")
  done
fi

if ((${#missing[@]})); then
  printf 'Missing from the release:\n'
  printf '  %s\n' "${missing[@]}"
  exit 1
fi
echo "All installers and update entries are present."
