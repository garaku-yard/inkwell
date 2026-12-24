"use client"

import { memo, type KeyboardEvent } from "react"

import { cn } from "@/lib/utils"
import type { ProjectElement } from "@/services/project"
import { InlineTextEditable } from "../shared/InlineTextEditable"
import { StableContentEditable } from "../shared/StableContentEditable"

/** What a line can ask the editor to do. The object never changes, so it
 *  doesn't defeat the line's memo. */
export interface ProseLineActions {
  change: (elementId: string, content: string) => void
  rename: (sceneId: string, title: string) => void
  keyDown: (e: KeyboardEvent<HTMLDivElement>, sceneId: string, element: ProjectElement, index: number) => void
  focus: (sceneId: string, elementId: string) => void
}

export type ProseDensity = "regular" | "small" | "compact"

interface ProseLineProps {
  element: ProjectElement
  sceneId: string
  index: number
  density: ProseDensity
  /** First-line indent class; empty right after a break or heading. */
  indent: string
  actions: ProseLineActions
}

const PLACEHOLDER = "empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground/50"

function lineStyle(type: string, index: number, density: ProseDensity, indent: string): { className: string; placeholder: string } {
  const compact = density === "compact"
  const small = density === "small"
  switch (type) {
    case "chapter_heading":
      return { placeholder: "Heading 1", className: cn("font-semibold outline-none", PLACEHOLDER, compact ? "text-[1.2em] mt-6 mb-2" : small ? "text-xl mt-8 mb-3" : "text-xl mt-10 mb-3") }
    case "heading_2":
      return { placeholder: "Heading 2", className: cn("font-semibold outline-none", PLACEHOLDER, compact ? "text-[1.1em] mt-4 mb-1" : small ? "text-lg mt-6 mb-2" : "text-lg mt-8 mb-2") }
    case "heading_3":
      return { placeholder: "Heading 3", className: cn("font-semibold outline-none", PLACEHOLDER, compact ? "text-[1em] mt-3 mb-1" : "text-base mt-6 mb-1") }
    case "scene_heading_stinger":
      // Stage-direction-style opener: small caps, italic, hairline rule.
      return { placeholder: "Stinger…", className: cn("italic tracking-wider uppercase text-foreground/80 border-b border-border/40 outline-none", PLACEHOLDER, "empty:before:not-italic empty:before:normal-case empty:before:tracking-normal", compact ? "mt-6 mb-3 pb-1" : "mt-12 mb-6 pb-2") }
    case "dialogue":
      // Hanging indent + opening curly quote, set apart from prose.
      return { placeholder: "Dialogue…", className: cn("outline-none before:content-['“'] before:mr-1 before:text-muted-foreground/60", PLACEHOLDER, "empty:before:pl-0 empty:before:mr-0", compact ? "min-h-[1.2rem] pl-5 -indent-3" : "min-h-[1.75rem] pl-10 -indent-6 leading-relaxed") }
    default:
      return { placeholder: index === 0 ? "Start writing…" : "", className: cn("outline-none", compact ? "min-h-[1.2rem] mb-2" : "min-h-[1.75rem]", indent, PLACEHOLDER, "empty:before:pl-0") }
  }
}

/** One editable line of prose. Memoized: typing in one line must not re-render
 *  the others, so pass only values about this line, plus `actions`. */
export const ProseLine = memo(function ProseLine({ element, sceneId, index, density, indent, actions }: ProseLineProps) {
  const { className, placeholder } = lineStyle(element.element_type, index, density, indent)
  return (
    <InlineTextEditable
      id={`el-${element.id}`}
      value={element.content}
      onValueChange={(next) => actions.change(element.id, next)}
      onKeyDown={(e) => actions.keyDown(e, sceneId, element, index)}
      onFocus={() => actions.focus(sceneId, element.id)}
      className={className}
      data-placeholder={placeholder}
    />
  )
})

/** A chapter's title. Memoized for the same reason as ProseLine. */
export const ChapterTitle = memo(function ChapterTitle({ sceneId, title, className, actions }: {
  sceneId: string; title: string; className: string; actions: ProseLineActions
}) {
  return (
    <StableContentEditable
      id={`head-${sceneId}`}
      value={title}
      onValueChange={(next) => actions.rename(sceneId, next)}
      className={className}
      data-placeholder="Untitled"
    />
  )
})
