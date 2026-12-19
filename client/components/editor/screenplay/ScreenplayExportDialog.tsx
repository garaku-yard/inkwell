"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogScrollContent, DialogTitle } from "@/components/ui/dialog"
import type { ScreenplaySubmissionOptions } from "@/lib/export/screenplay-pdf"
import type { TitlePage } from "@/lib/project-metadata"

export function ScreenplayExportDialog({ open, onOpenChange, onExport, titlePage, latestRevision }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onExport: (options: ScreenplaySubmissionOptions) => void
  /** The saved title page, summarised so the writer can check it first. */
  titlePage: TitlePage
  /** The newest revision's colour, when the script has revisions. */
  latestRevision?: string
}) {
  const [anonymous, setAnonymous] = useState(false)
  const [revisionMarks, setRevisionMarks] = useState(true)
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
        {latestRevision && (
          <label className="flex items-center gap-3"><Checkbox checked={revisionMarks} onCheckedChange={checked => setRevisionMarks(checked === true)} />Revision marks: {latestRevision} asterisks, page headers and the revision list on the title page</label>
        )}
      </div>
      <DialogFooter><Button onClick={() => { onExport({ anonymous, revisionMarks: latestRevision ? revisionMarks : false }); onOpenChange(false) }}>Export PDF</Button></DialogFooter>
    </DialogScrollContent>
  </Dialog>
}
