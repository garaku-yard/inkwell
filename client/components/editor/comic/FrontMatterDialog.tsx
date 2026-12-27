"use client"

import { useState } from "react"
import { FileText } from "lucide-react"

import { castWithSpeakers, readFrontMatter, type ComicFrontMatter } from "@/lib/comic/front-matter"
import type { ProjectMetadata } from "@/lib/project-metadata"
import type { Scene } from "@/services/project"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog, DialogScrollContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"

interface Props {
  title: string
  metadata: ProjectMetadata | undefined
  /** The script's pages, to list who speaks. */
  pages: Scene[]
  onSave: (matter: ComicFrontMatter) => Promise<void>
}

/** Edits the title, cast and recap pages. The title itself is the project title. */
export function FrontMatterDialog({ title, metadata, pages, onSave }: Props) {
  const [open, setOpen] = useState(false)
  const [matter, setMatter] = useState<ComicFrontMatter>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const changeOpen = (nextOpen: boolean) => {
    if (nextOpen) {
      setMatter(readFrontMatter(metadata))
      setError("")
    }
    setOpen(nextOpen)
  }

  const update = (field: keyof ComicFrontMatter, value: string) => setMatter((current) => ({ ...current, [field]: value }))

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError("")
    try {
      await onSave(matter)
      setOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't save the front matter.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs">
          <FileText className="h-3.5 w-3.5" /> Front matter
        </Button>
      </DialogTrigger>
      <DialogScrollContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Front matter</DialogTitle>
          <DialogDescription>
            Printed before page one of {title || "this script"}. Cast and recap each get their own page, and anything left empty is skipped.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void save(event)} className="grid gap-3">
          <label className="grid gap-1 text-sm">Issue
            <Input value={matter.issue ?? ""} onChange={(event) => update("issue", event.target.value)} placeholder="Issue 1 of 4" />
          </label>
          <label className="grid gap-1 text-sm">Credits
            <Textarea value={matter.credits ?? ""} onChange={(event) => update("credits", event.target.value)} rows={3} placeholder="One per line, such as Writer: Ada Brook" />
          </label>
          <label className="grid gap-1 text-sm">Draft
            <Input value={matter.draft ?? ""} onChange={(event) => update("draft", event.target.value)} placeholder="First draft, 27 December 2026" />
          </label>
          <label className="grid gap-1 text-sm">Contact
            <Textarea value={matter.contact ?? ""} onChange={(event) => update("contact", event.target.value)} rows={2} placeholder="Name, email or representation" />
          </label>
          <div className="grid gap-1 text-sm">
            <div className="flex items-center justify-between">
              <label htmlFor="comic-cast">Cast</label>
              <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => update("cast", castWithSpeakers(matter.cast, pages))}>
                Add everyone who speaks
              </Button>
            </div>
            <Textarea id="comic-cast" value={matter.cast ?? ""} onChange={(event) => update("cast", event.target.value)} rows={4} placeholder="One per line, such as MARA: the pilot, forties" />
          </div>
          <label className="grid gap-1 text-sm">Recap
            <Textarea value={matter.recap ?? ""} onChange={(event) => update("recap", event.target.value)} rows={4} placeholder="The story so far" />
          </label>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save front matter"}</Button>
          </DialogFooter>
        </form>
      </DialogScrollContent>
    </Dialog>
  )
}
