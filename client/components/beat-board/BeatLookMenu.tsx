"use client"

import { ChevronDown } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { BEAT_LOOKS, type BeatLook } from "./useBeatLook"

/** Switches the board between its looks. Sits over the canvas, opposite the
 *  drawing tools. */
export function BeatLookMenu({ look, onSelect }: { look: BeatLook; onSelect: (look: BeatLook) => void }) {
  const label = BEAT_LOOKS.find((item) => item.id === look)?.label
  return (
    <div className="absolute right-6 top-4 z-20 rounded-lg border border-border bg-card/95 p-1 shadow-md backdrop-blur-sm">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs" aria-label={`Card style: ${label}`}>
            {label}
            <ChevronDown className="h-3.5 w-3.5" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup value={look} onValueChange={(value) => onSelect(value as BeatLook)}>
            {BEAT_LOOKS.map((item) => (
              <DropdownMenuRadioItem key={item.id} value={item.id} className="items-start">
                <span className="grid">
                  {item.label}
                  <span className="text-xs text-muted-foreground">{item.hint}</span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
