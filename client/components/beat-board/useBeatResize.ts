import type React from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"

import type { Beat } from "@/services/beat"
import type { DragPreviewStore } from "./dragPreview"

const MIN_WIDTH = 200
const MIN_HEIGHT = 150

interface UseBeatResizeOptions {
  beats: Beat[]
  setBeats: React.Dispatch<React.SetStateAction<Beat[]>>
  /** Shared with useBeatDrag: only one of the two gestures runs at a time. */
  dragPreview: DragPreviewStore
  snapToGrid: (value: number) => number
  /** Called once on release, with the snapped size, when it changed. */
  onCommit: (beatId: string, size: { width: number; height: number }) => void
}

interface UseBeatResizeResult {
  isResizing: string | null
  /** Bind to the bottom-right resize-handle's onMouseDown. Stops the
   *  event so the drag hook on the same card doesn't also fire. */
  onResizeMouseDown: (e: React.MouseEvent, beatId: string) => void
}

/** Owns the resize-handle interaction. Works like useBeatDrag: the card follows
 *  the pointer through the dragPreview store, at most once per frame, and snaps
 *  to the grid on release, when `beats` changes once. */
export function useBeatResize({ beats, setBeats, dragPreview, snapToGrid, onCommit }: UseBeatResizeOptions): UseBeatResizeResult {
  const [isResizing, setIsResizing] = useState<string | null>(null)
  const endGesture = useRef<(() => void) | null>(null)
  const latest = useRef({ snapToGrid, onCommit })
  useEffect(() => { latest.current = { snapToGrid, onCommit } })
  useEffect(() => () => endGesture.current?.(), [])

  const onResizeMouseDown = useCallback((e: React.MouseEvent, beatId: string) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const beat = beats.find((b) => b.id === beatId)
    if (!beat) return
    const pointer = { x: e.clientX, y: e.clientY }
    let size = { width: beat.width, height: beat.height }
    let moved = false
    let frame = 0

    const move = (event: MouseEvent) => {
      moved = true
      size = {
        width: Math.max(MIN_WIDTH, beat.width + event.clientX - pointer.x),
        height: Math.max(MIN_HEIGHT, beat.height + event.clientY - pointer.y),
      }
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; dragPreview.set({ beatId, ...beat.position, ...size }) })
    }

    const finish = (commit: boolean) => {
      window.removeEventListener("mousemove", move)
      window.removeEventListener("mouseup", release)
      window.removeEventListener("blur", release)
      if (frame) cancelAnimationFrame(frame)
      endGesture.current = null
      if (!commit) { dragPreview.set(null); return }
      const { snapToGrid: snap, onCommit: save } = latest.current
      const final = { width: snap(size.width), height: snap(size.height) }
      const changed = moved && (final.width !== beat.width || final.height !== beat.height)
      // Commit before dropping the preview so the card never shows its old size.
      flushSync(() => {
        if (changed) setBeats((prev) => prev.map((b) => (b.id === beatId ? { ...b, ...final } : b)))
        setIsResizing(null)
      })
      dragPreview.set(null)
      if (changed) save(beatId, final)
    }
    const release = () => finish(true)

    endGesture.current?.()
    endGesture.current = () => finish(false)
    window.addEventListener("mousemove", move)
    window.addEventListener("mouseup", release)
    window.addEventListener("blur", release)
    setIsResizing(beatId)
  }, [beats, setBeats, dragPreview])

  return { isResizing, onResizeMouseDown }
}
