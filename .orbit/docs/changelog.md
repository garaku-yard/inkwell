# Changelog

> The narrative history — what shipped and why. **Append-only**: add entries at
> the top; don't rewrite the past. Grouped by theme rather than exact dates
> (much of this predates the docs migration and is reconstructed from the prior
> handoff notes + git history). The live status matrix is
> [PLANNING.md](../../PLANNING.md); forward intent is [roadmap.md](./roadmap.md).

## Hosted plans and organizations are ready to test (unreleased)

Paid plans now work from checkout to cancellation in Paddle's sandbox. Changing
plan or seats shows the exact cost first and changes the same subscription, and
purchased seats are kept when members come and go. You can switch between
monthly and yearly billing, or cancel and change your mind before the period
ends, in Settings → Billing. Nothing is on sale yet.

An organization becomes read-only when its owner's Business plan ends, after 14
days' grace for a failed payment. Its projects can still be opened and exported.
Deleting organizations that stay unpaid for 6 months is built but off by
default, and the owner is emailed 30 and 7 days before.

Deleting your account now ends a paid plan straight away and erases everything
it held after 30 days: projects, comments, AI keys, notifications and billing
records. Before this only the login was removed. An account that belongs to an
organization is managed by it, so an admin has to remove you first. An owner can
make another member the owner and then leave. Deleting an organization now
deletes its projects from the server as well.

Organization admins can no longer make anyone an owner or demote the owner, and
the older workspace routes now check membership and role.

The Terms, Privacy, Refund and Licenses pages now describe what the hosted
service does today. They name the right license and a contact address we run.

## v0.10.1 carries revisions and locked pages to Final Draft

Screenplays now keep their production details when they move between Inkwell and
Final Draft. Revision colours and dates, the marks on changed lines, locked page
numbers and omitted scenes go out in the FDX file and come back when you import
it from the dashboard. Pages like 12A are not written to the file; Inkwell works
them out again. Importing into a script you already have open brings in the
scenes and lines only. This was built from files saved by Final Draft but has not
been tried in Final Draft itself, so check your first export.

Your page count may change. A long action paragraph now breaks across PDF pages
after a sentence, instead of moving to the next page whole. Most scripts print
slightly shorter, and lengths in reports change with them.

Locking pages no longer adds pages. Before, locking a script you had not edited
could leave nearly empty pages like 3A. If your pages are already locked, most
of those extra pages go away. One case can go the other way: an action paragraph
longer than a page can add an A page to a script locked earlier. If you have
already sent out a locked script, compare a new PDF with the one you sent.

Also fixed:

- Dropping a picture on the Beat Board now adds it on desktop.
- A scene heading no longer sits alone at the foot of a page when the scene
  opens with dialogue.
- Importing a Final Draft or .iw file from the dashboard opens the new project.
- Importing a .iw file, including one from a Google Drive backup, keeps revision
  marks, comic balloon types and locked pages. Files you have already saved bring
  back their marks and types, but their pages open unlocked.
- Script notes in a Final Draft file no longer end up inside the line they were
  attached to.

## v0.10.0 takes comics into production and keeps up with typing

Comic scripts now carry what an artist and a letterer need. Balloons, captions
and sound effects are numbered on each page, and a balloon or caption can have a
type, such as whisper, thought or locator. A page can be a splash or a
double-page spread, and Page flow shows which pages face each other and warns
when a page turn splits a spread. You can move and delete pages; a deleted page
can't be brought back. Front matter adds credits, a cast list and a recap, and
notes to the artist or letterer stay out of the lettering count. PDF, Word and
plain text exports include all of it, and plain text no longer drops pages,
panels, captions and sound effects.

Typing keeps up in long comics, poetry collections, rulebooks and interactive
fiction. Before, each letter redrew far more than the line you were on, and a
held Backspace could run on for seconds after you let go.

The Beat Board has two looks, index cards and tinted paper, and arrows between
beats now curve. Adding a picture to a beat works on desktop without a server.

If you write interactive fiction, renaming a passage now saves every link to it.
Before, some links could go back to the old name after you reopened the story.
Links that already broke this way are not repaired.

Also fixed:

- Rename Project no longer replaces your description with a film type.
- Choosing from the slash menu or link suggestions with Enter no longer adds an
  empty line.
