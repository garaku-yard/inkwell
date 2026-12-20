"use client"

import { History } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { latestRevision, revisionColor, revisionDate, revisionSwatch, type Revisions } from "@/lib/screenplay/revisions"

interface Props {
  revisions: Revisions
  onStart: () => void
  onStop: () => void
  onResume: () => void
  /** Takes back the newest set; absent while any line carries its mark. */
  onRemove?: () => void
}

const Swatch = ({ color }: { color: string }) => (
  <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-black/10" style={{ background: revisionSwatch(color) }} />
)

/** Toolbar menu for revision sets: start the next colour, stop or resume marking. */
export function RevisionsMenu({ revisions, onStart, onStop, onResume, onRemove }: Props) {
  const active = revisions.sets.find((set) => set.id === revisions.active)
  const latest = latestRevision(revisions)
  const next = revisionColor(revisions.sets.length)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs">
          {active ? <Swatch color={active.color} /> : <History className="h-3.5 w-3.5" />}
          {active ? `${active.color} revision` : "Revisions"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {active
            ? `Changes are marked as the ${active.color} revision.`
            : "Changes aren't being marked."}
        </DropdownMenuLabel>
        <DropdownMenuItem onSelect={onStart} className="gap-2">
          <Swatch color={next} /> Start {next} revision
        </DropdownMenuItem>
        {active ? (
          <DropdownMenuItem onSelect={onStop}>Stop marking changes</DropdownMenuItem>
        ) : latest ? (
          <DropdownMenuItem onSelect={onResume} className="gap-2">
            <Swatch color={latest.color} /> Resume {latest.color} revision
          </DropdownMenuItem>
        ) : null}
        {latest && onRemove && (
          <DropdownMenuItem onSelect={onRemove} className="gap-2">
            <Swatch color={latest.color} /> Remove {latest.color} revision
            <span className="ml-auto text-xs text-muted-foreground">nothing marked yet</span>
          </DropdownMenuItem>
        )}
        {revisions.sets.length > 0 && (
          <>
            <DropdownMenuSeparator />
            {[...revisions.sets].reverse().map((set) => (
              <DropdownMenuLabel key={set.id} className="flex items-center gap-2 text-xs font-normal">
                <Swatch color={set.color} /> {set.color}
                <span className="ml-auto tabular-nums text-muted-foreground">{revisionDate(set.date)}</span>
              </DropdownMenuLabel>
            ))}
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Changed lines get an asterisk in the margin. In the PDF, pages with the newest changes carry its colour and date.
        </DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
