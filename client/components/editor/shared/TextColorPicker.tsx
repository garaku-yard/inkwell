"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent } from "react"
import { Check, Palette } from "lucide-react"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

/** Mid-tone inks: legible on the cream page and on the charcoal dark theme. */
const PALETTE = [
  { hex: "#b42318", name: "Crimson" },
  { hex: "#c4541c", name: "Rust" },
  { hex: "#b7791f", name: "Ochre" },
  { hex: "#7a8b2e", name: "Olive" },
  { hex: "#3f7d4e", name: "Moss" },
  { hex: "#2c7a7b", name: "Teal" },
  { hex: "#2f6690", name: "Ink blue" },
  { hex: "#4f5bb3", name: "Indigo" },
  { hex: "#7b4fa3", name: "Plum" },
  { hex: "#a83f72", name: "Rose" },
  { hex: "#8a6a4f", name: "Umber" },
  { hex: "#6b7280", name: "Slate" },
] as const

const RECENT_KEY = "inkwell:recent-text-colors"
const RECENT_LIMIT = 6
const HEX = /^#[0-9a-f]{6}$/

function readRecent(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]")
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string" && HEX.test(value)).slice(0, RECENT_LIMIT) : []
  } catch {
    return []
  }
}

function rememberRecent(hex: string): string[] {
  const next = [hex, ...readRecent().filter((value) => value !== hex)].slice(0, RECENT_LIMIT)
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)) } catch { /* storage full or blocked: recents are a nicety */ }
  return next
}

function normalizeHex(input: string): string | null {
  let value = input.trim().toLowerCase()
  if (!value.startsWith("#")) value = `#${value}`
  if (/^#[0-9a-f]{3}$/.test(value)) value = `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`
  return HEX.test(value) ? value : null
}

type Hsv = { h: number; s: number; v: number }

function hexToHsv(hex: string): Hsv {
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  let h = 0
  if (delta) {
    if (max === r) h = ((g - b) / delta) % 6
    else if (max === g) h = (b - r) / delta + 2
    else h = (r - g) / delta + 4
  }
  return { h: (h * 60 + 360) % 360, s: max ? delta / max : 0, v: max }
}

function hsvToHex({ h, s, v }: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6
    const value = v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
    return Math.round(value * 255).toString(16).padStart(2, "0")
  }
  return `#${channel(5)}${channel(3)}${channel(1)}`
}

/** Tracks a pointer drag over an element and reports the 0–1 position. */
function useDrag(onMove: (x: number, y: number) => void) {
  const report = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const clamp = (n: number) => Math.min(1, Math.max(0, n))
    onMove(clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height))
  }
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      report(event)
    },
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) report(event)
    },
  }
}

function Swatch({ hex, label, selected, onPick }: { hex: string; label: string; selected: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={selected}
      onClick={onPick}
      className="relative flex h-6 w-6 items-center justify-center rounded-full ring-offset-2 ring-offset-popover transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ backgroundColor: hex }}
    >
      {selected && <Check className="h-3.5 w-3.5 text-white drop-shadow" strokeWidth={3} />}
    </button>
  )
}

type Props = {
  /** The last color used, shown under the trigger icon. */
  value: string
  /** A hex color, or null to return the text to its default color. */
  onPick: (color: string | null) => void
  /** Runs before the trigger takes focus, so callers can capture the selection. */
  onTriggerPointerDown?: () => void
  className?: string
  iconClassName?: string
}

