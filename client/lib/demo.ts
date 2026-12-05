/**
 * The browser demo build (`npm run build:demo`).
 *
 * The demo is the desktop app's local-first storage running entirely in the
 * visitor's browser: SQLite compiled to WebAssembly, persisted to IndexedDB,
 * no account and no server. It exists so people can try the editors from a
 * link before installing anything. See `lib/storage/local/browser-db.ts`.
 */

/** True only in the static demo bundle. Inlined at build time. */
export const IS_DEMO = process.env.NEXT_PUBLIC_BUILD_TARGET === "demo"

/** Where the demo banner sends people who want the real thing: the website's
 *  download page, which picks the right installer for their system. Override at
 *  build time (e.g. to a local copy of the site) with
 *  NEXT_PUBLIC_DESKTOP_DOWNLOAD_URL. */
export const DESKTOP_DOWNLOAD_URL =
  process.env.NEXT_PUBLIC_DESKTOP_DOWNLOAD_URL || "https://inkwell.garakuyard.com/download/"