- Organizations can have a photo again.
- A new install no longer sometimes opens on the sign-in page with no workspaces.

Agents connected to Inkwell can now create projects in an organization.

## v0.9.2 keeps screenplay scenes whole and gets Inky reading your notes

If you write screenplays, update to this version. Turning a scene heading into
another kind of line made that scene's lines disappear until you reopened the
script, which then showed the heading twice. The lines now join the scene above
and keep their comments. The first heading in a script stays a heading, because
there is no scene above it. A script that already shows a heading twice is not
repaired.

Inky's Knowledge index now works on desktop. Connect a vault to a project, build
the index, and Inky can find notes by meaning, not just by title. Before, it
always finished with 0 notes and no error. The first build downloads a 22 MB
model, and after that indexing works offline. Indexing runs on your computer.
When you chat, the passages that match your question are sent to your AI
provider with it, and the Knowledge window now says so.

In the Linux AppImage, a second caret no longer appears under the toolbar after
you switch vault notes.

## v0.9.1 protects vault notes and follows edits made elsewhere

If you keep a vault, update to this version. Pressing Ctrl+Z right after
switching notes could replace the note you had just opened with the text of the
one before it, and autosave then saved that to disk. Each note now has its own
undo history, which starts when you open it.

Notes you edit outside Inkwell now show up on their own. Change a file in
another editor, pull with git, or let sync or an agent write to the folder, and
the open note, the sidebar and the backlinks catch up. This was always meant to
work on desktop, but it never did.

Text you have not saved yet is never replaced. If the same note changes
elsewhere while you are typing in it, your version is the one that is kept.

Opening a note with Windows line endings no longer rewrites the file.

## v0.9.0 keeps every line and takes screenplays into production

Your writing is safer. Autosave could drop a line when you typed in one and
moved quickly to the next, or left the editor before it had saved; every line
now saves on its own. Lines and scenes keep their order after you insert or
delete, and projects where two of them shared a position are repaired the first
time you open this version.

Writing also feels quicker. In prose and screenplay, Enter adds the line at
once, and Backspace on an empty line puts the cursor at the end of the line
above. Typing in long chapters and drawing, resizing or typing on the Beat
Board redraw only what changed. Vault sync no longer rereads the whole folder
while the server is unreachable.

A deleted vault is now really let go. Its cloud sync stayed on, so Inkwell kept
reading the folder, which slowed the app down, and could have uploaded files
from it. Your files in that folder are not touched.

Screenplay is ready for production drafts. Scenes can be numbered and locked,
with added scenes lettered (12A) and deleted ones kept as OMITTED. Pages can be
locked too, so later pages keep their numbers. Changes are marked in the
standard revision colours, and clicking an asterisk shows what the line said
before. Reports list every scene, character and location with lengths in
eighths of a page, and save as CSV.

