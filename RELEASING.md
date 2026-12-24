# Releasing Inkwell

How to cut a new desktop release. The GitHub Actions workflow in
`.github/workflows/release.yml` does the actual building — your job is just
to bump the version and push a tag.

## Before your first release

- GitHub Actions is free for public repos, and the default `GITHUB_TOKEN`
  has everything the workflow needs to create a release and upload artefacts.
- The updater signing secrets must exist, or every build stops at its first
  step. See [Auto-updates](#auto-updates).

## Cutting a release

`main` is protected, so the version bump goes through a PR like any other
change. The tag is what publishes.

1. **Bump the version on a `chore/release-vX.Y.Z` branch, in all four places.**
   Semver: patch for fixes, minor for features, major for breaking changes.

   | File | Field | Why it matters |
   | --- | --- | --- |
   | `client/src-tauri/tauri.conf.json` | `version` | names the built artefacts |
   | `client/src-tauri/Cargo.toml` | `version` | the crate version in build logs |
   | `client/package.json` | `version` | what npm reports |
   | `client/scripts/inkwell-mcp.mjs` | `serverInfo.version` | what the MCP shim tells a connected client |

   These drifted apart once already (`tauri.conf.json` at 0.3.0 while the other
   two sat at 0.2.3), which makes a build log disagree with the file it just
   produced. Refresh both lockfiles in the same commit:

   ```sh
   cd client && npm install --package-lock-only --ignore-scripts
   cd src-tauri && cargo check
   ```

   Add the version's entry to `.orbit/docs/changelog.md` in the same PR.

2. **Check the Tauri JS/Rust pairs agree.** `@tauri-apps/*` packages and their
   Rust crates must share a major.minor (for example `@tauri-apps/api` ~2.13
   with the `tauri` 2.13 crate), or `tauri build` refuses to start. PR CI does
   not run that check, so a mismatch passes CI and only fails the release.
   Check locally before merging; it fails fast at the version check:

   ```sh
   cd client && npx tauri build --bundles deb
   ```

3. **Rehearse the build.** GitHub → Actions → "Release" → "Run workflow", on
   the release branch (or `gh workflow run release.yml --ref <branch>`). It
   builds all four platforms exactly as a release would, and publishes nothing.
   PR CI never builds the installers, so this is where a broken Windows or macOS
   build shows up. Download the installers from the run's page (kept for 7 days)
   and open the ones you can: launch, open a project, type, close, reopen.

   Opening a rehearsal build upgrades that machine's database, and older
   versions can't open it afterwards. Back it up first (see
   [What users will see](#what-users-will-see) for its location).

4. **Write the notes, merge the PR, then tag `main` with an annotated tag.**
   The tag message's first line is ignored; its **body becomes the release
   notes** (`scripts/release-notes.sh` appends the Install section). The tag
   name must start with `v`, which is what the workflow watches for.

   ```sh
   git switch main && git pull --ff-only
   git tag -a v0.8.0 -F notes.md     # first line "chore: release v0.8.0", then the notes
   git push origin v0.8.0
   ```

   **Get the notes right before pushing the tag.** Orbit posts each published
   release and its notes to the project's Discord channel, and editing a
   release afterwards never re-posts. Draft them from the changelog entry and
   check the facts against the commits since the last tag. A tag with no body
   falls back to the `feat`/`fix`/`perf` commit subjects.

5. **Watch the workflow.** GitHub → Actions → "Release". It creates a draft
   release with the notes, then runs four builds in parallel that add their
   files to it:
   - `Build Linux` on `ubuntu-22.04` (AppImage + deb)
   - `Build Windows` on `windows-latest` (NSIS installer)
   - `Build macOS (Apple Silicon)` on `macos-latest` (dmg)
   - `Build macOS (Intel)` on `macos-15-intel` (dmg)

   Builds fail immediately if the updater signing secrets are missing (see
   [Auto-updates](#auto-updates)). If a build fails, see
   [Troubleshooting](#troubleshooting).

6. **Nothing more: the release publishes itself** once all four builds are
   green and `scripts/check-release-assets.sh` finds every file. Discord is
   notified then. If a build fails, nothing is public: use "Re-run failed jobs"
   and it publishes when they pass. A release that is still a draft after the
   run ended means a job is red.

   The published release is titled with the bare tag and has these assets:

   | Platform | File |
   | --- | --- |
   | Windows | `Inkwell_X.Y.Z_x64-setup.exe` (+ `.sig`) |
   | Linux | `Inkwell_X.Y.Z_amd64.AppImage` (+ `.sig`) |
   | Linux | `Inkwell_X.Y.Z_amd64.deb` (+ `.sig`) |
   | macOS (Apple Silicon) | `Inkwell_X.Y.Z_aarch64.dmg` |
   | macOS (Intel) | `Inkwell_X.Y.Z_x64.dmg` |
   | Updater | `latest.json` |

7. **Update the Arch package.** Bump `packaging/arch/PKGBUILD` to the new
   AppImage in a PR, then push it to the AUR; see
   [After each release](#after-each-release).

## What users will see

- **Windows:** SmartScreen warns the app is "unrecognized." Click "More
  info" → "Run anyway." This goes away once we add Windows code signing
  (deferred, see below).
- **macOS:** the dmgs are ad-hoc signed and not notarized, so Gatekeeper
  blocks the first launch. Control-click the app, choose Open, and confirm.
- **Linux AppImage:** `chmod +x Inkwell_*.AppImage && ./Inkwell_*.AppImage`.
- **Linux `.deb`:** `sudo apt install ./Inkwell_*.deb`. Pulls
  `libwebkit2gtk-4.1-0` + `libgtk-3-0` automatically.

All of them create a local SQLite DB on first launch:

- Linux: `~/.config/com.inkwell.app/inkwell.db`
- Windows: `%APPDATA%\com.inkwell.app\inkwell.db`
- macOS: `~/Library/Application Support/com.inkwell.app/inkwell.db`

## Troubleshooting

**The workflow didn't start.**
Check that the tag begins with `v`. Tags without the `v` prefix are ignored
by the trigger.

**A build fails at `tauri build` before compiling anything.**
Usually a Tauri JS/Rust version mismatch (step 2). Align the npm package and
crate to the same major.minor, merge that, and re-tag.

**Linux build fails on a webkit package.**
`ubuntu-22.04` is pinned in the workflow because Tauri v2 supports
`libwebkit2gtk-4.1-dev` cleanly there. If you see apt errors after a future
runner image update, check Tauri's v2 prerequisites page for the current
package list and update `release.yml`.

**Windows build hangs on NSIS.**
The NSIS installer plugin downloads on first run. If a CI run fails
partway, the Rust cache may contain corrupt state; bump the cache key by
adding a comment to `release.yml` to force a fresh restore.

**A release is missing assets.**
Check the Actions log for the failing step — usually a Rust compile error
in release mode (different profile than `cargo build`). Fix locally with
`cd client && npx tauri build` (never plain `cargo build --release`, which
leaves the frontend out of the binary).

**Want to retry without bumping the version.**
Only if the release never published: once it has, Discord has announced it,
so ship a patch version instead. Otherwise delete the draft release on GitHub
(it keeps the old notes and files) and the tag, locally and remotely, then
recreate the tag:

```sh
git tag -d v0.1.0
git push origin --delete v0.1.0
# fix on a branch, merge, pull main
git tag -a v0.1.0 -F notes.md && git push origin v0.1.0
```

## Auto-updates

Enabled. Windows and Linux builds check for signed updates in
Settings → About & Legal, reading
`releases/latest/download/latest.json`, so whichever release is marked
**Latest** is what every installed copy is offered. macOS updates stay manual
until Developer ID signing and notarization are enabled.

Release builds require two repository secrets, and the workflow refuses to
build without them:

- `TAURI_SIGNING_PRIVATE_KEY`, the private updater key
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, its password

The matching public key is in `client/src-tauri/tauri.conf.json` under
`plugins.updater.pubkey`. Losing the private key means installed copies can
never receive another update, so keep it backed up outside GitHub. Local
`npm run tauri:build` ends with "A public key has been found, but no private
key": that's expected, and the binary is already built by then.

## Enabling Windows code signing (later)

Until you buy an OV cert (~$100–$400/yr) or EV cert (~$200–$600/yr),
Windows will warn about the unsigned installer. To enable signing:

1. Buy a cert from a CA (SSL.com, DigiCert, Sectigo).
2. Export the `.pfx` file with its password.
3. Add repo secrets:
   - `WINDOWS_CERT_BASE64` — `base64 < cert.pfx`
   - `WINDOWS_CERT_PASSWORD` — the cert password
4. Add a signing step to `release.yml` before the Tauri build. Tauri
   documents the exact format; it's ~10 lines of YAML.

## Arch Linux (AUR)

Inkwell ships to Arch as a binary AUR package (`inkwell-yard-bin`) that wraps
the AppImage. That's the standard flow for Tauri apps — it avoids a full
Rust toolchain requirement on the end user's machine and stays in sync
with upstream automatically.

The PKGBUILD lives at [`packaging/arch/PKGBUILD`](packaging/arch/PKGBUILD).

### First-time AUR setup (once per repo)

1. Create an [AUR account](https://aur.archlinux.org/register) if you
   don't have one, and register your public SSH key.
2. Clone a fresh AUR repo for the package name:

   ```sh
   git clone ssh://aur@aur.archlinux.org/inkwell-yard-bin.git
   ```

3. Copy the PKGBUILD in:

   ```sh
   cp packaging/arch/PKGBUILD inkwell-yard-bin/
   cd inkwell-yard-bin
   ```

4. Build locally to verify:

   ```sh
   updpkgsums                          # fills in real sha256 for the AppImage
   makepkg -si                         # builds + installs
   makepkg --printsrcinfo > .SRCINFO   # required by AUR
   ```

5. Commit and push:

   ```sh
   git add PKGBUILD .SRCINFO
   git commit -m "initial import"
   git push
   ```

Users can now install with their favourite AUR helper:

```sh
yay -S inkwell-yard-bin
# or
paru -S inkwell-yard-bin
```

### After each release

Once the GitHub workflow has published the new version:

1. In this repo, on a branch, bump `pkgver` and `_binver` in
   `packaging/arch/PKGBUILD` to the new version (without the `v` prefix, e.g.
   `0.8.0`), and set `sha256sums` to the published AppImage's digest:

   ```sh
   gh release download v0.8.0 -p '*.AppImage' -O - | sha256sum
   ```

   Open a PR for it, then copy the merged file into the AUR repo clone.
2. Reset `pkgrel=1` (only bump `pkgrel` if repackaging the same upstream
   version).
3. Refresh the AppImage checksum and `.SRCINFO`:

   ```sh
   updpkgsums
   makepkg --printsrcinfo > .SRCINFO
   ```

4. Sanity build:

   ```sh
   makepkg -si
   inkwell  # should launch
   ```

5. Commit + push:

   ```sh
   git add PKGBUILD .SRCINFO
   git commit -m "upgpkg: inkwell-yard-bin 0.1.1-1"
   git push
   ```

### Keeping the upstream PKGBUILD in sync

The copy at `packaging/arch/PKGBUILD` in this repo is the canonical
template. When the AUR copy diverges (e.g. a user-submitted patch), fold
the changes back into this file so the next release starts from a
correct baseline.

## Checklist

- [ ] Version bumped in all four places, both lockfiles refreshed
- [ ] Changelog entry added
- [ ] Rehearsal green, installers tried
- [ ] Release PR merged
- [ ] Annotated tag pushed (`v*` format) with the notes as its body
- [ ] Release workflow green and the release public
- [ ] Arch `PKGBUILD` bumped (and the AUR, once the package is there)
