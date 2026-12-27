/** The colours a beat can take. `value` is what's stored: the pastels the board
 *  shipped with, so existing beats keep their colour and older builds still
 *  draw new ones. The shades actually shown live in globals.css as
 *  --beat-<id> and --beat-<id>-ink, one pair per theme. */
export const BEAT_COLORS = [
  { id: "ochre", label: "Ochre", value: "#fef3c7", also: ["#fef7cd"] },
  { id: "clay", label: "Clay", value: "#fed7aa", also: ["#fee2e2"] },
  { id: "rose", label: "Rose", value: "#fce7f3", also: [] },
  { id: "plum", label: "Plum", value: "#f3e8ff", also: [] },
  { id: "slate", label: "Slate", value: "#dbeafe", also: ["#e0f2fe"] },
  { id: "sage", label: "Sage", value: "#dcfce7", also: ["#ecfdf5"] },
  { id: "stone", label: "Stone", value: "#f3f4f6", also: ["#f1f5f9"] },
]

export const DEFAULT_BEAT_COLOR = BEAT_COLORS[0].value

export interface BeatShades {
  /** Which palette colour this is, or null for one from outside it. */
  id: string | null
  /** Fills a card behind text. */
  tint: string
  /** Reads against the board: the colour dot and arrows. */
  ink: string
}

/** The shades to draw a stored colour with. Agents and imports may store any
 *  colour, so one outside the palette is softened towards the theme instead. */
export function beatShades(stored: string | undefined): BeatShades {
  const value = (stored || DEFAULT_BEAT_COLOR).toLowerCase()
  const match = BEAT_COLORS.find((color) => color.value === value || color.also.includes(value))
  if (match) return { id: match.id, tint: `var(--beat-${match.id})`, ink: `var(--beat-${match.id}-ink)` }
  return {
    id: null,
    tint: `color-mix(in oklab, ${value} 22%, var(--card))`,
    ink: `color-mix(in oklab, ${value} 55%, var(--foreground))`,
  }
}
