"use client"

import { ChevronDown } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { PAGE_LAYOUTS, type PageLayout } from "@/lib/comic/pages"

interface Props {
  layout: PageLayout
  onSelect: (layout: PageLayout) => void
  onAddPage: (where: "before" | "after") => void
}

/** Marks a page as a splash or a double-page spread, and adds pages beside it. */
export function PageLayoutMenu({ layout, onSelect, onAddPage }: Props) {
  const label = PAGE_LAYOUTS.find((item) => item.id === layout)?.label
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Page layout: ${label}`}
        className="inline-flex select-none items-center gap-0.5 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
      >
        {label}
        <ChevronDown className="h-3 w-3" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={layout} onValueChange={(value) => onSelect(value as PageLayout)}>
          {PAGE_LAYOUTS.map((item) => (
            <DropdownMenuRadioItem key={item.id} value={item.id}>{item.label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onAddPage("before")}>Add page before</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAddPage("after")}>Add page after</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
