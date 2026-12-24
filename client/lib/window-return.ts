/** Events this close together are one return to the window. */
const SAME_RETURN_MS = 1000

/**
 * Runs `handler` once each time the writer comes back to the window.
 *
 * Coming back can fire both `focus` and `visibilitychange`, and the latter also
 * fires on leaving, so listening to both directly does the work twice, or while
 * nobody is looking. Returns a function that stops listening.
 */
export function onWindowReturn(handler: () => void): () => void {
  let last = -Infinity
  const onReturn = () => {
    if (document.hidden) return
    const at = performance.now()
    if (at - last < SAME_RETURN_MS) return
    last = at
    handler()
  }
  window.addEventListener("focus", onReturn)
  document.addEventListener("visibilitychange", onReturn)
  return () => {
    window.removeEventListener("focus", onReturn)
    document.removeEventListener("visibilitychange", onReturn)
  }
}
