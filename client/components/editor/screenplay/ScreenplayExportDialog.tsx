"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogScrollContent, DialogTitle } from "@/components/ui/dialog"
import type { ScreenplaySubmissionOptions } from "@/lib/export/screenplay-pdf"
import type { TitlePage } from "@/lib/project-metadata"

export function ScreenplayExportDialog({ open, onOpenChange, onExport, titlePage }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onExport: (options: ScreenplaySubmissionOptions) => void
  /** The saved title page, summarised so the writer can check it first. */
  titlePage: TitlePage
}) {
  const [anonymous, setAnonymous] = useState(false)
  const authors = titlePage.authors?.split(/\r?\n/).filter(Boolean).join(", ")
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogScrollContent className="sm:max-w-[500px]">
      <DialogHeader>
        <DialogTitle>Screenplay submission PDF</DialogTitle>
        <DialogDescription>The title page comes from Title page in the toolbar. Some submissions require an anonymous copy.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 text-sm">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-muted-foreground">
          <dt>Authors</dt><dd>{anonymous ? "Left out" : authors || "None yet"}</dd>
          <dt>Contact</dt><dd>{anonymous ? "Left out" : titlePage.contact ? "Included" : "None yet"}</dd>
          <dt>Draft</dt><dd>{titlePage.draftDate || "None yet"}</dd>
        </dl>
        <label className="flex items-center gap-3"><Checkbox checked={anonymous} onCheckedChange={checked => setAnonymous(checked === true)} />Anonymous copy: leave out authors, credit, contact and notes</label>
      </div>
      <DialogFooter><Button onClick={() => { onExport({ anonymous }); onOpenChange(false) }}>Export PDF</Button></DialogFooter>
    </DialogScrollContent>
  </Dialog>
}
