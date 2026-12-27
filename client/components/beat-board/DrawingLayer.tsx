import React, { memo } from "react"

import type { Drawing } from "@/services/beat-board"
import { useLiveValue, type LiveValue } from "./liveValue"
import type { DrawTool } from "./useDrawing"

interface DrawingLayerProps {
  drawings: Drawing[]
  draft: LiveValue<Drawing>
  tool: DrawTool
  onPointerDown: (e: React.PointerEvent) => void
  onPointerMove: (e: React.PointerEvent) => void
  onPointerUp: () => void
  eraseShape: (id: string) => void
}

/** An open head at `b`, part of the arrow's own path so it always takes the
 *  stroke's colour. An SVG marker can't in every WebKit, and came out black. */
function arrowhead(a: { x: number; y: number }, b: { x: number; y: number }, width: number): string {
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  if (length === 0) return ""
  const size = Math.min(8 + width * 2, length)
  const [x, y] = [((a.x - b.x) / length) * size, ((a.y - b.y) / length) * size]
  const wing = (sign: 1 | -1) => `${+(b.x + x - sign * y * 0.6).toFixed(1)} ${+(b.y + y + sign * x * 0.6).toFixed(1)}`
  return `M ${wing(1)} L ${b.x} ${b.y} L ${wing(-1)}`
}

/** Every shape is a point list; the kind decides how to read it (decisions/0022).
 *  Returns the SVG geometry for one shape, or null when it has too few points to
 *  draw yet (the first frame of a stroke). */
function shapePath(d: Drawing): React.ReactElement | null {
  const { points, color, width, fill } = d.data
  if (points.length === 0) return null
  const stroke = { stroke: color, strokeWidth: width, fill: fill || "none" }
  const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const

  switch (d.kind) {
    case "pen": {
      if (points.length < 2) return null
      const path = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ")
      return <path d={path} {...stroke} fill="none" {...round} />
    }
    case "line":
    case "arrow": {
      const [a, b] = points
      if (!b) return null
      const line = `M ${a.x} ${a.y} L ${b.x} ${b.y}`
      return <path d={d.kind === "arrow" ? `${line} ${arrowhead(a, b, width)}` : line} {...stroke} fill="none" {...round} />
    }
    case "rect": {
      const [a, b] = points
      if (!b) return null
      // Normalise: the user can drag in any direction, but SVG needs a positive
      // width/height from the top-left.
      return (
        <rect
          x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)}
          width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)}
          {...stroke} {...round}
        />
      )
    }
    case "ellipse": {
      const [a, b] = points
      if (!b) return null
      return (
        <ellipse
          cx={(a.x + b.x) / 2} cy={(a.y + b.y) / 2}
          rx={Math.abs(b.x - a.x) / 2} ry={Math.abs(b.y - a.y) / 2}
          {...stroke} {...round}
        />
      )
    }
    default:
      // An unknown kind (a shape from a newer build) renders as nothing rather
      // than throwing — the board still loads.
      return null
  }
}

/** The stroke in progress: the only part of the layer a pen move re-renders. */
function DraftShape({ draft }: { draft: LiveValue<Drawing> }) {
  const shape = useLiveValue(draft)
  return shape && shapePath(shape)
}

/**
 * The drawing surface over the beat canvas.
 *
 * With the select tool it is `pointer-events: none`, so cards, connection
 * handles and double-click-to-add all behave exactly as before — the layer is
 * only in the way when a drawing tool is actually chosen.
 *
 * It fills its parent, which must be the canvas surface (sized to the whole
 * board) rather than the scroll container — inside the scroll container it
 * would be viewport-sized and clip every shape past the first screen.
 */
export const DrawingLayer = memo(function DrawingLayer({
  drawings, draft, tool, onPointerDown, onPointerMove, onPointerUp, eraseShape,
}: DrawingLayerProps) {
  const active = tool !== "select"
  const erasing = tool === "eraser"

  return (
    <svg
      data-testid="drawing-layer"
      className="absolute inset-0 w-full h-full"
      style={{
        zIndex: 2,
        // Only take the pointer when a tool needs it; otherwise the board is
        // untouched by the drawing feature existing.
        pointerEvents: active ? "auto" : "none",
        cursor: erasing ? "pointer" : active ? "crosshair" : "default",
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
    >
      {drawings.map((d) => {
        const path = shapePath(d)
        if (!path) return null
        return (
          <g
            key={d.id}
            data-drawing-id={d.id}
            onPointerDown={erasing ? () => eraseShape(d.id) : undefined}
            style={erasing ? { cursor: "pointer" } : undefined}
            className={erasing ? "hover:opacity-40 transition-opacity" : undefined}
          >
            {/* A hairline stroke is nearly impossible to click. This invisible
                fat copy underneath widens the hit area for the eraser without
                changing how the shape looks. */}
            {erasing && (
              <g style={{ stroke: "transparent", strokeWidth: Math.max(d.data.width * 4, 16), fill: "none" }}>
                {shapePath({ ...d, data: { ...d.data, color: "transparent", width: Math.max(d.data.width * 4, 16) } })}
              </g>
            )}
            {path}
          </g>
        )
      })}

      <DraftShape draft={draft} />
    </svg>
  )
})
