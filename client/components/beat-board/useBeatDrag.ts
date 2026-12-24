import type React from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"

import type { Beat } from "@/services/beat"
import { toCanvasPoint } from "./canvasGeometry"
import { createDragPreview, type DragPreviewStore } from "./dragPreview"

type Point = { x: number; y: number }

interface UseBeatDragOptions {
  beats: Beat[]
  setBeats: React.Dispatch<React.SetStateAction<Beat[]>>
  surfaceRef: React.RefObject<HTMLDivElement | null>
  snapToGrid: (value: number) => number
  /** Called once on release, with the snapped position, when the card moved. */
  onCommit: (beatId: string, position: Point) => void
}

interface UseBeatDragResult {
  movingBeatId: string | null
  /** The card's live position mid-drag. The canvas reads it; the page never does. */
  dragPreview: DragPreviewStore
  /** Bind to a beat card's onMouseDown. Skips the gesture when the
   *  click started on a child input, button, resize handle, or
   *  connection handle so dragging doesn't fight the controls. */
  onBeatMouseDown: (e: React.MouseEvent, beatId: string) => void
}

/**
 * Owns the position-drag interaction.
 *
 * The card follows the pointer freely and snaps to the grid on release;
 * snapping on every move made it hop in 20px steps. Mid-drag positions go to
 * the dragPreview store, at most once per animation frame, so only the moving
 * card and the connection lines re-render. `beats` changes once, on release.
 *
 * The listeners go on the window for the length of the gesture, so the drag
 * survives the pointer crossing the sidebar or header and always ends on
 * release, wherever that happens.
 */
export function useBeatDrag({ beats, setBeats, surfaceRef, snapToGrid, onCommit }: UseBeatDragOptions): UseBeatDragResult {
  const [movingBeatId, setMovingBeatId] = useState<string | null>(null)
  const endGesture = useRef<(() => void) | null>(null)
  const [dragPreview] = useState(createDragPreview)

  // Hold the latest callbacks so the window listeners never call stale ones.
  const latest = useRef({ snapToGrid, onCommit })
  useEffect(() => { latest.current = { snapToGrid, onCommit } })

  useEffect(() => () => endGesture.current?.(), [])

  const onBeatMouseDown = useCallback((e: React.MouseEvent, beatId: string) => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement).closest(".resize-handle, .connection-handle, input, textarea, button, [draggable=true]")) return
    const surface = surfaceRef.current
    const beat = beats.find((b) => b.id === beatId)
    if (!surface || !beat) return
    // Keep WebKit from starting its own text selection or image drag, which
    // swallows the mousemoves this gesture runs on.
    e.preventDefault()

    const start = beat.position
    const grab = toCanvasPoint(surface, e.clientX, e.clientY)
    const offset = { x: grab.x - start.x, y: grab.y - start.y }
    let position = start
    let frame = 0

    const move = (event: MouseEvent) => {
      const point = toCanvasPoint(surfaceRef.current, event.clientX, event.clientY)
      position = { x: Math.max(0, point.x - offset.x), y: Math.max(0, point.y - offset.y) }
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; dragPreview.set({ beatId, ...position, width: beat.width, height: beat.height }) })
    }

    const finish = (commit: boolean) => {
      window.removeEventListener("mousemove", move)
      window.removeEventListener("mouseup", release)
      window.removeEventListener("blur", release)
      if (frame) cancelAnimationFrame(frame)
      endGesture.current = null
      // Unmounting mid-drag: nothing left to render into, just let go.
      if (!commit) { dragPreview.set(null); return }
      const { snapToGrid: snap, onCommit: save } = latest.current
      const final = { x: Math.max(0, snap(position.x)), y: Math.max(0, snap(position.y)) }
      const moved = final.x !== start.x || final.y !== start.y
      // Commit the position before dropping the preview, in one synchronous
      // render, so the card never shows its old spot for a frame.
      flushSync(() => {
        if (moved) setBeats((prev) => prev.map((b) => (b.id === beatId ? { ...b, position: final } : b)))
        setMovingBeatId(null)
      })
      dragPreview.set(null)
      if (moved) save(beatId, final)
    }
    // Losing the window mid-drag (alt-tab) also ends the gesture where the card is.
    const release = () => finish(true)

    endGesture.current?.()
    endGesture.current = () => finish(false)
    window.addEventListener("mousemove", move)
    window.addEventListener("mouseup", release)
    window.addEventListener("blur", release)
    setMovingBeatId(beatId)
  }, [beats, setBeats, surfaceRef, dragPreview])

  return { movingBeatId, dragPreview, onBeatMouseDown }
}
