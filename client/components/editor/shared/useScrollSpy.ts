"use client"

/**
 * Scrollspy: tracks which item in a list of refs is currently in
 * focus near the top of the scroll container, returning its id so
 * a sidebar can highlight the active chapter / poem / passage.
 *
 * Implementation uses IntersectionObserver with a rootMargin that
 * fires only for elements whose top edge is in the upper 15% of the
 * viewport — biased toward "what the writer is reading right now"
 * rather than "what's centered." Falls back to the first id if no
 * element has crossed the trigger band yet (e.g. before any scroll).
 */

import { useEffect, useRef, useState, type RefObject } from "react"

interface UseScrollSpyOptions {
  /** The Map of element ids → DOM refs to observe. Pass the same
   *  ref Map you populate during render via `ref={el => map.set(id, el)}`. */
  refs: RefObject<Map<string, HTMLElement | null>>
  /** Ordered list of ids in render order. Used to pick a fallback
   *  active id (the first one) and to disambiguate when several
   *  elements are intersecting at once. */
  orderedIds: string[]
}

export function useScrollSpy({ refs, orderedIds }: UseScrollSpyOptions): string | null {
  const [activeId, setActiveId] = useState<string | null>(orderedIds[0] ?? null)

  const latestIds = useRef(orderedIds)
  const observerRef = useRef<IntersectionObserver | null>(null)
  // What is being observed now, and which of those are in the trigger band.
  const observed = useRef(new Map<string, HTMLElement>())
  const visibleIds = useRef(new Set<string>())

  // One observer for the life of the editor. The effect below keeps its
  // elements current, so a redraw while typing doesn't rebuild it.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return
    const elements = observed.current
    const visible = visibleIds.current
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target as HTMLElement
          const id = el.dataset.scrollspyId
          // A late entry for an element that has since been replaced.
          if (!id || elements.get(id) !== el) continue
          if (entry.isIntersecting) visible.add(id)
          else visible.delete(id)
        }
        // Pick the first id in document order that's currently visible.
        // Stable when the user scrolls past several at once.
        const first = latestIds.current.find((id) => visible.has(id))
        if (first !== undefined) setActiveId(first)
      },
      {
        // The trigger band: top 0% to 85% of the viewport. An element
        // counts as active once its top edge enters the band, and
        // stops counting when its bottom edge leaves the top 15%.
        rootMargin: "0% 0% -85% 0%",
        threshold: 0,
      },
    )
    observerRef.current = observer
    return () => {
      observer.disconnect()
      observerRef.current = null
      elements.clear()
      visible.clear()
    }
  }, [])

  // Runs after every render on purpose: elements live in a ref map, so React
  // can't tell us when one is swapped. When nothing moved it only compares.
  useEffect(() => {
    latestIds.current = orderedIds
    const observer = observerRef.current
    if (!observer) return

    for (const [id, el] of observed.current) {
      if (refs.current?.get(id) === el && orderedIds.includes(id)) continue
      observer.unobserve(el)
      observed.current.delete(id)
      visibleIds.current.delete(id)
    }
    for (const id of orderedIds) {
      const el = refs.current?.get(id)
      if (!el || observed.current.has(id)) continue
      el.dataset.scrollspyId = id
      observed.current.set(id, el)
      observer.observe(el)
    }
  })

  // A reorder can change which visible element comes first without any of them
  // crossing the band, so the observer alone would not report it.
  const order = orderedIds.join("\n")
  useEffect(() => {
    const first = latestIds.current.find((id) => visibleIds.current.has(id))
    if (first !== undefined) setActiveId(first)
  }, [order])

  return activeId
}
