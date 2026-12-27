import { useState } from "react"

/** How beats are drawn. The same board works in either. */
export type BeatLook = "cards" | "tinted"

export const BEAT_LOOKS: Array<{ id: BeatLook; label: string; hint: string }> = [
  { id: "cards", label: "Index cards", hint: "Plain paper with a dot of colour" },
  { id: "tinted", label: "Tinted paper", hint: "The whole card takes its colour" },
]

const STORAGE_KEY = "inkwell-beat-look"

/** The writer's chosen look: a preference for every board on this device, like
 *  the theme, not part of a project. */
export function useBeatLook(): [BeatLook, (look: BeatLook) => void] {
  const [look, setLook] = useState<BeatLook>(() =>
    typeof window !== "undefined" && localStorage.getItem(STORAGE_KEY) === "tinted" ? "tinted" : "cards",
  )
  const choose = (next: BeatLook) => {
    setLook(next)
    localStorage.setItem(STORAGE_KEY, next)
  }
  return [look, choose]
}
