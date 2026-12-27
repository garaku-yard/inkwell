"use client"

import { memo, type KeyboardEvent, type ReactNode } from "react"

import { BALLOON_WORD_GUIDE, COMIC_NOTES, PANEL_WORD_GUIDE } from "@/lib/comic/lettering"
import { cn } from "@/lib/utils"
import type { ProjectElement } from "@/services/project"
import { InlineTextEditable } from "../shared/InlineTextEditable"
import { LetteringNumber, LetteringTypeMenu, WordGuide } from "./LetteringControls"

/** What a line can ask the editor to do. The object never changes, so it
 *  doesn't defeat the line's memo. */
export interface ComicLineActions {
  change: (elementId: string, content: string) => void
  keyDown: (e: KeyboardEvent<HTMLDivElement>, pageId: string, element: ProjectElement, index: number) => void
  setLetteringType: (element: ProjectElement, typeId: string) => void
}

interface ComicLineProps {
  element: ProjectElement
  pageId: string
  index: number
  /** The number of the panel the line is, or is in. */
  panel: number
  /** The line's lettering number on its page, when it has one. */
  number: number | undefined
  /** Words in the balloon or caption, or in all of a panel's. */
  words: number | undefined
  actions: ComicLineActions
}

const PLACEHOLDER = "empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground/50"

/** One element of a comic script. Memoized: typing in one line must not
 *  re-render the others, so pass only values about this line, plus `actions`. */
export const ComicLine = memo(function ComicLine({ element, pageId, index, panel, number, words, actions }: ComicLineProps) {
  const text = (className: string, placeholder: string): ReactNode => (
    <InlineTextEditable
      id={`el-${element.id}`}
      value={element.content}
      onValueChange={(next) => actions.change(element.id, next)}
      onKeyDown={(e) => actions.keyDown(e, pageId, element, index)}
      className={cn("outline-none", PLACEHOLDER, className)}
      data-placeholder={placeholder}
    />
  )
  const typeMenu = <LetteringTypeMenu element={element} onSelect={(id) => actions.setLetteringType(element, id)} quiet />

  const note = COMIC_NOTES[element.element_type]
  if (note) {
    return (
      <div className="mt-3 rounded-sm bg-muted/50 px-3 py-2">
        <div className="text-xs text-muted-foreground mb-0.5 select-none">{note}</div>
        {text(
          "text-sm leading-relaxed min-h-[1.4rem]",
          element.element_type === "artist_note" ? "For the artist…" : "For the letterer…",
        )}
      </div>
    )
  }

  switch (element.element_type) {
    case "panel":
      return (
        <div className={cn("mt-6", index === 0 && "mt-0")}>
          <div className="text-xs font-bold uppercase tracking-widest text-primary mb-1 select-none">
            Panel {panel}{" "}
            <WordGuide words={words} guide={PANEL_WORD_GUIDE} unit="panel" />
          </div>
          {text("text-sm leading-relaxed min-h-[1.4rem] empty:before:not-italic", "Panel description…")}
        </div>
      )
    case "character":
      return (
        <div className="mt-4">
          {text("text-sm font-bold uppercase tracking-wide min-h-[1.2rem]", "CHARACTER")}
        </div>
      )
    case "balloon":
      return (
        <div className="group relative pl-4 pr-28">
          <LetteringNumber value={number} />
          <div className="absolute right-0 top-0 flex flex-col items-end">
            {typeMenu}
            <WordGuide words={words} guide={BALLOON_WORD_GUIDE} unit="balloon" />
          </div>
          {text("text-sm leading-relaxed min-h-[1.4rem]", "Dialogue…")}
        </div>
      )
    case "caption":
      return (
        <div className="group relative mt-3 border-l-2 border-muted pl-3">
          <LetteringNumber value={number} />
          <div className="mb-0.5 flex items-center gap-2">
            <span className="text-xs uppercase tracking-widest text-muted-foreground/60 select-none">Caption</span>
            {typeMenu}
            <span className="ml-auto flex">
              <WordGuide words={words} guide={BALLOON_WORD_GUIDE} unit="caption" />
            </span>
          </div>
          {text("text-sm italic leading-relaxed min-h-[1.4rem]", "Caption text…")}
        </div>
      )
    case "sfx":
      return (
        <div className="relative mt-3">
          <LetteringNumber value={number} />
          <div className="text-xs uppercase tracking-widest text-muted-foreground/60 mb-0.5 select-none">SFX</div>
          {text("text-base font-black uppercase tracking-wider min-h-[1.4rem]", "KRAKKK!!!")}
        </div>
      )
    case "transition":
      return (
        <div className="mt-4 text-right">
          {text("text-xs uppercase tracking-widest text-muted-foreground min-h-[1.2rem]", "CUT TO—")}
        </div>
      )
    default:
      return null
  }
})