Screenplay also gains a saved title page, dual dialogue and automatic (CONT'D).
Final Draft files with dual dialogue no longer import every line twice, and
lyrics and sequences no longer vanish from PDF and FDX. FDX does not carry
revisions or locked pages yet. Pressing Enter twice adds the next scene right
after the one you are in, not at the end of the script.

Wrapped poem lines keep their hanging indent in Microsoft Word, and comments in
Interactive Fiction attach to the block you are in.

This version updates your local database, and older versions can't open it
afterwards. If you might go back, copy the database file first.

## v0.8.0 names Inky and asks where exports go

The writing assistant has a name: Inky. The panel, the toolbar toggle, the
knowledge dialog and the AI settings all use it, and it still works with your
own OpenAI, Anthropic or Gemini key.

Desktop exports now ask where to save. Every format, from manuscript PDF and
DOCX to EPUB, FDX, Twee and .iw, opens the system's own save dialog in your
Downloads folder with the name filled in. After saving, one message names the
file and offers Show in folder. Cancelling says nothing, and a failed write
says so instead of claiming success. Before this, files landed silently in
~/Downloads.

Text color now reaches every format. Screenplay PDF keeps colored runs through
word wrap, (MORE)/CONT'D and parentheticals, and FDX writes and reads Final
Draft's color attribute, so color survives a round trip. On Linux the text
color picker and every dropdown are now drawn in Inkwell's own style instead
of unthemed GTK popups, and colored scene headings no longer show raw markup
in the Screenplay sidebar.

The Beat Board follows the pointer while you move or resize a beat and snaps
on release. A second edit within a moment of the first no longer overwrites
it, and removing a connection takes it off the board at once.

In Interactive Fiction, Inky and MCP clients can now create triggers directly
instead of leaving trigger-shaped prose to finish by hand, and Play explains
which event and action failed in writer-facing terms. MCP's read_scene now
gives each element's id and its visible text, so tools like set_text_color
can target the right words.

dompurify, pulled in by the PDF exporter, moves past two template-bypass
advisories, and the client's dev tooling clears its minimatch and ws alerts.

## v0.7.0 closes the dependency advisories across client, desktop and server

A studio-wide dependency audit found no compromised packages, but several
advisories sat on paths Inkwell actually runs. The client moves to Next.js
16.4.3, past two unauthenticated remote-code-execution advisories in image
optimization and `use cache`, and its production audit is clean again. The
desktop updater moves to `zip` 9, whose fixes stop an update archive writing
outside its destination, alongside patched `rustls` and `tokio`. The server
moves to Go 1.27 with `x/net` 0.62, which fixes the HTTP/2 framing bugs reached
through gRPC and the Paddle client, including an HPACK race that could crash
the server. `rust-version` now states the 1.90 that Tauri already required.

## Interactive Fiction Play now runs the story authors wrote

Play now executes typed variable assignments and conditional branches through
the same small expression dialect used by the SugarCube exporter. Story tools
add an explicit start passage, typed initial variables, passage tags and colors,
named reproducible entry states, a live variable watch, execution history, and
diagnostics for syntax, broken links, dead ends, unreachable passages,
undefined variables, impossible conditions, and duplicate passage names.
Renaming a passage rewrites exact inbound link targets in the editor, desktop
MCP, and hosted Writing Buddy paths.

Twee output is deterministic, carries initial state and passage metadata, and
round-trips Inkwell-authored `set` and `if` elements on import. The supported
dialect and SugarCube mapping are recorded in
[the runtime contract](./reference/interactive-fiction-runtime.md). This closes
Orbit #405.

## Character profiles work locally, in the cloud, and through writing tools

Character profiles now have the same create, list, read, update, and delete
path in desktop and hosted projects. The hosted path persists profiles in
PostgreSQL, checks the authenticated actor's project role on every operation,
and soft-deletes removed profiles. The shared AI tool contract exposes safe
character reads and approval-gated creates/updates to both the desktop MCP
bridge and hosted Writing Buddy, including stable traits, motivation, voice,
and relationship notes. Runtime values such as health, inventory, and story
flags remain Interactive Fiction variables.

HTTP, application, tool-contract, and gRPC boundary tests cover identity and
role propagation, case-insensitive lookup, duplicate prevention, partial
updates, explicit attribute clearing, and soft deletion. This closes Orbit
#410.

## Comic exports are scripts, not text disguised as page art

The Comic editor previously offered a `.cbz` whose archive contained plain-text
files. That mislabeled a writer-to-artist script as a finished page-art package
and depended on comic readers accepting entries they are not designed to
render. The export menu now produces dedicated comic-script PDF and DOCX files:
US-Letter title and script pages, numbered pages and panels, and distinct
formatting for descriptions, characters, dialogue, captions, sound effects,
and transitions. The DOCX is standards-based OOXML with named script styles so
an editor can restyle it after handoff. CBZ will return only if Inkwell gains
rendered or imported page artwork to package.

The byte renderers have focused tests, the complete client suite passes, both
PDF pages passed a rendered visual inspection, and LibreOffice independently
opened the DOCX and rendered it to PDF. This closes Orbit #406; richer comic
production metadata and workflow remain in #407.

## Organization ownership now survives desktop sync

The desktop project mapper and scripts-service sync pipeline now carry
`projects.org_id` through push, persistence, and pull. A boundary integration
test drives the public HTTP sync endpoint through gRPC into PostgreSQL and back,
closing the unverified server-side half recorded in ADR 0024 (Orbit #201).

## The agent asks first, and what it did can be undone

ADR 0025 said a mutating tool is declared as such *and confirmed*. Only the
declaring had shipped. The in-app chat was denied every destructive tool because
its loop had no way to ask a human anything, and the MCP bridge was handed the
full set on the strength of its clients prompting — an external program's good
manners standing in for a gate Inkwell owned. Stage 4 closes it
([decisions/0027](./decisions/0027-inkwell-owns-the-destructive-gate.md)): one
approval broker, both consumers, one modal that names what is about to go
("Delete \"The Briefing\" and its 4 elements") rather than a tool name and a
uuid. A request with nothing mounted to answer it refuses immediately; one
nobody answers expires after two minutes rather than blocking the loop forever.
The chat can now delete and rewrite, which it never could — the gate moved from
*which tools exist* to *what happens before one runs*.

Confirmation was never the whole problem, though. The expensive case is the call
the writer **approves** and then regrets, and no dialog prevents that. Every
destructive tool already soft-deleted — `scenes.delete` cascades `deleted_at` to
the scene's elements, `rewrite_scene` removes the old text only after committing
the replacement — so the rows were on disk the whole time with no way to reach
them. Migration 0016 adds `agent_undo`, a row per destructive call holding the
ids to restore and the ids to remove, and **Recent AI changes** in the Writing
Buddy header replays it. The journal never syncs; the restore it performs does.
Undo is deliberately not a tool: an agent that has just done the wrong thing is
the wrong thing to ask to reverse it.

## Sidebar and Play text stopped rendering bold

The passage list looked heavier in one project than another in the *same build*.
Measured rather than guessed: every shared region of the two screenshots was
byte-identical, so it was neither font nor theme nor DPI. The lists differed only
in whether they overflowed. Painting the scroller — the previous fix — holds only
until it scrolls, because WebKit then splits it into a container layer and a
scrolling-contents layer carrying the rows, and the background stays behind on
the container. Text without an opaque backdrop *in its own layer* degrades over
this deliberately-transparent window: 2.74px stems and 60% more ink, against
cores landing exactly on `rgb(105,98,92)` when it renders correctly. Rows now
carry their own background, which is the configuration the selected row always
had and which measured crisp in both. The IF **Play** view had the identical
shape and the textbook symptom — 0.0% colour fringing, the signature of the
grayscale fallback — fixed the same way on its inner page.

## Inkwell as a tool surface — and orgs without an account

The desktop's operations became **one registry** defined over `Storage`, with
two consumers: the in-app chat and an **MCP bridge hosted inside the running
Tauri app** ([decisions/0025](./decisions/0025-one-tool-registry-two-consumers.md)).
The chat could previously read exactly one note through a hard-coded
`if (call.name === "read_note")`; it can now list projects and scenes, read a
scene, search wired notes, create projects and scenes, append text and add
beats. Claude Code and Claude Desktop drive the same tools over a loopback
endpoint — `127.0.0.1` only, per-launch token, `0600` handshake file — with a
thin stdio shim that knows how to find the app and nothing about writing.

Scene text lands in each format's own element vocabulary (`paragraph` prose,
`ACTION` screenplay, `line` verse, `panel` comics, `choice` for an
interactive-fiction link line, mirroring what the twee importer produces when
reading one in). Writes were additive until `rename_scene`, `rewrite_scene`
and `delete_scene` arrived; `rewrite_scene` commits the replacement before
removing the old text, so a failure part-way leaves both versions rather than
neither. The tools that can take writing away are withheld from the in-app
chat, which has no way to ask first — the bridge offers them because its
clients prompt. Confirmation inside Inkwell itself is still owed (#202 stage 4).

**Organizations no longer need an account.** 0023 made them gateway-only,
reasoning an org is shared tenancy with nothing to model locally; that holds
for *membership* and not for grouping your own work, and it meant a
local-first app demanded a server to organise files on its own disk. An org is
now a local object a cloud account can extend
([decisions/0026](./decisions/0026-local-orgs-when-signed-out.md)) — no new
table, since the org workspace rows already existed and `projects.org_id`
already pointed at them. Inviting and seats still refuse locally, with the
real reason rather than "sign in".

Typography got three fixes found by measuring pixels rather than trusting the
eye: `antialiased` on `<body>` had subpixel antialiasing switched off
app-wide; the per-format editor fonts were being overridden by a migration
that mirrored a *non-choice* from the old single-font schema onto all seven
formats; and the interface font picker had never worked at all, because the
font variables sat on `<body>` while the property referencing them was set on
`<html>`, so every stack computed to invalid.

## Organizations on the desktop

Orgs became usable from the desktop build, which previously offered a "Create an
organization" form that could only fail: the local `Storage` rejected every org
call. The desktop now serves org *administration* — members, seats, invites —
from the gateway while everything else stays local SQLite
([decisions/0023](./decisions/0023-orgs-in-desktop-hybrid-storage.md)), and holds
org-owned **projects locally** in a new `projects.org_id` column, so creating one
needs no server and works offline like the rest of the app
([decisions/0024](./decisions/0024-org-projects-held-locally.md)). Before that
column existed the org id was silently dropped on insert, so a project made
inside an org became a personal one and vanished from the org it was made from.
Org projects reach other devices through the existing per-project sync, whose
pull path now round-trips `org_id`.

Alongside: the window titlebar no longer scrolls out of view on editor routes (an
`h-screen` shell inside a viewport-minus-titlebar container, which focus-driven
scrolling then pushed off the top), and an unreachable gateway now names the
origin it tried instead of surfacing WebKit's bare "Load failed".

## Real-time co-editing

Shipped a tiered live-collaboration stack over a WebSocket transport: per-project
room hubs, message protocol + presence, live element edits, Redis cross-instance
fan-out, a cluster-wide presence roster, reconnect resync, per-connection inbound
rate limiting, soft-lock presence highlights, and **remote carets** (Google-Docs-
style floating cursor + name flag, server-stamped, not persisted). Rolled across
IF → prose/poetry/comic/ttrpg → screenplay via a shared `useEditorRealtime`
hook, then deduped IF onto it. Durable advisory **edit-session locks** recorded
from the socket and surfaced as per-scene pips. Element edits are LWW; CRDT is a
later tier. **Browser-verified** two-participant on Prose + Screenplay.
[decisions/0019](./decisions/0019-realtime-tiered-lww-then-crdt.md).

## First-class organizations

Introduced organizations as a first-class multi-user tenant that **owns**
projects (Option B): org entity + member authorization, org-owned projects +
org-member access, org context in the client (storage, rail zone, dashboard
switch), seat enforcement + invites inbox + org settings, and owner-driven seat
expand/shrink. Ties into the Business billing tier.
[decisions/0018](./decisions/0018-org-model-option-b.md).

## Cloud sync (opt-in, desktop)

Built two sync engines, both server-verified end-to-end:

- **Row engine** — DB-backed projects, client-UUID authoritative, last-sync-wins,
  opt-in per project. Schema foundations (tombstones + `updated_at` both sides) →
  `SyncProject` RPC (apply-then-pull-excluding-pushed) → client engine +
  `SyncControl`/`SyncRunner` UX → "From cloud" pull for fresh devices. The
  original **full-snapshot push was found to silently lose cross-device edits**
  and was replaced with an incremental `sync_outbox` push — the crown-jewel
  correction. [decisions/0013](./decisions/0013-sync-client-uuid-lww.md),
  [0014](./decisions/0014-sync-incremental-outbox.md).
- **Vault file sync** — a separate path-keyed engine (server `vault_files` +
  `SyncVault`, client per-file content-hash manifest with an mtime/size
  fast-path; markdown + binary attachments; oversized-file skips surfaced).

Full mechanics: [reference/sync-engine.md](./reference/sync-engine.md). Remaining
gate: the two-device app-level round-trip on a running desktop build.

## Desktop account link + token auth

The Tauri build can optionally sign into a cloud account (token in the OS
keychain, replayed as `Authorization: Bearer`; token clients CORS/CSRF-exempt for
the `tauri://localhost` origin). Silent 24h→7d refresh. Never a forced gate — the
app runs fully offline and `me()` returns the local profile when unlinked.
[decisions/0017](./decisions/0017-optional-desktop-login.md).

## Open-core monetization (built, inert)

Admin-configurable Free/Pro/Business tiers, quota enforcement, per-seat billing
with auto-sync, Paddle checkout + webhooks (inert until `PADDLE_*` set),
managed-AI dispatch metered by tokens with per-tier monthly allowances, usage
display, admin subscription views, legal pages. Awaiting operator Paddle
onboarding. [decisions/0020](./decisions/0020-monetization-open-core-paddle.md).

## Editor convergence + per-format import

Brought all eight non-vault formats onto **one shared page surface** (A4 sheets
on a desk + margin tool rail; screenplay the lone US-Letter exception on the same
`PagedSheets`), deleting the bespoke screenplay `EditorPane` and top toolbar.
Shared `EditorSidebar` + `useEditorComments` across the simple editors, floating
`SaveStatusPill`, centered nav pills. Per-format **Import** in every editor header
(md/txt→prose+ttrpg, twee→IF, txt/cho→poetry, fdx→screenplay; lossless `.iw`→new
project). The editor canvas is codified as a brand surface (BRANDBOOK §8), pinned
by `PagedSheets.smoke.test.tsx`. [decisions/0016](./decisions/0016-iw-portable-project-file.md).

## Non-screenplay editor uplift

Brought Prose / Poetry / Comic / TTRPG / IF up to screenplay-class keyboard
parity: a generic `createElementNavigationKeymap` engine, arrow-nav +
backspace-on-empty delete, per-editor Tab cycling + digit shortcuts, IF
`[[`-autocomplete + create-on-Enter, TTRPG Notion-style `/` slash menu, plus
format-unique features (dice-table previews, stat-block templates, IF full-text
search + Twee export + runtime preview, comic panel jump + CBZ, ChordPro export,
prose EPUB). The `StableContentEditable` primitive fixed a cross-editor cursor-
jump bug. Engine + per-format config throughout — no `<BaseEditor>`.
[decisions/0012](./decisions/0012-engine-plus-config-over-baseeditor.md).

## BYO AI (end-to-end)

Every chat goes through a user-configured provider row. Desktop keys in the OS
keychain dispatch from the webview; hosted keys are AES-256-GCM-encrypted in the
new `aisettings-service` (AAD-bound to `(userID, rowID)`). Per-user rate limiting,
operator-allowlisted `openai_compatible`, mid-stream `{error}` NDJSON line +
friendly status-code mapping. **The legacy Python AI service was deleted** once
BYO became the only path. [decisions/0008](./decisions/0008-byo-key-ai-only.md),
[0009](./decisions/0009-openai-compatible-allowlist.md),
[0010](./decisions/0010-aes-gcm-key-vault.md).

## Vault category

CodeMirror 6 live-preview markdown, `[[wikilinks]]` (incl. pipe aliases +
click-to-create), backlinks panel with a SQL index, recursive filesystem watcher,
subfolder tree, local images via the asset protocol, settings dialog, inline
rename with wikilink sweep, hand-rolled force-directed graph view, `#tags` parser
+ filter panel, attachments (paperclip → `attachments/`). Vault-as-knowledge
(RAG) for non-vault projects: local embeddings, brute-force cosine, `read_note`
tool. [decisions/0006](./decisions/0006-vault-notes-as-files.md).

## Frontend SRP / dedup refactor

A large pass (~21 commits) decomposing the keystone editors (ScreenplayEditor
1057→585 LOC, VaultEditor 1415→806, AIChatPanel 555→129, etc.) into co-located
hook + render dirs, plus cross-component reuse that passed the rule of three
(`PaneSpinner`, `FullPageSpinner`, `EmptyEditorState`, `useProjectLoader`,
`useElementAutosave`). Five sites that looked shared but failed rule-of-three
stayed inline.

## Tauri desktop app

Full desktop shell: Next.js static export, SQLite storage, dialog/fs/sql/opener
plugins, asset protocol, branded icons, a custom frameless transparent themed
titlebar ([decisions/0005](./decisions/0005-frameless-themed-titlebar.md)),
`.fdx` file association + open-file handler, GitHub Actions CI + matrix release
pipeline, Arch AUR PKGBUILD.

## Releases

**v0.2.0, v0.2.1, v0.2.2, v0.2.3** shipped to GitHub Releases (Windows + Linux
bundles via the GH Actions matrix). v0.2.3 added the vault graph view + `#tags`.

## Security / correctness hardening

Sub-resource authorization (every beat/lane/connection/outline/element mutation
resolved to its **real** owning project — no `uuid.Nil` bypass); JWT secret
alignment; SQL-parametric everywhere; scoped CORS; admin role gate; per-user AI
rate limiter; identity **Model B** (`username#tag`,
[decisions/0011](./decisions/0011-identity-model-b.md)); vault orphaned-index
reconcile; storage-boundary nil coercion fixing the recurring `.trim()` crash.
