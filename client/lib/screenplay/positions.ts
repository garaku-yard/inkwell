/**
 * The line_number for an element inserted at `index` in a scene's elements.
 *
 * Positions come from the neighbours, not the array index: line numbers have
 * gaps once elements are deleted, so an index can name a position another
 * element already holds. Storage moves the holder of a taken position down,
 * so taking the next element's slot is how an insert lands before it.
 */
export function insertPosition(elements: ReadonlyArray<{ line_number: number }>, index: number): number {
  const before = index > 0 ? elements[index - 1] : undefined
  if (before) return before.line_number + 1
  return elements[0]?.line_number ?? 1
}

/**
 * `elements` with `created` placed at `index`, renumbered the way storage
 * renumbers on insert: if `created` took a position already held, that
 * element and every later one move down one. Keeps the editor's copy in step
 * with the stored order, so the next insert reads true neighbours.
 */
export function placeInserted<E extends { id: string; line_number: number }>(elements: E[], index: number, created: E): E[] {
  const taken = elements.some((el) => el.line_number === created.line_number)
  const shifted = taken
    ? elements.map((el) => (el.line_number >= created.line_number ? { ...el, line_number: el.line_number + 1 } : el))
    : [...elements]
  shifted.splice(index, 0, created)
  return shifted
}
