"use client"

import { Hash } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

interface Props {
  shown: boolean
  locked: boolean
  onShowChange: (shown: boolean) => void
  onLock: () => void
  onUnlock: () => void
}

/** Toolbar menu for showing scene numbers and locking them for production. */
export function SceneNumbersMenu({ shown, locked, onShowChange, onLock, onUnlock }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs">
          <Hash className="h-3.5 w-3.5" /> Scene numbers{locked ? " (locked)" : ""}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuCheckboxItem checked={shown} onCheckedChange={(checked) => onShowChange(checked === true)}>
          Show scene numbers
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {locked ? (
          <DropdownMenuItem onSelect={onUnlock}>Unlock and renumber in order</DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={onLock}>Lock current numbers</DropdownMenuItem>
        )}
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
          {locked
            ? "New scenes take letters, like 12A. Numbers stay as they are when scenes move or go."
            : "Lock once the script goes to production so every scene keeps its number."}
        </DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
