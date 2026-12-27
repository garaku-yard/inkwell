import type React from "react"

/**
 * Generic keyboard primitives shared by every format editor's keymap.
 *
 * Three things live here:
 *   1. getKeyString — canonical "mod+shift+a" string with the
 *      cross-platform Mod token resolving to Cmd on Mac and Ctrl
 *      elsewhere.
 *   2. dispatchKey — looks up a handler from a keymap object and
 *      invokes it with a caller-supplied context.
 *   3. Low-level helpers for the rules every contentEditable-backed
 *      editor ends up rewriting: empty check, start/end-of-element
 *      check, and a double-tap detector factory.
 *
 * Format-specific bindings (screenplay's number-key shortcuts, comic's
 * SMART_NEXT, etc.) live next to their editor — they're tied to the
 * editor's element-type vocabulary and rotate independently of this
 * engine. See `components/editor/screenplay/keymap.ts` for the
 * canonical example.
 */

/** True on Apple platforms where Cmd is the primary modifier. Browsers
 *  expose `metaKey` for Cmd on Mac and the Win key on Windows; we want
 *  the former to count as "Mod" but not the latter. */
function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false
  return /Mac|iPad|iPhone|iPod/.test(navigator.platform)
}

/** Builds a canonical key string with the cross-platform "mod" modifier
 *  collapsing Cmd-on-Mac and Ctrl-elsewhere into a single token. Modifier
 *  order is fixed (mod, shift, alt) so callers building keymap entries
 *  don't need to think about ordering. */
export function getKeyString(e: React.KeyboardEvent): string {
  const mac = isMacPlatform()
  const mod = mac ? e.metaKey : e.ctrlKey
  let key = e.key.toLowerCase()
  if (mod) key = `mod+${key}`
  if (e.shiftKey) key = `shift+${key}`
  if (e.altKey) key = `alt+${key}`
  return key
}

/** Generic shape of a keymap: keys are the strings produced by
 *  getKeyString, values are handlers that receive the event plus
 *  whatever context the caller threads through. Each editor narrows
 *  TContext to its own domain (element id + scene flag + element type
 *  for screenplay; just element id for simpler editors). */
export type Keymap<TContext> = Record<
  string,
  (e: React.KeyboardEvent<HTMLDivElement>, ctx: TContext) => void
>

/** Looks up a handler for the current event in `keymap` and invokes
 *  it. Returns true if a handler ran, false otherwise — useful when
 *  the editor wants to fall through to default browser behaviour. */
export function dispatchKey<TContext>(
  e: React.KeyboardEvent<HTMLDivElement>,
  keymap: Keymap<TContext>,
  ctx: TContext,
): boolean {
  // A menu open over the line (link suggestions, slash commands) has used it.
  if (e.defaultPrevented) return false
  const handler = keymap[getKeyString(e)]
  if (!handler) return false
  handler(e, ctx)
  return true
}

// ─── Selection / element-state helpers ──────────────────────────────

/** True when the contentEditable element is visually empty. Treats
 *  both `""` and the lone `<br>` browsers insert when you delete the
 *  last character as empty — the latter would otherwise let the user
 *  see what looks like an empty bullet that backspace refuses to
 *  delete. */
export function isElementEmpty(el: HTMLElement): boolean {
  const html = el.innerHTML
  return html === "" || html === "<br>"
}

/** True when the caret is at the start of `el`. Handles three shapes:
 *  selection on the element itself, selection on its first text node,
 *  and the empty-element edge case where textContent is zero-length. */
export function isCaretAtElementStart(
  range: Range,
  el: HTMLElement,
): boolean {
  return (
    range.startOffset === 0 &&
    (range.startContainer === el ||
      range.startContainer === el.firstChild ||
      el.textContent?.length === 0)
  )
}

/** True when the caret is collapsed at the end of `el`. Mirrors
 *  isCaretAtElementStart for the closing edge. */
export function isCaretAtElementEnd(
  range: Range,
  el: HTMLElement,
): boolean {
  if (!range.collapsed) return false
  const textLength = el.textContent?.length || 0
  return (
    range.endOffset === textLength ||
    (range.endContainer === el.lastChild &&
      range.endOffset === (range.endContainer.textContent?.length || 0)) ||
    textLength === 0
  )
}

// ─── Double tap ─────────────────────────────────────────────────────

export interface DoubleTap<T> {
  /** Runs `onSingle` at once. A second tap inside the window runs `onDouble`
   *  with what the first one returned, so it can take that back, unless
   *  `canDouble` says the second tap counts as a new one. */
  tap: (onSingle: () => T, onDouble: (first: T) => void, canDouble?: (first: T) => boolean) => void
}

/** The gesture behind Enter (next line) and double Enter (new scene or
 *  chapter). The first tap never waits to see whether a second is coming: that
 *  delayed every new line by the whole window. Keep one per editor mount and
 *  outside the keymap, which is rebuilt when the first tap changes the
 *  document. */
export function createDoubleTap<T>(thresholdMs: number): DoubleTap<T> {
  let last: { at: number; result: T } | null = null
  return {
    tap(onSingle, onDouble, canDouble = () => true) {
      const at = Date.now()
      if (last && at - last.at < thresholdMs && canDouble(last.result)) {
        const { result } = last
        last = null
        onDouble(result)
        return
      }
      last = { at, result: onSingle() }
    },
  }
}
