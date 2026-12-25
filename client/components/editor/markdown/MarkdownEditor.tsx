"use client"

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react"
import { colorMarkdownRange } from "@/lib/editor/markdown-color"

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands"
import { markdown, markdownLanguage } from "@codemirror/lang-markdown"
import { languages as codeLanguages } from "@codemirror/language-data"
import { Annotation, Compartment, EditorState } from "@codemirror/state"
import { EditorView, highlightActiveLine, keymap } from "@codemirror/view"

import {
  linkClickExtension,
  tagClickExtension,
  wikilinkClickExtension,
  wikilinkParser,
} from "./wikilinks"

import { livePreviewPlugin, vaultPathFacet } from "./live-preview"
import { inkwellTheme } from "./theme"

/** Marks text the parent loaded, as opposed to text the writer typed. */
const loadedFromParent = Annotation.define<boolean>()

/** The smallest single replacement turning `current` into `next`. Leaving the
 *  unchanged text alone is what keeps the caret where the writer left it. */
export function changedRange(
  current: string,
  next: string,
): { from: number; to: number; insert: string } {
  const shorter = Math.min(current.length, next.length)
  let from = 0
  while (from < shorter && current[from] === next[from]) from++
  let tail = 0
  while (
    tail < shorter - from &&
    current[current.length - 1 - tail] === next[next.length - 1 - tail]
  ) {
    tail++
  }
  return {
    from,
    to: current.length - tail,
    insert: next.slice(from, next.length - tail),
  }
}

interface MarkdownEditorProps {
  /** Identifies the open document. When it changes, `value` is a different
   *  document and gets its own undo history, so undo can never bring back
   *  text from the one before. */
  documentId?: string | number
  /** Current document value. Treat this like a controlled textarea: pass
   *  state down, mirror onChange calls back up. */
  value: string
  /** Fired with the new string when the writer edits the document. Not fired
   *  for text that arrived through `value`. */
  onChange: (next: string) => void
  /** Called with the target title when the user clicks an Obsidian-style
   *  `[[Wikilink]]`. Implementers typically open the note or create it
   *  if it doesn't exist yet. */
  onWikilinkClick?: (target: string) => void
  /** Called with the tag text (no `#` prefix) when the user clicks an
   *  inline `#tag` span. Typically filters the sidebar to notes tagged
   *  with that value. */
  onTagClick?: (tag: string) => void
  /** Called with the URL when the user clicks a plain markdown link
   *  (`[label](url)`) or autolink (`<https://…>`). Implementers
   *  typically open the URL in the OS browser. Modifier-clicks are
   *  ignored so the user can still place the caret inside link text. */
  onLinkClick?: (url: string) => void
  /** Absolute path to the enclosing vault folder, used to resolve
   *  relative image paths. null/undefined disables local image rendering
   *  — HTTP(S) images still work. */
  vaultPath?: string | null
  /** Placeholder text shown when the document is empty. */
  placeholder?: string
  /** Extra class names applied to the wrapper div, not the editor itself. */
  className?: string
}

export interface MarkdownEditorHandle {
  setTextColor(color: string): boolean
  clearTextColor(): boolean
}

/**
 * CodeMirror 6 editor with Obsidian-style Live Preview rendering. The
 * component is "controlled" in the React sense: the parent holds the
 * markdown source string, and the editor only updates it via onChange.
 *
 * The CM6 view is created once on mount. When the parent rewrites `value`
 * (e.g. the note changed on disk), we detect the divergence and dispatch the
 * changed range into the existing view instead of recreating it, so the undo
 * history and caret survive. A new `documentId` replaces the whole state.
 */
