"use client"

import { memo, type KeyboardEvent } from "react"
import { AlertCircle, CheckCircle2, Zap } from "lucide-react"

import { Button } from "@/components/ui/button"
import { parseLinks } from "@/lib/interactive-fiction/links"
import { triggerFromLegacyText } from "@/lib/interactive-fiction/runtime"
import { cn } from "@/lib/utils"
import type { ProjectElement } from "@/services/project"
import { InlineTextEditable } from "../shared/InlineTextEditable"
import { StableContentEditable } from "../shared/StableContentEditable"
import { TriggerBlockEditor } from "./TriggerBlockEditor"

/** What a passage's element can ask the editor to do. The object never changes,
 *  so it doesn't defeat the element's memo. */
export interface PassageActions {
  /** Text typed in a contentEditable; the page catches up on a pause. */
  change: (elementId: string, content: string) => void
  /** `change` for text that can hold [[links]], which are suggested at once. */
  changeLinked: (elementId: string, content: string) => void
  /** A value typed in an input, which needs it back at once. */
  input: (elementId: string, content: string) => void
  keyDown: (e: KeyboardEvent<HTMLDivElement>, element: ProjectElement) => void
  convertTrigger: (elementId: string, trigger: NonNullable<ReturnType<typeof triggerFromLegacyText>>) => void
  openPassage: (name: string) => void
  createPassage: (name: string) => void
}

interface PassageElementProps {
  element: ProjectElement
  /** The element's link targets that name no passage, one per line. A string,
   *  so an unchanged list doesn't defeat the memo. */
  missingLinks: string
  actions: PassageActions
}

/** One element of a passage. Memoized: typing in one must not re-render the
 *  others, so pass only values about this element, plus `actions`. */
export const PassageElement = memo(function PassageElement({ element: el, missingLinks, actions }: PassageElementProps) {
  const missing = new Set(missingLinks.split("\n"))
  if (el.element_type === "body") {
    const legacyTrigger = triggerFromLegacyText(el.content)
    return (
      <div>
        {legacyTrigger && (
          <div className="mb-2 flex items-center justify-between gap-3 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs">
            <span>This reads like a trigger note, but it does not run yet.</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 shrink-0"
              onClick={() => actions.convertTrigger(el.id, legacyTrigger)}
            >
              <Zap className="mr-1 h-3 w-3" /> Convert
            </Button>
          </div>
        )}
        <InlineTextEditable
          id={`el-${el.id}`}
          value={el.content}
          onValueChange={(next) => actions.changeLinked(el.id, next)}
          onKeyDown={(e) => actions.keyDown(e, el)}
          className="outline-none text-base leading-relaxed min-h-[1.5rem] empty:before:content-['Passage\00a0text…'] empty:before:text-muted-foreground/50"
        />
      </div>
    )
  }

  if (el.element_type === "choice") {
    const targets = parseLinks(el.content)
    return (
      <div>
        <StableContentEditable
          id={`el-${el.id}`}
          value={el.content}
          onValueChange={(next) => actions.changeLinked(el.id, next)}
          onKeyDown={(e) => actions.keyDown(e, el)}
          className="outline-none font-mono text-sm text-primary bg-primary/5 border border-primary/20 rounded-md px-3 py-1.5 min-h-[2rem] leading-relaxed"
        />
        {targets.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-1.5 pl-1">
            {targets.map((target, i) => {
              const exists = !missing.has(target)
              return (
                <button
                  key={i}
                  onClick={() => {
                    if (exists) actions.openPassage(target)
                    else actions.createPassage(target)
                  }}
                  className={cn(
                    "flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-colors cursor-pointer",
                    exists
                      ? "border-green-500/30 text-green-700 dark:text-green-400 bg-green-500/5 hover:bg-green-500/10"
                      : "border-destructive/40 text-destructive bg-destructive/5 hover:bg-destructive/10 font-semibold underline underline-offset-2"
                  )}
                  aria-label={exists ? `Go to "${target}"` : `Missing passage "${target}" — click to create`}
                  title={
                    exists
                      ? `Go to "${target}"`
                      : `Click to create passage "${target}"`
                  }
                >
                  {exists
                    ? <CheckCircle2 className="h-2.5 w-2.5" />
                    : <AlertCircle className="h-2.5 w-2.5" />}
                  {!exists && <span className="sr-only">Missing: </span>}
                  {target}
                </button>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  if (el.element_type === "conditional") {
    const targets = parseLinks(el.content)
    return (
      <div>
        <StableContentEditable
          id={`el-${el.id}`}
          value={el.content}
          onValueChange={(next) => actions.change(el.id, next)}
          onKeyDown={(e) => actions.keyDown(e, el)}
          className="outline-none font-mono text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/40 rounded-md px-3 py-2 min-h-[2rem] leading-relaxed"
        />
        {targets.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-1.5 pl-1">
            {targets.map((target, i) => {
              const exists = !missing.has(target)
              return (
                <button
                  key={i}
                  onClick={() => exists && actions.openPassage(target)}
                  className={cn(
                    "flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-colors",
                    exists
                      ? "border-green-500/30 text-green-700 dark:text-green-400 bg-green-500/5 hover:bg-green-500/10 cursor-pointer"
                      : "border-destructive/40 text-destructive bg-destructive/5 cursor-default font-semibold underline underline-offset-2"
                  )}
                  aria-label={exists ? `Go to "${target}"` : `Missing passage "${target}"`}
                >
                  {exists ? <CheckCircle2 className="h-2.5 w-2.5" /> : <AlertCircle className="h-2.5 w-2.5" />}
                  {!exists && <span className="sr-only">Missing: </span>}
                  {target}
                </button>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  if (el.element_type === "set") {
    return (
      <div>
        <div className="text-xs uppercase tracking-widest text-muted-foreground/50 mb-0.5 pl-1 select-none">Variable</div>
        <StableContentEditable
          id={`el-${el.id}`}
          value={el.content}
          onValueChange={(next) => actions.change(el.id, next)}
          onKeyDown={(e) => actions.keyDown(e, el)}
          className="outline-none font-mono text-xs text-violet-700 dark:text-violet-400 bg-violet-500/5 border border-violet-500/20 rounded-md px-3 py-1.5 min-h-[1.5rem] leading-relaxed"
        />
      </div>
    )
  }

  if (el.element_type === "trigger") {
    return (
      <TriggerBlockEditor
        id={`el-${el.id}`}
        value={el.content}
        onValueChange={(next) => actions.input(el.id, next)}
      />
    )
  }

  if (el.element_type === "note") {
    return (
      <div className="opacity-60 hover:opacity-100 transition-opacity">
        <div className="text-xs uppercase tracking-widest text-muted-foreground/50 mb-0.5 pl-1 select-none">Author note</div>
        <InlineTextEditable
          id={`el-${el.id}`}
          value={el.content}
          onValueChange={(next) => actions.change(el.id, next)}
          className="outline-none text-sm italic text-muted-foreground bg-muted/40 border border-border/50 rounded-md px-3 py-1.5 min-h-[1.5rem] leading-relaxed empty:before:content-['Note\00a0(not\00a0shown\00a0in\00a0game)…'] empty:before:text-muted-foreground/50"
        />
      </div>
    )
  }

  return null
})
