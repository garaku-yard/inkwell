"use client"

import { ChevronDown } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { focusContentEditableAtEnd } from "@/lib/editor/element-navigation"
import { letteringTypeOf, letteringTypes } from "@/lib/comic/lettering"
import { cn } from "@/lib/utils"
import type { ProjectElement } from "@/services/project"

/** An item's number in the sheet's left margin, where the letterer looks for it. */
export function LetteringNumber({ value }: { value: number | undefined }) {
  if (value === undefined) return null
  return (
    <span className="absolute -left-10 top-0 w-7 select-none text-right text-xs leading-5 tabular-nums text-muted-foreground">
      {value}
    </span>
  )
}

/** A word count that appears only once it passes the guide. */
export function WordGuide({ words, guide, unit }: { words: number | undefined; guide: number; unit: string }) {
  if (words === undefined || words <= guide) return null
  return (
    <span
      className="select-none text-xs font-normal normal-case tracking-normal text-amber-700 dark:text-amber-400"
      title={`About ${guide} words fit comfortably in a ${unit}`}
    >
      {words} words
    </span>
  )
}

interface LetteringTypeMenuProps {
  element: ProjectElement
  onSelect: (id: string) => void
  /** Hides the ordinary type until the line is hovered or being written. */
  quiet?: boolean
}

/** Picks what kind of balloon or caption a line is. */
export function LetteringTypeMenu({ element, onSelect, quiet = false }: LetteringTypeMenuProps) {
  const current = letteringTypeOf(element)
  if (!current) return null
  const noun = element.element_type === "caption" ? "Caption" : "Balloon"
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${noun} type: ${current.label}`}
        className={cn(
          "inline-flex select-none items-center gap-0.5 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
          quiet && !current.id && "opacity-0 focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100",
        )}
      >
        {current.label}
        <ChevronDown className="h-3 w-3" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          // Back to the writing, not to the menu's button.
          event.preventDefault()
          focusContentEditableAtEnd(document.getElementById(`el-${element.id}`))
        }}
      >
        <DropdownMenuRadioGroup value={current.id} onValueChange={onSelect}>
          {letteringTypes(element.element_type).map((type) => (
            <DropdownMenuRadioItem key={type.id} value={type.id}>{type.label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
