/** The order_index that puts a new scene after every existing one. Not the
 *  list's length: deletes leave gaps, so the length can name a position
 *  another scene already holds. */
export function nextSceneOrder(scenes: ReadonlyArray<{ order_index: number }>): number {
  return scenes.reduce((max, scene) => Math.max(max, scene.order_index), -1) + 1
}

/** The order_index for a scene created right after `afterId`, or at the end
 *  when no scene matches. Storage moves the holder of a taken position down. */
export function sceneOrderAfter(scenes: ReadonlyArray<{ id: string; order_index: number }>, afterId: string | undefined): number {
  const anchor = scenes.find((scene) => scene.id === afterId)
  return anchor ? anchor.order_index + 1 : nextSceneOrder(scenes)
}

/**
 * `scenes` with `created` in its place, renumbered the way storage renumbers
 * on insert: if its position was taken, that scene and every later one move
 * down one. Exports sort by order_index, so the editor's copy must match.
 */
export function placeCreatedScene<S extends { order_index: number }>(scenes: S[], created: S): S[] {
  const taken = scenes.some((scene) => scene.order_index === created.order_index)
  const shifted = taken
    ? scenes.map((scene) => (scene.order_index >= created.order_index ? { ...scene, order_index: scene.order_index + 1 } : scene))
    : [...scenes]
  const at = shifted.findIndex((scene) => scene.order_index > created.order_index)
  shifted.splice(at === -1 ? shifted.length : at, 0, created)
  return shifted
}

/** Every scene whose position changes when `orderedIds` becomes the order. */
export function changedPositions(scenes: ReadonlyArray<{ id: string; order_index: number }>, orderedIds: readonly string[]) {
  const before = new Map(scenes.map((scene) => [scene.id, scene.order_index]))
  return orderedIds
    .map((id, order_index) => ({ id, order_index }))
    .filter(({ id, order_index }) => before.get(id) !== order_index)
}

/** `scenes` with new positions, back in script order. */
export function withPositions<S extends { id: string; order_index: number }>(
  scenes: S[],
  positions: ReadonlyArray<{ id: string; order_index: number }>,
): S[] {
  const next = new Map(positions.map(({ id, order_index }) => [id, order_index]))
  return scenes
    .map((scene) => (next.has(scene.id) ? { ...scene, order_index: next.get(scene.id)! } : scene))
    .sort((a, b) => a.order_index - b.order_index)
}