export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(function MarkdownEditor({
  documentId,
  value,
  onChange,
  onWikilinkClick,
  onTagClick,
  onLinkClick,
  vaultPath,
  placeholder,
  className,
}: MarkdownEditorProps, forwardedRef) {
  const host = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  useImperativeHandle(forwardedRef, () => ({
    setTextColor(value: string) {
      const view = viewRef.current
      if (!view) return false
      const selection = view.state.selection.main
      const source = view.state.doc.toString()
      const changed = colorMarkdownRange(source, selection.from, selection.to, value)
      if (!changed) return false
      view.dispatch({ changes: { from: 0, to: source.length, insert: changed.content }, selection: { anchor: changed.selectionStart, head: changed.selectionStart + selection.to - selection.from } })
      view.focus()
      return true
    },
    clearTextColor() {
      const view = viewRef.current
      if (!view) return false
      const selection = view.state.selection.main
      const source = view.state.doc.toString()
      const changed = colorMarkdownRange(source, selection.from, selection.to, null)
      if (!changed) return false
      view.dispatch({ changes: { from: 0, to: source.length, insert: changed.content }, selection: { anchor: changed.selectionStart, head: changed.selectionStart + selection.to - selection.from } })
      view.focus()
      return true
    },
  }), [])
  // Hold the latest onChange in a ref so we don't need to recreate the
  // CodeMirror view every time the parent re-renders with a new handler.
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onWikilinkRef = useRef(onWikilinkClick)
  onWikilinkRef.current = onWikilinkClick
  const onTagRef = useRef(onTagClick)
  onTagRef.current = onTagClick
  const onLinkRef = useRef(onLinkClick)
  onLinkRef.current = onLinkClick

  // Reconfigure target for vault path — swapping the folder mid-session
  // (via the Settings dialog) should re-resolve image paths without
  // needing to unmount + remount the editor.
  const vaultPathCompartment = useRef(new Compartment())

  const createState = (doc: string) =>
    EditorState.create({
      doc,
      extensions: [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown({
          base: markdownLanguage,
          // Lazy-load the language module when the user types a fenced
          // code block with a known lang tag (```ts, ```python, …).
          codeLanguages,
          // Registers `[[Wikilink]]` as a first-class inline syntax node
          // named "Wikilink" with two "WikilinkMark" delimiters, so the
          // live-preview plugin can decorate it like any other construct.
          extensions: [wikilinkParser],
        }),
        livePreviewPlugin,
        vaultPathCompartment.current.of(vaultPathFacet.of(vaultPath ?? null)),
        wikilinkClickExtension(() => onWikilinkRef.current),
        tagClickExtension(() => onTagRef.current),
        linkClickExtension(() => onLinkRef.current),
        EditorView.lineWrapping,
        highlightActiveLine(),
        inkwellTheme,
        EditorView.updateListener.of((update) => {
          // Reporting loaded text as an edit would rewrite the file just for
          // opening it (CodeMirror turns CRLF into LF).
          const typed = update.transactions.some(
            (tr) => tr.docChanged && !tr.annotation(loadedFromParent),
          )
          if (typed) {
            onChangeRef.current(update.state.doc.toString())
          }
        }),
      ],
    })

  const shownDocumentId = useRef(documentId)

  useEffect(() => {
    if (!host.current) return
    const view = new EditorView({ state: createState(value), parent: host.current })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Sync incoming `value` into the live CodeMirror state when they diverge.
  // Skip if the values are already equal to avoid echo loops on every
  // keystroke (onChange → setState → re-render → this effect).
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    if (shownDocumentId.current !== documentId) {
      shownDocumentId.current = documentId
      // Replacing the text strands an unfocused editor's selection on its
      // empty box, where WebKitGTK 2.50 paints a second caret. Drop it first,
      // but leave a caret in another field alone.
      const selection = document.getSelection()
      if (!view.hasFocus && view.contentDOM.contains(selection?.anchorNode ?? null)) {
        selection?.removeAllRanges()
      }
      view.setState(createState(value))
      view.scrollDOM.scrollTop = 0
      return
    }
    const current = view.state.doc.toString()
    // CodeMirror holds LF only, so compare like with like.
    const next = value.replace(/\r\n?/g, "\n")
    if (current === next) return
    view.dispatch({
      changes: changedRange(current, next),
      annotations: loadedFromParent.of(true),
    })
    // createState only reads refs and vaultPath, which has its own effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, documentId])

  // Propagate vault path changes into the live Facet without recreating
  // the editor. Firing a reconfigure dispatch triggers the live-preview
  // plugin's update() which rebuilds decorations against the new path.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: vaultPathCompartment.current.reconfigure(
        vaultPathFacet.of(vaultPath ?? null),
      ),
    })
  }, [vaultPath])

  return (
    <div
      ref={host}
      className={className}
      data-placeholder={placeholder ?? ""}
    />
  )
})