export function TextColorPicker({ value, onPick, onTriggerPointerDown, className, iconClassName }: Props) {
  const [open, setOpen] = useState(false)
  const [recent, setRecent] = useState<string[]>([])
  const [draft, setDraft] = useState<Hsv>(() => hexToHsv(value))
  const [hexInput, setHexInput] = useState(value)
  const hueRef = useRef(draft.h)

  useEffect(() => {
    if (!open) return
    setRecent(readRecent())
    const hsv = hexToHsv(value)
    hueRef.current = hsv.h
    setDraft(hsv)
    setHexInput(value)
  }, [open, value])

  const draftHex = hsvToHex(draft)

  const updateDraft = useCallback((next: Hsv) => {
    // Greys carry no hue; keep the last one so the strip doesn't jump to red.
    if (next.s > 0 && next.v > 0) hueRef.current = next.h
    const kept = { ...next, h: next.s > 0 && next.v > 0 ? next.h : hueRef.current }
    setDraft(kept)
    setHexInput(hsvToHex(kept))
  }, [])

  const pick = (color: string | null) => {
    if (color) setRecent(rememberRecent(color))
    setOpen(false)
    onPick(color)
  }

  const field = useDrag((x, y) => updateDraft({ h: hueRef.current, s: x, v: 1 - y }))
  const hue = useDrag((x) => { hueRef.current = x * 360; updateDraft({ ...draft, h: x * 360 }) })

  const commitHex = () => {
    const hex = normalizeHex(hexInput)
    if (hex) pick(hex)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Text color"
          aria-label="Text color"
          className={cn("relative flex h-7 w-7 flex-col items-center justify-center gap-0.5 rounded hover:bg-accent data-[state=open]:bg-accent", className)}
          onPointerDownCapture={onTriggerPointerDown}
          onMouseDown={(event) => event.preventDefault()}
        >
          <Palette className={cn("h-3.5 w-3.5", iconClassName)} />
          <span aria-hidden className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: value }} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-60 space-y-3 p-3"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <div className="grid grid-cols-6 gap-2">
          {PALETTE.map(({ hex, name }) => <Swatch key={hex} hex={hex} label={name} selected={hex === value} onPick={() => pick(hex)} />)}
        </div>

        {recent.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Recent</p>
            <div className="grid grid-cols-6 gap-2">
              {recent.map((hex) => <Swatch key={hex} hex={hex} label={hex} selected={hex === value} onPick={() => pick(hex)} />)}
            </div>
          </div>
        )}

        <div className="space-y-2 border-t pt-3">
          <div
            {...field}
            role="slider"
            aria-label="Saturation and brightness"
            aria-valuenow={Math.round(draft.s * 100)}
            aria-valuetext={draftHex}
            className="relative h-28 w-full cursor-crosshair touch-none rounded-md"
            style={{ backgroundColor: hsvToHex({ h: draft.h, s: 1, v: 1 }), backgroundImage: "linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)" }}
          >
            <span
              aria-hidden
              className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
              style={{ left: `${draft.s * 100}%`, top: `${(1 - draft.v) * 100}%`, backgroundColor: draftHex }}
            />
          </div>
          <div
            {...hue}
            role="slider"
            aria-label="Hue"
            aria-valuemin={0}
            aria-valuemax={360}
            aria-valuenow={Math.round(draft.h)}
            className="relative h-3 w-full cursor-pointer touch-none rounded-full"
            style={{ backgroundImage: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
          >
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
              style={{ left: `${(draft.h / 360) * 100}%`, backgroundColor: hsvToHex({ h: draft.h, s: 1, v: 1 }) }}
            />
          </div>
          <div className="flex items-center gap-2">
            <span aria-hidden className="h-7 w-7 shrink-0 rounded-md border" style={{ backgroundColor: draftHex }} />
            <input
              aria-label="Hex color"
              value={hexInput}
              spellCheck={false}
              onChange={(event) => {
                setHexInput(event.target.value)
                const hex = normalizeHex(event.target.value)
                if (hex) { const hsv = hexToHsv(hex); if (hsv.s > 0 && hsv.v > 0) hueRef.current = hsv.h; setDraft({ ...hsv, h: hsv.s > 0 && hsv.v > 0 ? hsv.h : hueRef.current }) }
              }}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitHex() } }}
              className="h-7 min-w-0 flex-1 rounded-md border bg-transparent px-2 font-mono text-xs uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <button
              type="button"
              onClick={commitHex}
              disabled={!normalizeHex(hexInput)}
              className="h-7 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              Apply
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => pick(null)}
          className="flex w-full items-center gap-2 border-t px-1 pt-2.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <span aria-hidden className="relative h-4 w-4 rounded-full border bg-background after:absolute after:left-1/2 after:top-1/2 after:h-px after:w-5 after:-translate-x-1/2 after:-translate-y-1/2 after:-rotate-45 after:bg-destructive" />
          Default color
        </button>
      </PopoverContent>
    </Popover>
  )
}
