"use client"

import { useState } from "react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

export interface PageToDelete {
  id: string
  /** "Page 4" or "Pages 2-3". */
  label: string
  title: string
  panels: number
  comments: number
}

interface Props {
  page: PageToDelete | null
  /** Closes the dialog. Also called after deleting. */
  onClose: () => void
  onDelete: (id: string) => void
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`

/** Asks before deleting a page that has something on it. */
export function DeletePageDialog({ page: asked, onClose, onDelete }: Props) {
  // The last page asked about, so the text stays while the dialog fades out.
  const [page, setPage] = useState(asked)
  if (asked && asked !== page) setPage(asked)
  const contents = page && [
    page.panels > 0 && count(page.panels, "panel"),
    page.comments > 0 && count(page.comments, "comment"),
  ].filter(Boolean).join(" and ")
  return (
    <AlertDialog open={asked !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {page?.label.toLowerCase()}?</AlertDialogTitle>
          <AlertDialogDescription>
            {page?.title && `“${page.title}” `}
            {page?.title ? "and everything" : "Everything"} on the page{contents ? `, including ${contents},` : ""} will be deleted. This can’t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose}>Keep page</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => { onClose(); if (asked) onDelete(asked.id) }}
          >
            Delete page
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
