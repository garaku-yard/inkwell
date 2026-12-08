/**
 * The one way an export leaves the app.
 *
 * On the web the browser owns downloads, so an anchor click is right: the
 * browser shows its own progress and lets the writer find the file. In the
 * desktop webview (WebKitGTK) nothing intercepts that click, so files used to
 * land in ~/Downloads with no prompt and no sign they had been written. The
 * desktop path asks where to save and writes the file; useExportToast then
 * says where it went.
 *
 * The dialog plugin adds the chosen path to the fs scope, so the write needs
 * no extra grant.
 */

import { isTauri } from "@tauri-apps/api/core"
import { toast } from "@/hooks/use-toast"

export type ExportContent = string | Uint8Array

function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".")
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : ""
}

export function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

function downloadInBrowser(filename: string, content: ExportContent, mime: string): void {
  const blob = new Blob([content as BlobPart], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

async function saveOnDesktop(filename: string, content: ExportContent): Promise<string | null> {
  const [{ save }, { writeFile, writeTextFile }, { downloadDir, join }] = await Promise.all([
    import("@tauri-apps/plugin-dialog"),
    import("@tauri-apps/plugin-fs"),
    import("@tauri-apps/api/path"),
  ])
  const ext = extensionOf(filename)
  let defaultPath = filename
  try {
    defaultPath = await join(await downloadDir(), filename)
  } catch {
    // No resolvable Downloads folder: the dialog opens in its own default.
  }
  let path = await save({
    title: "Export",
    defaultPath,
    filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined,
  })
  if (!path) return null
  // GTK doesn't add the filter's extension to a bare typed name.
  if (ext && !extensionOf(fileNameOf(path))) path = `${path}.${ext}`
  if (typeof content === "string") await writeTextFile(path, content)
  else await writeFile(path, content)
  return path
}

export async function revealInFolder(path: string): Promise<void> {
  try {
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener")
    await revealItemInDir(path)
  } catch (error) {
    toast({ title: "Couldn't open the folder", description: String(error), variant: "destructive" })
  }
}

/** What happened to an export: written to a path the writer chose (desktop),
 *  handed to the browser as a download (web), or abandoned in the dialog. */
export type SaveResult =
  | { kind: "saved"; path: string }
  | { kind: "downloaded"; filename: string }
  | { kind: "cancelled" }

export function isSaveResult(value: unknown): value is SaveResult {
  return typeof value === "object" && value !== null && "kind" in value &&
    ["saved", "downloaded", "cancelled"].includes((value as { kind: unknown }).kind as string)
}

/**
 * Saves an export: a Save dialog on desktop, a browser download on the web.
 * Shows nothing itself; useExportToast turns the result into the one message
 * the writer sees. Rejects when the write fails.
 */
export async function saveExport(filename: string, content: ExportContent, mime: string): Promise<SaveResult> {
  if (!isTauri()) {
    downloadInBrowser(filename, content, mime)
    return { kind: "downloaded", filename }
  }
  const path = await saveOnDesktop(filename, content)
  return path ? { kind: "saved", path } : { kind: "cancelled" }
}
