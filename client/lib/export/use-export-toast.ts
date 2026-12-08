/**
 * Wraps an export call so the writer gets exactly one message about it.
 *
 * Exporters save through `saveExport` (lib/export/save-file) and return its
 * SaveResult, so the message can say what really happened:
 * - saved (desktop): the file name and full path, with "Show in folder";
 * - downloaded (web): the browser took the file, named as it was offered;
 * - cancelled: the writer closed the Save dialog, so nothing is said.
 *
 * `run` must return (or await) the exporter's promise. If it resolves before
 * the file is written, the message would arrive before the dialog does.
 * A thrown error becomes a destructive "Export failed" toast.
 */

import { createElement, useCallback } from "react"

import { useToast } from "@/hooks/use-toast"
import { fileNameOf, isSaveResult, revealInFolder } from "@/lib/export/save-file"

/** Fallback filename for exporters that don't report a SaveResult. Mirrors
 *  the slug rule most exporters in this folder use. */
function downloadFilename(projectTitle: string, extension: string): string {
  const slug = projectTitle.replace(/[^a-z0-9]/gi, "_").toLowerCase() || "export"
  return `${slug}.${extension}`
}

export interface RunExportOptions {
  /** File extension without the leading dot (`fdx`, `epub`, `cbz`). */
  extension: string
  /** Project title, for the fallback filename in the message. */
  projectTitle: string
  /** The export call. Return its promise so the message waits for the save. */
  run: () => unknown
}

export function useExportToast() {
  const { toast } = useToast()

  return useCallback(
    async (opts: RunExportOptions) => {
      try {
        const result = await opts.run()
        if (isSaveResult(result)) {
          if (result.kind === "cancelled") return
          if (result.kind === "saved") {
            const { path } = result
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
            return
          }
          toast({ title: "Exported", description: `Saved as ${result.filename}` })
          return
        }
        toast({
          title: "Exported",
          description: `Saved as ${downloadFilename(opts.projectTitle, opts.extension)}`,
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        toast({
          title: "Export failed",
          description: message,
          variant: "destructive",
        })
      }
    },
    [toast],
  )
}
