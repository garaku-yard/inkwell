"use client"

import { useEffect, useMemo, useRef, useState } from "react"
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
  /** Moves a page to a place in the script, counted from 0. */
  onMovePage: (id: string, toIndex: number) => void
}

/** How far the pointer goes before a press is a drag and not a click. */
const DRAG_START = 5
/** How close to the list's edge a drag scrolls it. */
const SCROLL_EDGE = 48

/** The script as facing pages, to judge what each page turn reveals. */
export function PageFlowDialog({ pages, onOpenPage, onMovePage }: Props) {
  const [open, setOpen] = useState(false)
  const openings = useMemo(() => (open ? pageFlow(pages) : []), [open, pages])

  // Pointer events rather than HTML drag and drop, which the desktop webview
  // takes over on some systems.
  const press = useRef<{ id: string; x: number; y: number; dragged: boolean } | null>(null)
  const [drag, setDrag] = useState<{ id: string; over: string | null } | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  // Set by a keyboard move, whose card is drawn again somewhere else.
  const refocus = useRef<string | null>(null)
  const [moved, setMoved] = useState("")

  useEffect(() => {
    const id = refocus.current
    if (!id) return
    refocus.current = null
    listRef.current?.querySelector<HTMLElement>(`[data-flow-page="${CSS.escape(id)}"]`)?.focus()
  }, [pages])

  const movePage = (id: string, toIndex: number) => {
    if (toIndex < 0 || toIndex >= pages.length) return
    onMovePage(id, toIndex)
    setMoved(`Moved to position ${toIndex + 1} of ${pages.length}`)
  }

  const dragTo = (event: React.PointerEvent<HTMLButtonElement>) => {
    const start = press.current
    if (!start || !(event.buttons & 1)) return
    if (!start.dragged) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < DRAG_START) return
      start.dragged = true
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    const list = listRef.current
    if (list) {
      const { top, bottom } = list.getBoundingClientRect()
      if (event.clientY < top + SCROLL_EDGE) list.scrollBy({ top: -12 })
      else if (event.clientY > bottom - SCROLL_EDGE) list.scrollBy({ top: 12 })
    }
    const over = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-flow-page]")
    setDrag({ id: start.id, over: over?.dataset.flowPage ?? null })
  }

  const drop = () => {
    if (drag?.over && drag.over !== drag.id) movePage(drag.id, pages.findIndex((page) => page.id === drag.over))
    setDrag(null)
    // After the click that may follow, which still needs to know.
    setTimeout(() => { press.current = null })
  }

  const card = (page: FlowPage, side: "left" | "right" | "both") => {
    // The half of a split spread that falls after the turn.
    const continued = page.splitByTurn && side === "left"
    const text = side === "right" ? page.endsOn : page.opensOn
    return (
      <button
        type="button"
        data-flow-page={page.id}
        onPointerDown={(event) => {
          press.current = event.button === 0 ? { id: page.id, x: event.clientX, y: event.clientY, dragged: false } : null
        }}
        onPointerMove={dragTo}
        onPointerUp={drop}
        onPointerCancel={() => { press.current = null; setDrag(null) }}
        onClick={() => {
          // The click that ends a drag doesn't open the page.
          if (press.current?.dragged) return
          setOpen(false)
          onOpenPage(page.id)
        }}
        onKeyDown={(event) => {
          if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return
          event.preventDefault()
          refocus.current = page.id
          movePage(page.id, pages.findIndex((item) => item.id === page.id) + (event.key === "ArrowLeft" ? -1 : 1))
        }}
        className={cn(
          "flex min-h-32 flex-col gap-1 rounded-sm border bg-card p-3 text-left text-sm outline-none select-none hover:border-foreground/40 focus-visible:ring-1 focus-visible:ring-ring",
          side === "both" && "col-span-2",
          drag && "cursor-grabbing",
          drag?.id === page.id && "opacity-50",
          drag?.over === page.id && drag.id !== page.id && "border-ring ring-2 ring-ring",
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
          <DialogDescription>Facing pages as a reader sees them in print, starting with page 1 on the right. Drag a page onto another to take its place, or press Alt with the left or right arrow.</DialogDescription>
        </DialogHeader>
        {openings.length === 0 ? <p className="text-sm text-muted-foreground">No pages yet.</p> : (
          <ol ref={listRef} className="min-h-0 space-y-4 overflow-y-auto p-1">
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
        <p role="status" className="sr-only">{moved}</p>
      </DialogContent>
    </Dialog>
  )
}
