"use client"

import { useMemo, useState } from "react"
import { BookOpen } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"
import { PAGE_LAYOUTS, pageFlow, type FlowPage } from "@/lib/comic/pages"
import { cn } from "@/lib/utils"
import type { Scene } from "@/services/project"

interface Props {
  pages: Scene[]
  /** Goes to a page in the script. */
  onOpenPage: (id: string) => void
}

/** The script as facing pages, to judge what each page turn reveals. */
export function PageFlowDialog({ pages, onOpenPage }: Props) {
  const [open, setOpen] = useState(false)
  const openings = useMemo(() => (open ? pageFlow(pages) : []), [open, pages])

  const card = (page: FlowPage, side: "left" | "right" | "both") => {
    // The half of a split spread that falls after the turn.
    const continued = page.splitByTurn && side === "left"
    const text = side === "right" ? page.endsOn : page.opensOn
    return (
      <button
        type="button"
        onClick={() => { setOpen(false); onOpenPage(page.id) }}
        className={cn(
          "flex min-h-32 flex-col gap-1 rounded-sm border bg-card p-3 text-left text-sm outline-none hover:border-foreground/40 focus-visible:ring-1 focus-visible:ring-ring",
          side === "both" && "col-span-2",
        )}
      >
        <span className="font-medium">
          {page.label}
          {page.layout !== "standard" && (
            <span className="font-normal text-muted-foreground"> · {PAGE_LAYOUTS.find((item) => item.id === page.layout)?.label}</span>
          )}
        </span>
        {page.title && <span>{page.title}</span>}
        {continued ? <span className="text-xs text-muted-foreground">Continued from the page before</span> : (
          <span className="text-xs text-muted-foreground">
            {page.panels} {page.panels === 1 ? "panel" : "panels"}, {page.words} {page.words === 1 ? "word" : "words"}
          </span>
        )}
        {page.splitByTurn && !continued && (
          <span className="text-xs text-amber-700 dark:text-amber-400">A page turn splits this spread</span>
        )}
        {text && !page.splitByTurn && (
          <span className="mt-auto pt-2 text-xs">
            <span className="text-muted-foreground">{side === "right" ? "Before the turn: " : "After the turn: "}</span>
            <span className="line-clamp-2">{text}</span>
          </span>
        )}
      </button>
    )
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs">
          <BookOpen className="h-3.5 w-3.5" /> Page flow
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[min(85vh,720px)] flex-col sm:max-w-[680px]">
        <DialogHeader>
          <DialogTitle>Page flow</DialogTitle>
          <DialogDescription>Facing pages as a reader sees them in print, starting with page 1 on the right.</DialogDescription>
        </DialogHeader>
        {openings.length === 0 ? <p className="text-sm text-muted-foreground">No pages yet.</p> : (
          <ol className="min-h-0 space-y-4 overflow-y-auto p-1">
            {openings.map(({ left, right }, index) => (
              <li key={index} className="grid grid-cols-2 gap-1">
                {left && left === right ? card(left, "both") : (
                  <>
                    {left ? card(left, "left") : <span />}
                    {right ? card(right, "right") : <span />}
                  </>
                )}
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  )
}
