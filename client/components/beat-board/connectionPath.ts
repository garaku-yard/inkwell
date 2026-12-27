import type { ConnectionSide } from "./useBeatConnections"

type Point = { x: number; y: number }

/** Which way each side of a card faces. */
const FACING: Record<ConnectionSide, Point> = {
  top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 },
}

/** The space left between an arrow and the card it touches. */
const GAP = 8
/** The arrowhead's length along the arrow, and half its width. */
const HEAD = { length: 6, half: 4.8 }

const step = (from: Point, side: ConnectionSide, distance: number): Point => ({
  x: from.x + FACING[side].x * distance,
  y: from.y + FACING[side].y * distance,
})
const at = ({ x, y }: Point) => `${x} ${y}`

/** A curve that leaves one card and meets the other straight on, however the
 *  two are offset. `from` and `to` are points on the cards' edges. */
export function connectionPath(from: Point, fromSide: ConnectionSide, to: Point, toSide: ConnectionSide) {
  const start = step(from, fromSide, GAP)
  const end = step(to, toSide, GAP)
  const reach = (side: ConnectionSide) =>
    Math.min(200, Math.max(40, Math.abs(FACING[side].x ? end.x - start.x : end.y - start.y) / 2))
  const c1 = step(start, fromSide, reach(fromSide))
  const c2 = step(end, toSide, reach(toSide))

  const base = step(end, toSide, HEAD.length)
  const across = { x: FACING[toSide].y * HEAD.half, y: FACING[toSide].x * HEAD.half }
  const wing = (sign: 1 | -1) => ({ x: base.x + sign * across.x, y: base.y + sign * across.y })

  return {
    line: `M ${at(start)} C ${at(c1)} ${at(c2)} ${at(end)}`,
    head: `M ${at(wing(1))} L ${at(end)} L ${at(wing(-1))}`,
    /** Where the curve is halfway, for the delete button. */
    middle: { x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8, y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8 },
  }
}
