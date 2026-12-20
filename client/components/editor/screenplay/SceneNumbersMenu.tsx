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
  pagesLocked: boolean
  onLockPages: () => void
  onUnlockPages: () => void
}

/** Toolbar menu for production numbering: showing and locking scene numbers, and locking pages. */
export function SceneNumbersMenu({ shown, locked, onShowChange, onLock, onUnlock, pagesLocked, onLockPages, onUnlockPages }: Props) {
  const state = [locked && "scenes", pagesLocked && "pages"].filter(Boolean).join(" and ")
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs">
          <Hash className="h-3.5 w-3.5" /> Numbering{state ? ` (${state} locked)` : ""}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-xs">Scene numbers</DropdownMenuLabel>
        <DropdownMenuCheckboxItem checked={shown} onCheckedChange={(checked) => onShowChange(checked === true)}>
          Show scene numbers
        </DropdownMenuCheckboxItem>
        {locked ? (
          <DropdownMenuItem onSelect={onUnlock}>Unlock and renumber in order</DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={onLock}>Lock current numbers</DropdownMenuItem>
        )}
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
          {locked
            ? "New scenes take letters, like 12A. A deleted scene's number stays as OMITTED."
            : "Lock once the script goes to production so every scene keeps its number."}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs">Pages</DropdownMenuLabel>
        {pagesLocked ? (
          <DropdownMenuItem onSelect={onUnlockPages}>Unlock pages</DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={onLockPages}>Lock pages</DropdownMenuItem>
        )}
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
          {pagesLocked
            ? "A page that grows spills onto A pages, like 12A. A page whose material is gone joins the one before, like 12-13."
            : "Lock with the scene numbers so notes and schedules can keep pointing at the same pages."}
        </DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
