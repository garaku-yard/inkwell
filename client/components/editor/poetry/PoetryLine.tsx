"use client"

import { memo, type KeyboardEvent } from "react"
import { syllable } from "syllable"

import { plainInlineText } from "@/lib/editor/inline-content"
import { chordRowIssues } from "@/lib/editor/song-tools"
import { cn } from "@/lib/utils"
import type { ProjectElement } from "@/services/project"
import { InlineTextEditable } from "../shared/InlineTextEditable"
import { StableContentEditable } from "../shared/StableContentEditable"

/** What a line or title can ask the editor to do. The object never changes, so
 *  it doesn't defeat their memo. */
export interface PoetryActions {
  /** Hands over the title's node, for scrolling to the poem. */
  ref: (sceneId: string, node: HTMLElement | null) => void
  rename: (sceneId: string, title: string) => void
  change: (elementId: string, content: string) => void
  keyDown: (e: KeyboardEvent<HTMLDivElement>, sceneId: string, element: ProjectElement, index: number) => void
}

interface PoetryLineProps {
  element: ProjectElement
  sceneId: string
  index: number
  /** The line number to show beside it, or null for none. */
  number: number | null
  centered: boolean
  showSyllables: boolean
  actions: PoetryActions
}

/** One element of a poem or song. Memoized: typing in one line must not
 *  re-render the others, so pass only values about this line, plus `actions`. */
export const PoetryLine = memo(function PoetryLine({ element: el, sceneId, index, number, centered, showSyllables, actions }: PoetryLineProps) {
  if (el.element_type === "section_label") {
    return (
      <div className={cn("mt-8 mb-2", index === 0 && "mt-0")}>
        <StableContentEditable
          id={`el-${el.id}`}
          value={el.content}
          onValueChange={(next) => actions.change(el.id, next)}
          onKeyDown={(e) => actions.keyDown(e, sceneId, el, index)}
          className="text-xs font-bold uppercase tracking-[0.15em] text-muted-foreground outline-none"
        />
      </div>
    )
  }
  if (el.element_type === "section_repeat" || el.element_type === "chorus_repeat") {
    return <div className="my-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">↻ Repeat
      <StableContentEditable id={`el-${el.id}`} value={el.content}
        onValueChange={(next) => actions.change(el.id, next)}
        onKeyDown={(e) => actions.keyDown(e, sceneId, el, index)}
        className="min-w-20 outline-none" />
    </div>
  }
  if (el.element_type === "tab_row" || el.element_type === "grid_row") {
    return <InlineTextEditable id={`el-${el.id}`} value={el.content}
      onValueChange={(next) => actions.change(el.id, next)}
      onKeyDown={(e) => actions.keyDown(e, sceneId, el, index)}
      className="min-h-5 whitespace-pre font-mono text-xs leading-6 outline-none empty:before:content-['Tab/grid…'] empty:before:text-muted-foreground/50" />
  }
  if (el.element_type === "chordpro_directive") {
    return <StableContentEditable id={`el-${el.id}`} value={el.content}
      onValueChange={(next) => actions.change(el.id, next)}
      onKeyDown={(e) => actions.keyDown(e, sceneId, el, index)}
      className="min-h-5 whitespace-pre font-mono text-xs leading-6 outline-none empty:before:content-['Directive…'] empty:before:text-muted-foreground/50" />
  }
  if (el.element_type === "chord_row") {
    const issues = chordRowIssues(el.content)
    return (
      <div title={issues.length ? `Unrecognized chords: ${issues.join(", ")}` : undefined}>
      <StableContentEditable
        id={`el-${el.id}`}
        value={el.content}
        onValueChange={(next) => actions.change(el.id, next)}
        onKeyDown={(e) => actions.keyDown(e, sceneId, el, index)}
        className={cn("font-mono text-xs outline-none leading-tight min-h-[1rem] mt-1 empty:before:content-['Chords…'] empty:before:text-muted-foreground/50", issues.length ? "text-amber-700 dark:text-amber-400" : "text-primary/70")}
      />
      </div>
    )
  }
  if (el.element_type === "stanza_break") {
    return <div className="h-5" />
  }
  if (el.element_type === "prose_block") {
    return <InlineTextEditable id={`el-${el.id}`} value={el.content}
      onValueChange={(next) => actions.change(el.id, next)}
      onKeyDown={(e) => actions.keyDown(e, sceneId, el, index)}
      className="min-h-[1.5rem] whitespace-pre-wrap text-base leading-loose outline-none empty:before:content-['Prose\00a0paragraph…'] empty:before:text-muted-foreground/50" />
  }
  const lineText = plainInlineText(el.content)
  const sylCount = showSyllables && lineText.trim() ? syllable(lineText) : null
  return (
    <div className={cn("relative group/line", centered && "text-center")}>
      {number !== null && (
        <span className="absolute -right-8 top-0 text-xs text-muted-foreground/50 select-none leading-loose tabular-nums">
          {number}
        </span>
      )}
      {sylCount !== null && (
        <span
          className={cn(
            "absolute top-0 text-xs text-muted-foreground/60 select-none leading-loose tabular-nums",
            number !== null ? "-right-16" : "-right-8",
          )}
          title={`${sylCount} syllable${sylCount === 1 ? "" : "s"}`}
        >
          {sylCount}σ
        </span>
      )}
      <InlineTextEditable
        id={`el-${el.id}`}
        value={el.content}
        onValueChange={(next) => actions.change(el.id, next)}
        onKeyDown={(e) => actions.keyDown(e, sceneId, el, index)}
        className="outline-none leading-loose text-base min-h-[1.5rem] whitespace-pre-wrap empty:before:content-['\200b']"
      />
    </div>
  )
})

/** A poem or song's title. Memoized for the same reason as PoetryLine. */
export const PoemTitle = memo(function PoemTitle({ sceneId, title, isLyrics, actions }: {
  sceneId: string; title: string; isLyrics: boolean; actions: PoetryActions
}) {
  return (
    <div ref={(node) => { actions.ref(sceneId, node) }}>
      <StableContentEditable
        id={`head-${sceneId}`}
        value={title}
        onValueChange={(next) => actions.rename(sceneId, next)}
        className={cn(
          "text-2xl font-semibold outline-none mb-10 min-h-[2rem]",
          "empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground/50",
          isLyrics ? "" : "text-center",
        )}
        data-placeholder={isLyrics ? "Song title" : "Poem title"}
      />
    </div>
  )
})
