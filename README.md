# Inkwell

A local-first writing tool for long-form work — screenplays, novels, poetry,
comics, TTRPG content, interactive fiction, memoirs, song lyrics, and a
built-in markdown note vault. One app, one home for the draft.

Free for individuals and internal team use, source-available under
[PolyForm Shield](#license) — the only thing it rules out is reselling
Inkwell (or hosting it for others) as a competing product.

Inkwell ships as a cross-platform desktop app for Windows, Linux, and macOS.
The macOS builds are currently ad-hoc signed rather than notarized, so the
first launch requires Gatekeeper's Control-click → Open flow. Everything lives
on disk. No account required, no network required. Hosted collaboration is an
optional layer you can self-host or skip entirely.

**Contents:** [Features](#features) · [Install](#install) ·
[Local-first, optionally collaborative](#local-first-optionally-collaborative) ·
[Architecture](#architecture) · [Develop](#develop) ·
[Repository layout](#repository-layout) · [Status](#status) ·
[Contributing](#contributing) · [License](#license)

---

## Features

### Nine format-native editors

Each category gets an editor tuned to its own conventions, sharing one page
surface so the formats feel like one tool, not nine bolted together.

| Format | Tuned for |
|---|---|
| Screenplay | scene/action/dialogue elements, revision colours, locked pages, Final Draft (FDX) import and export, PDF |
| Prose | manuscript editor, EPUB, PDF and Word export |
| Poetry | line numbers, section labels, submission PDF and Word |
| Comic | Marvel/DC script layout, numbered lettering, splashes and spreads, page flow, title, cast and recap pages, PDF and Word export |
| Interactive fiction | Twine-style `[[links]]`, live validator, graph view, Twee export |
| TTRPG | stat blocks, dice tables |
| Memoir | manuscript editor, shares Prose's tooling |
| Lyrics | chord overlays, ChordPro export |
| Vault | a folder of linked markdown notes, desktop only |

### Markdown vault _(desktop only)_

Plain `.md` files on disk, live-preview rendering (markdown styled inline
while you type, no split-screen), `[[wikilinks]]` with click-to-create, a
backlinks panel, a subfolder tree, and a filesystem watcher so external
edits (vim, git, other apps) flow through. A vault is just a regular
folder — rename it, back it up with git, point another tool at the same
path. The hosted web build can't reach your filesystem, so vault projects
are desktop-only; the other eight editors work on both.

### Also included

- **Beat board** — a free-form canvas of story beats with swim lanes,
  connections, and timeline placement. Works for every format except the
  vault.
- **Analytics** per category — scene breakdown, dialogue balance, pacing,
  character voice, poem structure, whatever makes sense for each format.
- **AI chat side-panel** in every editor. Bring your own provider key
  for OpenAI, Anthropic, Gemini, or any OpenAI-compatible endpoint
  (Ollama, LM Studio, OpenRouter, your own LiteLLM proxy). Desktop
  stores keys in your OS keychain and dispatches direct from your
  machine; the optional hosted server encrypts keys at rest with
  AES-256-GCM and decrypts only when calling the provider. The
  assistant can act on the project directly (create/read/rewrite/delete
  scenes, add beats, search vault notes) through an approval-gated tool
  registry — every destructive call is confirmed and undoable.
- **MCP server** _(desktop only)_ — the same tool registry is also exposed
  as a local MCP server, so external MCP clients (Claude Code, Claude
  Desktop, etc.) can list your projects and read, search, create, and edit
  scenes, beats, and vault notes directly — same approval gate and undo as
  the in-app chat.
- **Import and export** — each format reads and writes the files its field
  uses, listed above, plus plain text or Markdown where it makes sense. `.iw`
  project files carry everything in a project, so you can move or back it up.
- **Google Drive backup** _(desktop only)_ — copy the projects you choose to
  your own Drive.
- **Collaboration** (optional) — invite by email or `@username#tag`,
  role-based access, inline comments, live presence, live co-editing with
  collaborator cursors. Needs the server stack, which you can self-host.
- **Organizations** (optional) — a team that owns its projects together, with
  roles for members. Ownership can be handed to another member. Part of the
  Business plan on the server stack.

---

## Install

### Arch Linux

Build the package locally from the repo's PKGBUILD. It downloads the release
AppImage and checks it against the sha256 pinned in the PKGBUILD:

```sh
git clone https://github.com/garaku-yard/inkwell.git
mkdir -p ~/build/inkwell-yard-bin
cp inkwell/packaging/arch/PKGBUILD ~/build/inkwell-yard-bin/
cd ~/build/inkwell-yard-bin
makepkg -si
```

Inkwell is not on the AUR yet; it will be published as `inkwell-yard-bin`.
The `inkwell-bin` package there is a different editor from another author.

### Windows, macOS and other Linux

Grab the installer for your platform from the [latest release][releases]:

- **Windows** — `Inkwell_<version>_x64-setup.exe` (NSIS installer).
  Windows SmartScreen warns on first run — click _More info → Run anyway_.
  Unsigned; a proper cert will come before a mainstream launch.
- **macOS** — `Inkwell_<version>_aarch64.dmg` for Apple Silicon, or
  `Inkwell_<version>_x64.dmg` for Intel. Control-click the app and choose
  _Open_ the first time.
- **Linux** — `Inkwell_<version>_amd64.AppImage` or `.deb`.

[releases]: https://github.com/garaku-yard/inkwell/releases

### Build from source

```sh
git clone https://github.com/garaku-yard/inkwell.git
cd inkwell/client
npm install
npm run tauri:build      # emits the installer for the current platform
```

Artefacts land under `client/src-tauri/target/release/bundle/`.

---

## Local-first, optionally collaborative

By default Inkwell stores everything on your own machine:

- Projects + beat boards + analytics cache → SQLite at
  `~/.config/com.inkwell.app/inkwell.db` (Linux) or
  `%APPDATA%\com.inkwell.app\inkwell.db` (Windows).
- Vault notes → the `.md` files in the folder you picked.
- AI provider keys → your OS keychain, never transmitted by Inkwell.

If you want real-time collaboration, cross-device sync, or sharing, spin up
the server stack — everything's in this repo. Details in
[CONTRIBUTING.md](./CONTRIBUTING.md#running-the-server-stack). Self-host it
freely for yourself, your team, or your org; reselling Inkwell hosting to
others is the one thing the license reserves (see [License](#license)).

---

## Architecture

Inkwell is built in two halves that can be run independently:

```
┌─────────────────────────┐          ┌────────────────────────────┐
│      Desktop app        │          │  Optional hosted stack     │
│   (Tauri + Next.js)     │          │   (self-host or ignore)    │
│                         │          │                            │
│  CodeMirror 6 editors   │          │  api-gateway (HTTP :8080)  │
│  SQLite + .md files     │  ⇄ HTTP  │     ├─ identity-service    │
│  Local-first storage    │  cookie  │     ├─ scripts-service     │
│  Local AI provider      │   auth   │     ├─ collab-service      │
│                         │          │     ├─ billing-service     │
│                         │          │     ├─ workspace-service   │
│                         │          │     ├─ aisettings-service  │
└─────────────────────────┘          │     └─ notifications-svc   │
                                     │                            │
                                     │  Postgres / Redis / Kafka  │
                                     └────────────────────────────┘
```

**Client:** Next.js 16, React 19, TypeScript, Tailwind v4 + shadcn/ui,
CodeMirror 6 for live-preview markdown. Bundled with Tauri v2 for the
desktop build.

**Server:** Go microservices over gRPC behind a chi HTTP gateway.
PostgreSQL per service, Redis for JWT blocklist + rate-limiting, Kafka for
async domain events with a transactional outbox.

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the service tour, boundaries,
and how to add a new service.

Operators enabling Inkwell-supplied AI should follow the
[managed-AI runbook](./server/docs/managed-ai-operations.md). Managed providers
stay hidden until their server-side key is configured.

---

## Develop

```sh
# Desktop dev loop — fastest
cd client && npm install
npm run tauri:dev          # Next dev + Tauri window, no servers needed

# Full web stack (optional)
cp .env.example .env
task setup                 # dev tool deps
task fresh                 # docker build + migrations + up
```

The web client ends up at `http://localhost:3000`, the gateway at `:8080`.
See the [Taskfile][taskfile] for the other targets.

[taskfile]: ./Taskfile.yml

---

## Repository layout

```
client/
  app/                    Next.js routes ((private) / (public))
  components/             editors, beat board, settings, UI kit
  lib/storage/            Storage abstraction (local SQLite + remote HTTP)
  src-tauri/              Rust shell, migrations, capabilities, icons
server/
  cmd/                    one main.go per service
  internal/               service layers (domain/repo/service/handler)
  pkg/                    shared Go packages (events, outbox, redis, quota…)
  proto/                  gRPC contracts — source of truth
packaging/arch/           AUR PKGBUILD for `inkwell-yard-bin`
.github/workflows/        CI + release pipelines
```

---

## Status

Inkwell is pre-1.0. The desktop build is the primary surface and is
considered usable day-to-day. The hosted stack works and can be self-hosted,
but we don't run a public hosted service yet and paid plans aren't on sale. See
[PLANNING.md][plan] for the active tracker.

[plan]: ./PLANNING.md

---

## Contributing

Issues and pull requests welcome. Before opening a PR, skim
[CONTRIBUTING.md](./CONTRIBUTING.md) for the service boundaries and
conventions. For release operations see [RELEASING.md](./RELEASING.md).

Brand voice, palette, and logo rules live in [BRANDBOOK.md](./BRANDBOOK.md).

---

## License

[PolyForm Shield 1.0.0](./LICENSE) © Inkwell contributors.

Free to use, study, modify, and share for any purpose — personal projects,
freelance/commercial writing, and internal use at a company or org all
qualify, no revenue or seat limits. The one thing it rules out is
**competing use**: offering Inkwell, or a hosted/managed service built on
it, to other people as a substitute for Inkwell itself or for the hosting
plans, workspaces, and org/admin features we sell. Source-available, not
OSI open source — this restriction is exactly what that label would
prohibit.

Full terms at
[polyformproject.org/licenses/shield/1.0.0](https://polyformproject.org/licenses/shield/1.0.0).
