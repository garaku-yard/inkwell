"use client"

import { memo } from "react"

import type { PageLayout } from "@/lib/comic/pages"
import { InlineTextEditable } from "../shared/InlineTextEditable"
import { PageLayoutMenu } from "./PageLayoutMenu"

/** What a page's heading and menu can ask the editor to do. The object never
 *  changes, so it doesn't defeat the heading's memo. */
export interface ComicPageActions {
  /** Hands over the heading's node, for scrolling to the page. */
  ref: (pageId: string, node: HTMLElement | null) => void
  rename: (pageId: string, heading: string) => void
  setLayout: (pageId: string, layout: PageLayout) => void
  add: (pageId: string, where: "before" | "after") => void
  move: (pageId: string, by: -1 | 1) => void
  remove: (pageId: string) => void
}

interface ComicPageHeadProps {
  pageId: string
  heading: string
  /** "Page 4", unless the writer typed it into the heading. */
  label: string | null
  layout: PageLayout
  splitByTurn: boolean
  panels: number
  isFirst: boolean
  isLast: boolean
  actions: ComicPageActions
}

/** A comic page's number, title and menu. Memoized for the same reason as
 *  ComicLine, so its props are plain values. */
export const ComicPageHead = memo(function ComicPageHead({
  pageId, heading, label, layout, splitByTurn, panels, isFirst, isLast, actions,
}: ComicPageHeadProps) {
  return (
    <div ref={(node) => { actions.ref(pageId, node) }} className="mb-6">
      <div className="float-right">
        <PageLayoutMenu
          layout={layout}
          onSelect={(next) => actions.setLayout(pageId, next)}
          onAddPage={(where) => actions.add(pageId, where)}
          onMoveEarlier={isFirst ? undefined : () => actions.move(pageId, -1)}
          onMoveLater={isLast ? undefined : () => actions.move(pageId, 1)}
          onDelete={() => actions.remove(pageId)}
        />
      </div>
      {label && <span className="mr-2 select-none text-sm font-bold uppercase tracking-widest">{label}</span>}
      <InlineTextEditable
        id={`head-${pageId}`}
        value={heading}
        onValueChange={(next) => actions.rename(pageId, next)}
        className="text-sm font-bold uppercase tracking-widest outline-none inline-block empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground/50"
        data-placeholder="Title"
      />
      {panels > 0 && (
        <span className="text-sm font-bold text-muted-foreground ml-2">
          ({panels} {panels === 1 ? "PANEL" : "PANELS"})
        </span>
      )}
      {splitByTurn && (
        <p className="mt-1 select-none text-xs text-amber-700 dark:text-amber-400">
          This spread starts on a right-hand page, so a page turn splits it. Add a page before it to bring its halves together.
        </p>
      )}
    </div>
  )
})
