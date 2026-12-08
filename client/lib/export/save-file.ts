/**
 * The one way an export leaves the app.
 *
 * On the web the browser owns downloads, so an anchor click is right: the
 * browser shows its own progress and lets the writer find the file. In the
 * desktop webview (WebKitGTK) nothing intercepts that click, so files used to
 * land in ~/Downloads with no prompt and no sign they had been written. The
 * desktop path asks where to save, writes the file, and says where it went.
 *
 * The dialog plugin adds the chosen path to the fs scope, so the write needs
 * no extra grant.
 */

import { createElement } from "react"
import { isTauri } from "@tauri-apps/api/core"
import { toast } from "@/hooks/use-toast"

export type ExportContent = string | Uint8Array

function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".")
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : ""
}

function fileNameOf(path: string): string {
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
  const path = await save({
    title: "Export",
    defaultPath,
    filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined,
  })
  if (!path) return null
  if (typeof content === "string") await writeTextFile(path, content)
  else await writeFile(path, content)
  return path
}

async function revealInFolder(path: string): Promise<void> {
  try {
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener")
    await revealItemInDir(path)
  } catch (error) {
    toast({ title: "Couldn't open the folder", description: String(error), variant: "destructive" })
  }
}

/**
 * Saves an export. Desktop: Save dialog, then a toast naming the file with a
 * "Show in folder" action. Web: a normal browser download.
 *
 * Resolves to the saved path on desktop, null when the writer cancels or on
 * the web. Never rejects: a failed write is reported in a toast.
 */
export async function saveExport(filename: string, content: ExportContent, mime: string): Promise<string | null> {
  if (!isTauri()) {
    downloadInBrowser(filename, content, mime)
    return null
  }
  try {
    const path = await saveOnDesktop(filename, content)
    if (!path) return null
    toast({
      title: `Saved ${fileNameOf(path)}`,
      description: path,
      action: createElement(
        "button",
        {
          type: "button",
          onClick: () => void revealInFolder(path),
          className: "justify-self-start text-sm font-medium text-foreground underline underline-offset-4 hover:text-primary",
        },
        "Show in folder",
      ),
    })
    return path
  } catch (error) {
    toast({ title: `Couldn't save ${filename}`, description: String(error), variant: "destructive" })
    return null
  }
}
