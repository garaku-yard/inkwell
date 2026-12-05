import { useSyncExternalStore } from "react"

/** Where the card being dragged is right now, before it is committed to state. */
export type DragPreview = { beatId: string; x: number; y: number } | null

/**
 * A tiny external store for the in-flight drag position.
 *
 * Moving a card through the page's `beats` state re-rendered the whole page
 * (lanes, sidebar, every card) on every frame. This store sits outside React
 * state, so only its subscribers re-render while a card moves: the card itself
 * and the connection lines. `beats` is written once, on release.
 */
export function createDragPreview() {
  let value: DragPreview = null
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next: DragPreview) {
      value = next
      listeners.forEach((listener) => listener())
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export type DragPreviewStore = ReturnType<typeof createDragPreview>

const noPreview = () => null

/** The whole preview, for layers that draw around any moving card. */
export function useDragPreview(store: DragPreviewStore): DragPreview {
  return useSyncExternalStore(store.subscribe, store.get, noPreview)
}

/** The preview position for one card, or null. Other cards don't re-render. */
export function useBeatDragPosition(store: DragPreviewStore, beatId: string): DragPreview {
  return useSyncExternalStore(
    store.subscribe,
    () => { const value = store.get(); return value?.beatId === beatId ? value : null },
    noPreview,
  )
}
