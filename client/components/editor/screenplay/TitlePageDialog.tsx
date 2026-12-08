"use client"

import { useState } from "react"
import { FileText } from "lucide-react"

import { readTitlePage, type ProjectMetadata, type TitlePage } from "@/lib/project-metadata"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog, DialogScrollContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"

interface Props {
  title: string
  metadata: ProjectMetadata | undefined
  onSave: (titlePage: TitlePage) => Promise<void>
}

/** Edits the screenplay's title page. The title itself is the project title;
 *  everything else is saved with the project and used by PDF and FDX export. */
export function TitlePageDialog({ title, metadata, onSave }: Props) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState<TitlePage>(() => readTitlePage(metadata))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const changeOpen = (nextOpen: boolean) => {
    if (nextOpen) {
      setPage(readTitlePage(metadata))
      setError("")
    }
    setOpen(nextOpen)
  }

  const update = (field: keyof TitlePage, value: string) => setPage((current) => ({ ...current, [field]: value }))

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError("")
    try {
      await onSave(page)
      setOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't save the title page.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs">
          <FileText className="h-3.5 w-3.5" /> Title page
        </Button>
      </DialogTrigger>
      <DialogScrollContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Title page</DialogTitle>
          <DialogDescription>
            Printed before page one of {title || "this script"} in PDF and Final Draft exports. Rename the script to change its title.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void save(event)} className="grid gap-3">
          <label className="grid gap-1 text-sm">Credit
            <Input value={page.credit ?? ""} onChange={(event) => update("credit", event.target.value)} placeholder="Written by" />
          </label>
          <label className="grid gap-1 text-sm">Authors
            <Textarea value={page.authors ?? ""} onChange={(event) => update("authors", event.target.value)} rows={2} placeholder="One name per line" />
          </label>
          <label className="grid gap-1 text-sm">Source
            <Input value={page.source ?? ""} onChange={(event) => update("source", event.target.value)} placeholder="Based on the novel by…" />
          </label>
          <label className="grid gap-1 text-sm">Draft
            <Input value={page.draftDate ?? ""} onChange={(event) => update("draftDate", event.target.value)} placeholder="First draft, 8 December 2026" />
          </label>
          <label className="grid gap-1 text-sm">Contact
            <Textarea value={page.contact ?? ""} onChange={(event) => update("contact", event.target.value)} rows={3} placeholder="Name, email, phone or representation" />
          </label>
          <label className="grid gap-1 text-sm">Notes
            <Textarea value={page.notes ?? ""} onChange={(event) => update("notes", event.target.value)} rows={2} placeholder="Registration or copyright line" />
          </label>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save title page"}</Button>
          </DialogFooter>
        </form>
      </DialogScrollContent>
    </Dialog>
  )
}
