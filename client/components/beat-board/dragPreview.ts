import { useSyncExternalStore } from "react"

import { createLiveValue, useLiveValue, type LiveValue } from "./liveValue"

/** Where the card being moved or resized is right now, before it is committed
 *  to `beats`, which is written once, on release. */
export type DragPreview = { beatId: string; x: number; y: number; width: number; height: number }

export type DragPreviewStore = LiveValue<DragPreview>

export const createDragPreview = () => createLiveValue<DragPreview>()

const noPreview = () => null

/** The whole preview, for layers that draw around any moving card. */
export const useDragPreview = (store: DragPreviewStore): DragPreview | null => useLiveValue(store)

/** The preview for one card, or null. Other cards don't re-render. */
export function useBeatDragPreview(store: DragPreviewStore, beatId: string): DragPreview | null {
  return useSyncExternalStore(
    store.subscribe,
    () => { const value = store.get(); return value?.beatId === beatId ? value : null },
    noPreview,
  )
}
