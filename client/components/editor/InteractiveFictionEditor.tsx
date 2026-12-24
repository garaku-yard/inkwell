"use client"

import { useState, useCallback, useMemo, useEffect, useRef } from "react"
import { Plus, Link2, GitBranch, PenLine, AlertCircle, Check, CheckCircle2, Play, RotateCcw, ChevronLeft, AlignLeft, Split, Braces, StickyNote, Activity, Zap } from "lucide-react"
import { PassageGraph } from "./PassageGraph"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useAuth } from "@/lib/AuthContext"
import { useTheme } from "@/lib/ThemeContext"
import { useToast } from "@/hooks/use-toast"
import { ProjectShell } from "./shared/ProjectShell"
import { PresencePips } from "./shared/PresencePips"
import { EditorToolbar } from "./shared/EditorToolbar"
import { EditorAssistant } from "./shared/EditorWorkspace"
import { useElementAutosave } from "./shared/useElementAutosave"
import { focusContentEditableAtEnd } from "@/lib/editor/element-navigation"
import { dispatchKey } from "@/lib/editor/keymap"
import { createIFKeymap } from "./if/keymap"
import { PassageAutocomplete } from "./if/PassageAutocomplete"
import { CharacterManagerDialog } from "./if/CharacterManagerDialog"
import { StoryToolsDialog } from "./if/StoryToolsDialog"
import { TriggerBlockEditor } from "./if/TriggerBlockEditor"
import { updateScriptElement } from "@/services/editor"
import { exportProjectToText } from "@/lib/export/text-export"
import { exportProjectToTwee } from "@/lib/export/if-twee"
import { useExportToast } from "@/lib/export/use-export-toast"
import { parseTweeToIF } from "@/lib/import/twee"
import { importIntoProject } from "@/lib/import/import-into-project"
import { nextSceneOrder } from "@/lib/editor/scene-order"
import { StableContentEditable } from "./shared/StableContentEditable"
import { InlineTextEditable, InlineFormattingToolbar } from "./shared/InlineTextEditable"
import { plainInlineText, readInlineRuns } from "@/lib/editor/inline-content"
import {
  EditorSidebar,
  type EditorSidebarItem,
} from "./shared/EditorSidebar"
import { useEditorComments } from "./shared/useEditorComments"
import { PagedSheets } from "./shared/PagedSheets"
import { RemoteCarets } from "./shared/RemoteCarets"
import { useEditorRealtime } from "./shared/useEditorRealtime"
import { useEditorDocument } from "./shared/useEditorDocument"
import { useEditorCommentTarget } from "./shared/useEditorCommentTarget"
import { useEditorMutations } from "./shared/useEditorMutations"
import { type RailEntry } from "./shared/EditorToolRail"
import { paginate } from "@/lib/editor/paginate"
import {
  createScene,
  createSceneElement,
  updateElementContent,
  updateSceneContent,
  type ProjectElement,
  type FullProject,
} from "@/services/project"
import {
  EMPTY_IF_STORY_SETTINGS,
  defaultTriggerBlock,
  executePassage,
  executeTrigger,
  initialVariables,
  parsePassageMetadata,
  parseTriggerBlock,
  renamePassageLinks,
  serializePassageMetadata,
  serializeTriggerBlock,
  triggerFromLegacyText,
  type IFExecutionError,
  type IFExecutionEvent,
  type IFPassageMetadata,
  type IFRenderedElement,
  type IFStorySettings,
  type IFTestState,
  type IFVariables,
} from "@/lib/interactive-fiction/runtime"

// Element types:
// body        — prose the player reads
// choice      — [[Choice text -> PassageName]] link(s)
// conditional — {if $flag: [[Yes -> A]] else: [[No -> B]]}
// set         — variable assignment: {set $gold to 10}
// trigger     — named runtime event with ordered reveal/set/conditional actions
// note        — author note, never shown in-game
type IFElementType = "body" | "choice" | "conditional" | "set" | "trigger" | "note"

type IFScene = NonNullable<FullProject["scenes"]>[number]

interface PlaySnapshot {
  passageId: string
  inputVariables: IFVariables
  variables: IFVariables
  rendered: IFRenderedElement[]
  events: IFExecutionEvent[]
  errors: IFExecutionError[]
  firedTriggerIds: string[]
}

/** One renderable unit on the active passage's A4 sheet — its header
 *  (title + link hint), the empty-passage placeholder, or a single
 *  element. IF paginates within the active passage only; passages never
 *  share a sheet (one passage is edited at a time). */
type IFBlock =
  | { key: string; kind: "passageHead"; passage: IFScene }
  | { key: string; kind: "emptyPassage"; passage: IFScene }
  | { key: string; kind: "element"; passage: IFScene; el: ProjectElement }

/** IF's element vocabulary for the right-edge tool rail. The rail
 *  appends to the active passage (IF edits one passage at a time). */
const IF_RAIL_ITEMS: RailEntry[] = [
  { type: "body", label: "Body", icon: AlignLeft },
  { type: "choice", label: "Choice link", icon: Link2 },
  { type: "conditional", label: "Conditional", icon: Split },
  { type: "set", label: "Set variable", icon: Braces },
  { type: "trigger", label: "Event trigger", icon: Zap },
  { type: "note", label: "Author note", icon: StickyNote },
]

// Parse all [[text -> target]] or [[target]] links from a string.
// Tolerant of null/undefined content because elements loaded from the
// database (or freshly created via handleAddElement) can have an
// empty content field that arrives as undefined through the storage
// abstraction in some code paths.
function parseLinks(text: string | null | undefined): string[] {
  if (!text) return []
  text = plainInlineText(text)
  const re = /\[\[(?:[^\]]*?->\s*)?([^\]|>]+?)(?:\s*\|[^\]]*)?\]\]/g
  const targets: string[] = []
  let m
  while ((m = re.exec(text)) !== null) {
    targets.push(m[1].trim())
  }
  return targets
}

// Tokenize a body string into alternating plain-text + link segments
// for the play-mode renderer. Mirrors parseLinks but keeps the
// surrounding text and the visible label so the player can render
// inline clickable spans rather than just listing targets.
type BodySegment =
  | { kind: "text"; value: string; color?: string }
  | { kind: "link"; label: string; target: string }
function tokenizeBody(text: string): BodySegment[] {
  const runs = readInlineRuns(text)
  text = runs.map(run => run.text).join("")
  const re = /\[\[(?:([^\]]*?)\s*->\s*)?([^\]|>]+?)(?:\s*\|[^\]]*)?\]\]/g
  const out: BodySegment[] = []
  const appendText = (from: number, to: number) => {
    let position = 0
    for (const run of runs) {
      const start = Math.max(from, position)
      const end = Math.min(to, position + run.text.length)
      if (start < end) out.push({ kind: "text", value: text.slice(start, end), color: run.color })
      position += run.text.length
    }
  }
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) appendText(last, m.index)
    const target = m[2].trim()
    const label = (m[1]?.trim() || target)
    out.push({ kind: "link", label, target })
    last = re.lastIndex
  }
  if (last < text.length) appendText(last, text.length)
  return out
}

function wordCount(text: string | null | undefined) {
  if (!text) return 0
  return plainInlineText(text).trim().split(/\s+/).filter(Boolean).length
}

interface InteractiveFictionEditorProps {
  projectData: FullProject
}

export function InteractiveFictionEditor({ projectData }: InteractiveFictionEditorProps) {
  const { user } = useAuth()
  const [passages, setPassages] = useState(() => projectData.scenes ?? [])
  const [activePassageId, setActivePassageId] = useState<string | null>(
    () => (projectData.scenes ?? [])[0]?.id ?? null
  )
  const followedExternalTarget = useRef(false)
  useEffect(() => {
    if (followedExternalTarget.current) return
    const targetId = new URLSearchParams(window.location.search).get("target")
    if (!targetId) return
    const passage = passages.find((item) => item.id === targetId || (item.elements ?? []).some((element) => element.id === targetId))
    if (!passage) return
    followedExternalTarget.current = true
    setActivePassageId(passage.id)
    window.setTimeout(() => document.getElementById(targetId === passage.id ? `head-${passage.id}` : `el-${targetId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" }), 100)
  }, [passages])
  const [view, setView] = useState<"write" | "graph" | "play">("write")
  const [storyToolsOpen, setStoryToolsOpen] = useState(false)
  // Play-mode state: cursor passage + back-stack of previously visited
  // passage ids. Resets when the user re-enters play mode from the
  // toolbar so each playthrough starts from the start passage.
  const [playCursor, setPlayCursor] = useState<string | null>(null)
  const [playHistory, setPlayHistory] = useState<PlaySnapshot[]>([])
  const [playInputVariables, setPlayInputVariables] = useState<IFVariables>({})
  const [playVariables, setPlayVariables] = useState<IFVariables>({})
  const [playRendered, setPlayRendered] = useState<IFRenderedElement[]>([])
  const [playEvents, setPlayEvents] = useState<IFExecutionEvent[]>([])
  const [playErrors, setPlayErrors] = useState<IFExecutionError[]>([])
  const [playFiredTriggerIds, setPlayFiredTriggerIds] = useState<string[]>([])
  const [isAIChatOpen, setIsAIChatOpen] = useState(false)
  const { saveStatus, scheduleSave } = useElementAutosave({ userId: user?.id })
  const runExport = useExportToast()
  const { toast } = useToast()
  const { editorFontStack } = useTheme()
  const {
    comments: projectComments,
    onAddComment,
    onUpdateComment,
    onDeleteComment,
    onToggleCommentResolved,
  } = useEditorComments(projectData.id)
  // Last-focused element in the active passage — what a new comment attaches to.
  const [focusedElementId, setFocusedElementId] = useState<string | null>(null)

  const activePassage = passages.find(p => p.id === activePassageId) ?? null
  const storySettings = useMemo(
    () => parsePassageMetadata(passages[0]?.content).story ?? EMPTY_IF_STORY_SETTINGS,
    [passages],
  )

  const enterPlayPassage = useCallback((passageId: string, variables: IFVariables, priorEvents: IFExecutionEvent[] = []) => {
    const passage = passages.find((item) => item.id === passageId)
    if (!passage) return
    const result = executePassage(passage, variables, storySettings.variables)
    setPlayCursor(passageId)
    setPlayInputVariables({ ...variables })
    setPlayVariables(result.variables)
    setPlayRendered(result.elements)
    setPlayEvents([...priorEvents, ...result.events])
    setPlayErrors(result.errors)
  }, [passages, storySettings.variables])

  const startPlay = useCallback(() => {
    const start = passages.find((passage) => passage.id === storySettings.startPassageId) ?? passages[0]
    setPlayHistory([])
    setPlayEvents([])
    setPlayFiredTriggerIds([])
    if (!start) {
      setPlayCursor(null); setPlayInputVariables({}); setPlayVariables({}); setPlayRendered([]); setPlayErrors([])
      return
    }
    enterPlayPassage(start.id, initialVariables(storySettings.variables), [])
  }, [enterPlayPassage, passages, storySettings.startPassageId, storySettings.variables])

  const loadTestState = useCallback((state: IFTestState) => {
    setPlayHistory([])
    setPlayEvents([])
    setPlayFiredTriggerIds([])
    enterPlayPassage(state.passageId, state.variables, [])
    setView("play")
  }, [enterPlayPassage])

  const saveStoryTools = useCallback(async (settings: IFStorySettings, passageId: string | null, passageMetadata: IFPassageMetadata) => {
    if (!user?.id || passages.length === 0) return
    const updates = new Map<string, string>()
    const first = passages[0]
    const firstMetadata = parsePassageMetadata(first.content)
    updates.set(first.id, serializePassageMetadata({ ...firstMetadata, story: settings }))
    if (passageId) {
      const current = parsePassageMetadata(passages.find((item) => item.id === passageId)?.content)
      updates.set(passageId, serializePassageMetadata({
        ...current,
        tags: passageMetadata.tags,
        color: passageMetadata.color,
        condition: passageMetadata.condition,
        note: passageMetadata.note,
        story: passageId === first.id ? settings : current.story,
      }))
    }
    await Promise.all([...updates].map(([id, content]) => updateSceneContent(id, user.id, content)))
    setPassages((current) => current.map((passage) => updates.has(passage.id) ? { ...passage, content: updates.get(passage.id)! } : passage))
    toast({ title: "Story settings saved", description: "Passage details and test states are saved; author details stay out of Play." })
  }, [passages, toast, user?.id])

  const renameStartRef = useRef<Map<string, string>>(new Map())
  const finishPassageRename = useCallback(async (passageId: string, nextName: string) => {
    const previous = renameStartRef.current.get(passageId)?.trim()
    renameStartRef.current.delete(passageId)
    const next = nextName.trim()
    if (!previous || !next || previous.toLowerCase() === next.toLowerCase()) return
    const changed: Array<{ id: string; content: string }> = []
    setPassages((current) => current.map((passage) => ({
      ...passage,
      elements: (passage.elements ?? []).map((element) => {
        const content = renamePassageLinks(element.content, previous, next)
        if (content !== element.content) changed.push({ id: element.id, content })
        return content === element.content ? element : { ...element, content }
      }),
    })))
    await Promise.all(changed.map((item) => updateElementContent(item.id, user?.id ?? "", item.content)))
  }, [user?.id])

  // Opening a project with no passages leaves nothing selected. If passages
  // then appear — imported, or written by an agent through the MCP bridge —
  // land on the first one instead of leaving the writer on an empty pane with
  // a full sidebar.
  useEffect(() => {
    if (!activePassageId && passages.length > 0) setActivePassageId(passages[0].id)
  }, [activePassageId, passages])
  // Live collaboration via the shared hook (no-op on the desktop build): live
  // edit sync, remote carets, focus reporting, and soft-lock markers. Passing
  // focusId makes the hook report the active passage and key peersByElement (live
  // + durable advisory locks) by passage — the pips in the rail and the banner.
  const writeSurfaceRef = useRef<HTMLDivElement | null>(null)
  const { broadcastEdit, subscribeCarets, peersByElement: peersByPassage } = useEditorRealtime({
    projectId: projectData.id,
    userId: user?.id,
    scenes: passages,
    setScenes: setPassages,
    surfaceRef: writeSurfaceRef,
    focusId: activePassageId,
    focusLabel: activePassage?.scene_heading || "Untitled",
  })
  const { handleContentChange, refreshDocument } = useEditorDocument({
    projectId: projectData.id,
    userId: user?.id,
    units: passages,
    setUnits: setPassages,
    scheduleSave,
    broadcastEdit,
  })
  const { createUnit, insertElement, deleteElement } = useEditorMutations({
    projectId: projectData.id, userId: user?.id, units: passages, setUnits: setPassages,
  })

  const activeCommentTarget = useEditorCommentTarget({ units: passages, focusedElementId, activeUnitId: activePassageId })

  const sidebarItems = useMemo<EditorSidebarItem[]>(
    () =>
      passages.map((passage, i) => {
        const wc = (passage.elements ?? []).reduce((a, el) => a + wordCount(el.content), 0)
        const outLinks = (passage.elements ?? []).reduce((a, el) => a + parseLinks(el.content).length, 0)
        const bits: string[] = []
        if (i === 0) bits.push("Start")
        if (wc > 0) bits.push(`${wc}w`)
        if (outLinks > 0) bits.push(`${outLinks} link${outLinks !== 1 ? "s" : ""}`)
        const here = peersByPassage.get(passage.id)
        return {
          id: passage.id,
          title: passage.scene_heading || "Untitled",
          index: i + 1,
          meta: bits.length ? bits.join(" · ") : undefined,
          searchText: `${passage.scene_heading} ${(passage.elements ?? []).map((e) => e.content).join(" ")}`,
          commentTargetIds: [passage.id, ...(passage.elements ?? []).map((e) => e.id)],
          adornment: here && here.length ? <PresencePips peers={here} /> : undefined,
        }
      }),
    [passages, peersByPassage],
  )

  // Build a set of all passage names for link validation
  const passageNames = new Set(passages.map(p => p.scene_heading.toLowerCase().trim()))

  const totalLinks = passages.reduce((acc, p) =>
    acc + (p.elements ?? []).reduce((a, el) => a + parseLinks(el.content).length, 0), 0)

  // A passage created with no elements would render an empty-state placeholder
  // whose keystrokes were never persisted (a real body element was only created
  // on Enter) — typed text looked "Saved" but vanished on reload. seedBody
  // creates a real, saveable body element so the body always routes through the
  // normal save path. Guarded per-passage so rapid input / the effect below
  // can't create duplicates.
  const seedingRef = useRef<string | null>(null)
  const seedBody = useCallback(async (passageId: string, content: string) => {
    if (!user?.id || seedingRef.current === passageId) return
    seedingRef.current = passageId
    try {
      const el = await createSceneElement(projectData.id, passageId, user.id, {
        element_type: "body",
        content,
        order_index: 0,
      })
      setPassages(prev => prev.map(p =>
        p.id === passageId && (p.elements ?? []).length === 0
          ? { ...p, elements: [el] }
          : p,
      ))
      // When seeded from a keystroke, move focus into the real element so the
      // writer keeps typing without interruption.
      if (content) {
        setTimeout(() => {
          const div = document.getElementById(`el-${el.id}`)
          if (!div) return
          div.focus()
          const range = document.createRange()
          range.selectNodeContents(div)
          range.collapse(false)
          const sel = window.getSelection()
          sel?.removeAllRanges()
          sel?.addRange(range)
        }, 30)
      }
    } catch {
      /* leave the placeholder in place; the next keystroke retries */
    } finally {
      if (seedingRef.current === passageId) seedingRef.current = null
    }
  }, [user?.id, projectData.id])

  // Ensure the active passage has a body element to type into, created up front
  // so there's no unsaved-keystroke window when the writer starts.
  useEffect(() => {
    if (!activePassageId) return
    const passage = passages.find(p => p.id === activePassageId)
    if (passage && (passage.elements ?? []).length === 0) void seedBody(activePassageId, "")
  }, [activePassageId, passages, seedBody])

  const handleAddPassage = async (name = "") => {
    const passage = await createUnit({ title: name })
    if (!passage) return
    setActivePassageId(passage.id)
    setView("write")
  }

  // Import a Twee 3 file as new passages appended to this project.
  const handleImportTwee = async (text: string, fileName: string) => {
    if (!user?.id) return
    const title = fileName.replace(/\.[^/.]+$/, "")
    const parsed = parseTweeToIF(text, title)
    try {
      const created = await importIntoProject(projectData.id, user.id, parsed, nextSceneOrder(passages))
      setPassages((prev) => [...prev, ...created])
      if (created[0]) {
        setActivePassageId(created[0].id)
        setView("write")
      }
      const word = created.length === 1 ? "passage" : "passages"
      toast({ title: "Import complete", description: `Added ${created.length} ${word} from ${fileName}.` })
    } catch (err) {
      console.error("Failed to import:", err)
      toast({
        title: "Import failed",
        description: err instanceof Error ? err.message : "Couldn't import that file.",
        variant: "destructive",
      })
    }
  }

  const handleAddElement = async (type: IFElementType) => {
    if (!activePassageId) return
    const defaults: Record<IFElementType, string> = {
      body: "",
      choice: "[[Option text -> Passage Name]]",
      conditional: "{if $flag: [[Yes -> Passage A]] else: [[No -> Passage B]]}",
      set: "{set $variable to value}",
      trigger: serializeTriggerBlock(defaultTriggerBlock()),
      note: "",
    }
    const el = await insertElement(activePassageId, {
      elementType: type,
      content: defaults[type],
    })
    if (!el) return
    setTimeout(() => {
      const div = document.getElementById(`el-${el.id}`)
      if (!div) return
      div.focus()
      if (type !== "body" && type !== "note") {
        const range = document.createRange()
        range.selectNodeContents(div)
        window.getSelection()?.removeAllRanges()
        window.getSelection()?.addRange(range)
      }
    }, 50)
  }

  const handleDeleteElement = useCallback(
    async (passageId: string, elementId: string) => {
      const passage = passages.find((p) => p.id === passageId)
      if (!passage) return
      const ids = (passage.elements ?? []).map((el) => el.id)
      const idx = ids.indexOf(elementId)
      const prevId = idx > 0 ? ids[idx - 1] : null
      // Before the delete, so the caret doesn't wait for it to be stored.
      if (prevId) focusContentEditableAtEnd(document.getElementById(`el-${prevId}`))

      try {
        await deleteElement(passageId, elementId)
      } catch (err) {
        console.error("Failed to delete element:", err)
        toast({
          title: "Couldn't delete that element",
          description: err instanceof Error ? err.message : "Try again, or refresh if it persists.",
          variant: "destructive",
        })
      }
    },
    [deleteElement, passages, toast],
  )

  const keyMap = useMemo(
    () =>
      createIFKeymap({
        activePassage,
        insertElementAtEnd: (type) => void handleAddElement(type),
        deleteEmptyElement: (passageId, elementId) =>
          void handleDeleteElement(passageId, elementId),
      }),
    // handleAddElement intentionally omitted to avoid re-creating the keymap each render
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activePassage, handleDeleteElement],
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>, el: ProjectElement) => {
      if (!activePassageId) return
      dispatchKey(e, keyMap, {
        passageId: activePassageId,
        elementId: el.id,
        elementType: el.element_type as IFElementType,
      })
    },
    [keyMap, activePassageId],
  )

  // Autocomplete state — non-null while the caret sits inside an
  // unclosed [[…]] token. Tracks which element triggered the popup
  // and the query text typed since the [[.
  const [autocomplete, setAutocomplete] = useState<{
    elementId: string
    query: string
    bracketStart: number
    position: { top: number; left: number }
  } | null>(null)

  // Computes the autocomplete context for the current caret. Returns
  // null when the caret isn't inside an open `[[` token (no
  // dropdown). The check walks the element's plain text up to the
  // caret offset, finds the last `[[`, and refuses to trigger if a
  // `]]` already closed it.
  const computeAutocompleteContext = useCallback(
    (elementId: string): typeof autocomplete => {
      if (typeof window === "undefined") return null
      const el = document.getElementById(`el-${elementId}`)
      if (!el) return null
      const sel = window.getSelection()
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null
      const range = sel.getRangeAt(0)
      // Plain-text contentEditable: the caret offset against the
      // element's textContent is the offset within the single text
      // node. Bail out gracefully if the structure ever grows nested.
      if (range.startContainer !== el && range.startContainer.parentElement !== el) {
        return null
      }
      const text = el.textContent ?? ""
      // Walk a Range from the element start to the caret to get the
      // plain-text offset, regardless of which child node the caret
      // sits in.
      const probe = document.createRange()
      probe.setStart(el, 0)
      probe.setEnd(range.startContainer, range.startOffset)
      const beforeCaret = probe.toString()
      const lastOpen = beforeCaret.lastIndexOf("[[")
      if (lastOpen === -1) return null
      // Refuse if a `]]` already closes the token between [[ and the
      // caret — user has finished a link.
      if (beforeCaret.slice(lastOpen).includes("]]")) return null
      // Refuse if the user typed a newline inside the token; links
      // don't span lines.
      const query = beforeCaret.slice(lastOpen + 2)
      if (query.includes("\n")) return null
      // Position below the caret using the range's bounding client
      // rect. A zero-width range still has a valid rect on most
      // browsers; if it doesn't (rare), fall back to the element's
      // top-left.
      const rangeRect = range.getBoundingClientRect()
      const elRect = el.getBoundingClientRect()
      const top =
        (rangeRect.bottom > 0 ? rangeRect.bottom : elRect.bottom) + 4
      const left = rangeRect.left > 0 ? rangeRect.left : elRect.left
      void text
      return {
        elementId,
        query,
        bracketStart: lastOpen,
        position: { top, left },
      }
    },
    [],
  )

  const insertLinkAt = useCallback((elementId: string, name: string) => {
    const el = document.getElementById(`el-${elementId}`)
    if (!el) return
    const text = el.textContent ?? ""
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0) return
    const range = sel.getRangeAt(0)
    const probe = document.createRange()
    probe.setStart(el, 0)
    probe.setEnd(range.startContainer, range.startOffset)
    const caretOffset = probe.toString().length
    const lastOpen = text.lastIndexOf("[[", caretOffset)
    if (lastOpen === -1) return

    const before = text.slice(0, lastOpen)
    const after = text.slice(caretOffset)
    const next = `${before}[[${name}]]${after}`
    el.textContent = next

    // Place the caret right after the inserted ]] so the user can
    // keep typing.
    const newOffset = lastOpen + 2 + name.length + 2
    const textNode = el.firstChild
    if (textNode) {
      const newRange = document.createRange()
      newRange.setStart(textNode, Math.min(newOffset, textNode.textContent?.length ?? 0))
      newRange.collapse(true)
      sel.removeAllRanges()
      sel.addRange(newRange)
    }

    // Trigger React's onInput by firing an input event so the
    // controlled handleContentChange picks up the new content for
    // autosave + state.
    el.dispatchEvent(new Event("input", { bubbles: true }))
    setAutocomplete(null)
  }, [])

  const handleAutocompleteSelect = useCallback(
    (name: string) => {
      if (!autocomplete) return
      insertLinkAt(autocomplete.elementId, name)
    },
    [autocomplete, insertLinkAt],
  )

  const handleAutocompleteCreate = useCallback(
    async (name: string) => {
      if (!autocomplete) return
      const targetElementId = autocomplete.elementId
      // Insert the link immediately (writes against the current
      // caret); creating the passage happens as a background side
      // effect so the user isn't waiting on the network round-trip.
      insertLinkAt(targetElementId, name)
      try {
        // Don't switch focus to the new passage — the user is mid-link
        // in the current one. handleAddPassage normally activates the
        // new passage; reuse the underlying createScene call directly.
        if (user?.id) {
          await createScene(projectData.id, user.id, {
            scene_heading: name,
            content: "",
            order_index: nextSceneOrder(passages),
          }).then((p) => {
            setPassages((prev) => [...prev, { ...p, elements: [] }])
          })
        }
      } catch (err) {
        console.error("Failed to create passage:", err)
      }
    },
    [autocomplete, insertLinkAt, projectData.id, passages, user?.id],
  )

  const navigateToPassage = (name: string) => {
    const target = passages.find(p => p.scene_heading.toLowerCase().trim() === name.toLowerCase().trim())
    if (target) setActivePassageId(target.id)
  }

  // Pack the *active passage* onto A4 sheets — no cross-passage pagination,
  // since IF edits one passage at a time. A long passage still flows onto
  // additional sheets within itself.
  const writeSheets = useMemo<IFBlock[][]>(() => {
    if (!activePassage) return []
    const blocks: IFBlock[] = [
      { key: `head-${activePassage.id}`, kind: "passageHead", passage: activePassage },
    ]
    const els = activePassage.elements ?? []
    if (els.length === 0) {
      blocks.push({ key: `empty-${activePassage.id}`, kind: "emptyPassage", passage: activePassage })
    } else {
      els.forEach((el) => blocks.push({ key: el.id, kind: "element", passage: activePassage, el }))
    }
    const estimate = (b: IFBlock): number => {
      if (b.kind === "passageHead") {
        const metadata = parsePassageMetadata(b.passage.content)
        return 205 + (metadata.condition ? 48 + Math.ceil(metadata.condition.length / 75) * 20 : 0) + (metadata.note ? 48 + Math.ceil(metadata.note.length / 75) * 20 : 0)
      }
      if (b.kind === "emptyPassage") return 40
      switch (b.el.element_type) {
        case "choice":
          return 80
        case "conditional":
          return 88
        case "set":
          return 64
        case "trigger":
          return 210
        case "note":
          return 64
        default: {
          const len = plainInlineText(b.el.content ?? "").length
          return 16 + Math.max(1, Math.ceil(len / 80)) * 28
        }
      }
    }
    return paginate(blocks, estimate, { maxHeight: 940 })
  }, [activePassage])

  // Rail click: append the chosen element type to the active passage.
  const handleRailSelect = (type: string) => {
    void handleAddElement(type as IFElementType)
  }

  /** Render one passage element with its per-type IF styling + link badges. */
  const renderIFElement = (el: ProjectElement) => {
    if (el.element_type === "body") {
      const legacyTrigger = triggerFromLegacyText(el.content)
      return (
        <div>
          {legacyTrigger && (
            <div className="mb-2 flex items-center justify-between gap-3 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs">
              <span>This reads like a trigger note, but it does not run yet.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0"
                onClick={() => {
                  const content = serializeTriggerBlock(legacyTrigger)
                  void updateScriptElement(el.id, { elementType: "trigger", content }).then((updated) => {
                    setPassages((current) => current.map((passage) => ({
                      ...passage,
                      elements: (passage.elements ?? []).map((item) => item.id === el.id ? updated : item),
                    })))
                    toast({ title: "Trigger converted", description: "Add the ordered actions that should run when this event fires." })
                  }).catch((error) => toast({ title: "Couldn't convert trigger", description: error instanceof Error ? error.message : "Try again.", variant: "destructive" }))
                }}
              >
                <Zap className="mr-1 h-3 w-3" /> Convert
              </Button>
            </div>
          )}
          <InlineTextEditable
            id={`el-${el.id}`}
            value={el.content}
            onValueChange={(next) => {
              handleContentChange(el.id, next, false)
              setAutocomplete(computeAutocompleteContext(el.id))
            }}
            onKeyDown={(e) => handleKeyDown(e, el)}
            className="outline-none text-base leading-relaxed min-h-[1.5rem] empty:before:content-['Passage\00a0text…'] empty:before:text-muted-foreground/50"
          />
        </div>
      )
    }

    if (el.element_type === "choice") {
      const targets = parseLinks(el.content)
      return (
        <div>
          <StableContentEditable
            id={`el-${el.id}`}
            value={el.content}
            onValueChange={(next) => {
              handleContentChange(el.id, next, false)
              setAutocomplete(computeAutocompleteContext(el.id))
            }}
            onKeyDown={(e) => handleKeyDown(e, el)}
            className="outline-none font-mono text-sm text-primary bg-primary/5 border border-primary/20 rounded-md px-3 py-1.5 min-h-[2rem] leading-relaxed"
          />
          {targets.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-1.5 pl-1">
              {targets.map((target, i) => {
                const exists = passageNames.has(target.toLowerCase().trim())
                return (
                  <button
                    key={i}
                    onClick={() => {
                      if (exists) navigateToPassage(target)
                      else void handleAddPassage(target)
                    }}
                    className={cn(
                      "flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-colors cursor-pointer",
                      exists
                        ? "border-green-500/30 text-green-700 dark:text-green-400 bg-green-500/5 hover:bg-green-500/10"
                        : "border-destructive/40 text-destructive bg-destructive/5 hover:bg-destructive/10 font-semibold underline underline-offset-2"
                    )}
                    aria-label={exists ? `Go to "${target}"` : `Missing passage "${target}" — click to create`}
                    title={
                      exists
                        ? `Go to "${target}"`
                        : `Click to create passage "${target}"`
                    }
                  >
                    {exists
                      ? <CheckCircle2 className="h-2.5 w-2.5" />
                      : <AlertCircle className="h-2.5 w-2.5" />}
                    {!exists && <span className="sr-only">Missing: </span>}
                    {target}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )
    }

    if (el.element_type === "conditional") {
      const targets = parseLinks(el.content)
      return (
        <div>
          <StableContentEditable
            id={`el-${el.id}`}
            value={el.content}
            onValueChange={(next) => handleContentChange(el.id, next, false)}
            onKeyDown={(e) => handleKeyDown(e, el)}
            className="outline-none font-mono text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/40 rounded-md px-3 py-2 min-h-[2rem] leading-relaxed"
          />
          {targets.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-1.5 pl-1">
              {targets.map((target, i) => {
                const exists = passageNames.has(target.toLowerCase().trim())
                return (
                  <button
                    key={i}
                    onClick={() => exists && navigateToPassage(target)}
                    className={cn(
                      "flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-colors",
                      exists
                        ? "border-green-500/30 text-green-700 dark:text-green-400 bg-green-500/5 hover:bg-green-500/10 cursor-pointer"
                        : "border-destructive/40 text-destructive bg-destructive/5 cursor-default font-semibold underline underline-offset-2"
                    )}
                    aria-label={exists ? `Go to "${target}"` : `Missing passage "${target}"`}
                  >
                    {exists ? <CheckCircle2 className="h-2.5 w-2.5" /> : <AlertCircle className="h-2.5 w-2.5" />}
                    {!exists && <span className="sr-only">Missing: </span>}
                    {target}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )
    }

    if (el.element_type === "set") {
      return (
        <div>
          <div className="text-xs uppercase tracking-widest text-muted-foreground/50 mb-0.5 pl-1 select-none">Variable</div>
          <StableContentEditable
            id={`el-${el.id}`}
            value={el.content}
            onValueChange={(next) => handleContentChange(el.id, next, false)}
            onKeyDown={(e) => handleKeyDown(e, el)}
            className="outline-none font-mono text-xs text-violet-700 dark:text-violet-400 bg-violet-500/5 border border-violet-500/20 rounded-md px-3 py-1.5 min-h-[1.5rem] leading-relaxed"
          />
        </div>
      )
    }

    if (el.element_type === "trigger") {
      return (
        <TriggerBlockEditor
          id={`el-${el.id}`}
          value={el.content}
          onValueChange={(next) => handleContentChange(el.id, next, false)}
        />
      )
    }

    if (el.element_type === "note") {
      return (
        <div className="opacity-60 hover:opacity-100 transition-opacity">
          <div className="text-xs uppercase tracking-widest text-muted-foreground/50 mb-0.5 pl-1 select-none">Author note</div>
          <InlineTextEditable
            id={`el-${el.id}`}
            value={el.content}
            onValueChange={(next) => handleContentChange(el.id, next, false)}
            className="outline-none text-sm italic text-muted-foreground bg-muted/40 border border-border/50 rounded-md px-3 py-1.5 min-h-[1.5rem] leading-relaxed empty:before:content-['Note\00a0(not\00a0shown\00a0in\00a0game)…'] empty:before:text-muted-foreground/50"
          />
        </div>
      )
    }

    return null
  }

  /** Render any write-view block — passage header, empty placeholder, or element. */
  const renderBlock = (b: IFBlock) => {
    if (b.kind === "passageHead") {
      const isStart = b.passage.id === (storySettings.startPassageId ?? passages[0]?.id)
      const here = peersByPassage.get(b.passage.id)
      const metadata = parsePassageMetadata(b.passage.content)
      return (
        <div style={metadata.color ? { borderTop: `3px solid ${metadata.color}`, paddingTop: "0.75rem" } : undefined}>
          {here && here.length > 0 && (
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-0.5 text-xs text-muted-foreground">
              <PresencePips peers={here} />
              <span>
                {here.map((p) => p.name).join(", ")} {here.length === 1 ? "is" : "are"} also editing
              </span>
            </div>
          )}
          <div className="mb-1">
            {isStart && (
              <span className="text-xs font-bold uppercase tracking-wider text-primary mb-2 block">
                Start passage
              </span>
            )}
            <StableContentEditable
              id={`head-${b.passage.id}`}
              value={b.passage.scene_heading ?? ""}
              onValueChange={(next) => handleContentChange(b.passage.id, next, true)}
              onFocus={() => renameStartRef.current.set(b.passage.id, b.passage.scene_heading)}
              onBlur={(event) => void finishPassageRename(b.passage.id, event.currentTarget.textContent ?? "")}
              className="text-xl font-bold outline-none pb-2 border-b empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground/50"
              data-placeholder="Passage name"
            />
            {metadata.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {metadata.tags.map((tag) => <span key={tag} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{tag}</span>)}
              </div>
            )}
            <div className="mt-3 rounded-md border border-dashed bg-muted/30 px-3 py-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-muted-foreground">Author-only passage details</span>
                <button type="button" className="text-primary hover:underline" onClick={() => setStoryToolsOpen(true)}>
                  {metadata.condition || metadata.note ? "Edit details" : "Add details"}
                </button>
              </div>
              {metadata.condition && <p className="mt-2 whitespace-pre-wrap"><span className="font-semibold">Planning condition:</span> {metadata.condition}</p>}
              {metadata.note && <p className="mt-2 whitespace-pre-wrap"><span className="font-semibold">Author note:</span> {metadata.note}</p>}
            </div>
          </div>
          <p className="text-xs text-muted-foreground/50 mb-8 mt-1.5">
            Link with{" "}
            <code className="font-mono bg-muted px-1 rounded text-xs">[[Choice text → PassageName]]</code>
            {" "}or{" "}
            <code className="font-mono bg-muted px-1 rounded text-xs">[[PassageName]]</code>
          </p>
        </div>
      )
    }
    if (b.kind === "emptyPassage") {
      return (
        <StableContentEditable
          value=""
          // First keystroke before the auto-seed effect lands creates the body
          // element with the typed text, so nothing is ever dropped.
          onValueChange={(next) => { if (next) void seedBody(b.passage.id, next) }}
          className="outline-none text-base leading-relaxed min-h-[1.5rem] empty:before:content-['Write\00a0passage\00a0text…'] empty:before:text-muted-foreground/50"
          onKeyDown={async (e) => {
            if (e.key === "Enter") { e.preventDefault(); await handleAddElement("body") }
          }}
        />
      )
    }
    return <div className="mb-2">{renderIFElement(b.el)}</div>
  }

  return (
    <>
    <ProjectShell
      projectId={projectData.id}
      title={projectData.title}
      category={projectData.category}
      current="editor"
      sidebar={
      /* Passage list sidebar — shared rail (searchable) + comments. */
      <EditorSidebar
        headerIcon={GitBranch}
        headerLabel="Passages"
        stats={[
          { icon: GitBranch, label: `${passages.length} ${passages.length === 1 ? "passage" : "passages"}` },
          { icon: Link2, label: `${totalLinks} ${totalLinks === 1 ? "link" : "links"}` },
        ]}
        items={sidebarItems}
        activeItemId={activePassageId}
        onItemClick={(id) => {
          setActivePassageId(id)
          setView("write")
        }}
        addLabel="Add passage"
        onAdd={() => handleAddPassage()}
        emptyLabel="No passages yet."
        searchable
        searchPlaceholder="Search names + body…"
        comments={projectComments}
        activeCommentTarget={activeCommentTarget}
        onAddComment={onAddComment}
        onUpdateComment={onUpdateComment}
        onDeleteComment={onDeleteComment}
        onToggleCommentResolved={onToggleCommentResolved}
      />
      }
      toolbar={
        <EditorToolbar
          title={projectData.title}
          projectId={projectData.id}
          category={projectData.category}
          saveStatus={saveStatus}
          onToggleAI={() => setIsAIChatOpen(o => !o)}
          isAIOpen={isAIChatOpen}
          importItems={[
            {
              label: "Twee 3 (.twee)",
              accept: ".twee,.tw,.txt",
              onFile: (text, fileName) => void handleImportTwee(text, fileName),
            },
          ]}
          exportItems={[
            {
              label: "Export as Plain Text (.txt)",
              onClick: () => void runExport({
                extension: "txt",
                projectTitle: projectData.title,
                run: () => exportProjectToText({ ...projectData, scenes: passages }),
              }),
            },
            {
              label: "Export as Twee 3 (.twee)",
              onClick: () => void runExport({
                extension: "twee",
                projectTitle: projectData.title,
                run: () => exportProjectToTwee({ ...projectData, scenes: passages }),
              }),
            },
          ]}
          leading={
            <div className="flex items-center gap-2">
            <InlineFormattingToolbar />
            <div role="group" aria-label="View mode" className="flex items-center rounded-md border overflow-hidden text-xs">
              <button
                onClick={() => setView("write")}
                aria-pressed={view === "write"}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 transition-colors",
                  view === "write" ? "bg-primary text-primary-foreground" : "hover:bg-muted text-muted-foreground"
                )}
              >
                <PenLine className="h-3 w-3" /> Write
              </button>
              <button
                onClick={() => setView("graph")}
                aria-pressed={view === "graph"}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 transition-colors",
                  view === "graph" ? "bg-primary text-primary-foreground" : "hover:bg-muted text-muted-foreground"
                )}
              >
                <GitBranch className="h-3 w-3" /> Graph
              </button>
              <button
                onClick={() => {
                  startPlay()
                  setView("play")
                }}
                aria-pressed={view === "play"}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 transition-colors",
                  view === "play" ? "bg-primary text-primary-foreground" : "hover:bg-muted text-muted-foreground"
                )}
              >
                <Play className="h-3 w-3" /> Play
              </button>
            </div>
            <CharacterManagerDialog projectId={projectData.id} userId={user?.id} passages={passages} />
            <StoryToolsDialog
              open={storyToolsOpen}
              onOpenChange={setStoryToolsOpen}
              passages={passages}
              activePassageId={activePassageId}
              runtimePassageId={playCursor}
              runtimeVariables={playInputVariables}
              settings={storySettings}
              onSave={saveStoryTools}
              onSelectPassage={(id) => { setActivePassageId(id); setView("write") }}
              onLoadTestState={loadTestState}
            />
            </div>
          }
        />
      }
    >
        <div className="flex h-full overflow-hidden">
        {/* Graph view */}
        {view === "graph" && (
          <div className="flex-1 overflow-hidden">
            <PassageGraph
              passages={passages}
              activePassageId={activePassageId}
              onSelectPassage={(id) => { setActivePassageId(id); setView("write") }}
            />
          </div>
        )}

        {/* Play view — runtime preview. Renders the cursor passage
            with [[links]] turned into clickable choices and a
            back-stack for stepping out of dead ends. */}
        {view === "play" && (() => {
          const cursor = passages.find(p => p.id === playCursor) ?? null
          const navigateTo = (target: string) => {
            const next = passages.find(
              p => p.scene_heading.toLowerCase().trim() === target.toLowerCase().trim(),
            )
            if (!next || !playCursor) return
            setPlayHistory(prev => [...prev, {
              passageId: playCursor,
              inputVariables: { ...playInputVariables },
              variables: { ...playVariables },
              rendered: playRendered,
              events: playEvents,
              errors: playErrors,
              firedTriggerIds: playFiredTriggerIds,
            }])
            enterPlayPassage(next.id, playVariables, playEvents)
          }
          const goBack = () => {
            setPlayHistory(prev => {
              if (prev.length === 0) return prev
              const previous = prev[prev.length - 1]
              setPlayCursor(previous.passageId)
              setPlayInputVariables(previous.inputVariables)
              setPlayVariables(previous.variables)
              setPlayRendered(previous.rendered)
              setPlayEvents(previous.events)
              setPlayErrors(previous.errors)
              setPlayFiredTriggerIds(previous.firedTriggerIds)
              return prev.slice(0, -1)
            })
          }
          const restart = startPlay
          const triggerElements = (cursor?.elements ?? []).filter((element) => element.element_type === "trigger")
          const triggerElementIds = new Set(triggerElements.map((element) => element.id))
          const passageErrors = playErrors.filter((error) => !triggerElementIds.has(error.elementId))
          return (
            <div className="flex-1 overflow-y-auto inkwell-quiet-scroll bg-secondary dark:bg-background">
              {/* The same background is repeated on this inner page, and it is
                  not redundant: once the passage is long enough to scroll,
                  WebKit moves the content into a scrolling-contents layer that
                  the scroller's own background does not paint, and text with no
                  opaque backdrop *in its own layer* drops to grayscale AA over
                  this deliberately-transparent window. Measured on two passages
                  of one build: the one that fits renders at 92% colour fringing
                  on 1.78px stems, the one that scrolls at 0.0% on 2.53px —
                  zero fringing is the signature of the fallback, not of clean
                  text. Same fix as EditorSidebar; see the note there. */}
              <div className="mx-auto max-w-[1040px] bg-secondary px-8 py-10 dark:bg-background">
                {/* Player toolbar */}
                <div className="flex items-center justify-between mb-6 text-xs text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 gap-1 text-xs"
                      onClick={goBack}
                      disabled={playHistory.length === 0}
                    >
                      <ChevronLeft className="h-3 w-3" /> Back
                    </Button>
                    <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={restart}>
                      <RotateCcw className="h-3 w-3" /> Restart
                    </Button>
                  </div>
                  <span>
                    {playHistory.length === 0 ? "Start" : `Step ${playHistory.length + 1}`}
                  </span>
                </div>

                {!cursor ? (
                  <div className="text-center py-16">
                    <p className="text-muted-foreground text-sm mb-4">
                      No passages to play yet.
                    </p>
                    <Button size="sm" onClick={() => { setView("write"); handleAddPassage("Start") }}>
                      Create the first passage
                    </Button>
                  </div>
                ) : (
                  <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_260px]">
                  <article className="prose prose-sm max-w-none">
                    <h2 className="text-xl font-semibold mb-6">
                      {cursor.scene_heading || "Untitled"}
                    </h2>
                    {passageErrors.length > 0 && (
                      <div className="not-prose my-4 rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-xs text-destructive">
                        <div className="mb-1.5 flex items-center gap-1.5 font-medium">
                          <AlertCircle className="h-3.5 w-3.5" /> Story logic needs attention
                        </div>
                        <ul className="space-y-1 pl-5">
                          {passageErrors.map((error, index) => <li key={`${error.elementId}-${index}`} className="list-disc">{error.message}</li>)}
                        </ul>
                      </div>
                    )}
                    {playRendered.map((el) => {
                      // body and choice both tokenize identically; the
                      // difference is presentation. Choice elements
                      // bunch into a button stack at the end of the
                      // passage; body elements get inline links.
                      const segments = tokenizeBody(el.content)
                      if (el.type === "choice") {
                        return (
                          <div key={el.id} className="my-2">
                            {segments.map((seg, i) =>
                              seg.kind === "link" ? (
                                <Button
                                  key={i}
                                  variant="outline"
                                  className="block w-full justify-start text-left mb-2 h-auto whitespace-normal py-2"
                                  disabled={!passages.find(p => p.scene_heading.toLowerCase().trim() === seg.target.toLowerCase().trim())}
                                  onClick={() => navigateTo(seg.target)}
                                >
                                  → {seg.label}
                                </Button>
                              ) : (
                                seg.value.trim() && (
                                  <span key={i} className="text-sm text-muted-foreground block mb-2">
                                    {seg.value}
                                  </span>
                                )
                              ),
                            )}
                          </div>
                        )
                      }
                      // body — inline rendering with clickable links.
                      return (
                        <p key={el.id} className="my-3 leading-relaxed">
                          {segments.map((seg, i) =>
                            seg.kind === "link" ? (
                              <button
                                key={i}
                                className="underline text-primary hover:text-primary/80 disabled:text-muted-foreground/50 disabled:no-underline"
                                disabled={!passages.find(p => p.scene_heading.toLowerCase().trim() === seg.target.toLowerCase().trim())}
                                onClick={() => navigateTo(seg.target)}
                              >
                                {seg.label}
                              </button>
                            ) : (
                              <span key={i} style={seg.color ? { color: seg.color } : undefined}>{seg.value}</span>
                            ),
                          )}
                        </p>
                      )
                    })}
                  </article>
                  <aside className="space-y-4 text-xs">
                    <section className="rounded-lg border bg-background/70 p-3.5 shadow-sm">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 font-semibold"><Zap className="h-3.5 w-3.5 text-orange-600 dark:text-orange-300" /> Events</h3>
                        {triggerElements.length > 0 && <span className="text-[10px] tabular-nums text-muted-foreground">{triggerElements.length}</span>}
                      </div>
                      {triggerElements.length === 0 ? (
                        <p className="text-muted-foreground">No events in this passage.</p>
                      ) : (
                        <div className="space-y-2.5">
                          {triggerElements.map((element) => {
                            let trigger
                            try { trigger = parseTriggerBlock(element.content) } catch {
                              return (
                                <div key={element.id} className="rounded-md border border-destructive/25 bg-destructive/5 p-2.5 text-destructive">
                                  <div className="flex items-center gap-1.5 font-medium"><AlertCircle className="h-3.5 w-3.5" /> Event needs attention</div>
                                  <p className="mt-1 text-[11px] text-destructive/80">Open Write to repair this event.</p>
                                </div>
                              )
                            }
                            const fired = playFiredTriggerIds.includes(element.id)
                            const eventErrors = playErrors.filter((error) => error.elementId === element.id)
                            const hasErrors = eventErrors.length > 0
                            return (
                              <div key={element.id} className={cn("overflow-hidden rounded-md border bg-background transition-colors", hasErrors && "border-destructive/30")}>
                                <button
                                  type="button"
                                  className="group flex w-full items-start gap-2.5 p-2.5 text-left transition-colors hover:bg-accent/50 disabled:cursor-default disabled:hover:bg-transparent"
                                  disabled={trigger.once && fired}
                                  aria-label={`${fired && !trigger.once ? "Run again" : "Run"} ${trigger.label}`}
                                  onClick={() => {
                                    const result = executeTrigger(cursor.id, element.id, trigger, playVariables, storySettings.variables, playEvents.length)
                                    setPlayVariables(result.variables)
                                    setPlayRendered((current) => [...current, ...result.elements])
                                    setPlayEvents((current) => [...current, ...result.events])
                                    setPlayErrors((current) => [...current.filter((error) => error.elementId !== element.id), ...result.errors])
                                    if (trigger.once) setPlayFiredTriggerIds((current) => current.includes(element.id) ? current : [...current, element.id])
                                  }}
                                >
                                  <span className={cn("mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full", hasErrors ? "bg-destructive/10 text-destructive" : fired ? "bg-primary/10 text-primary" : "bg-orange-500/10 text-orange-700 dark:text-orange-300")}>
                                    {hasErrors ? <AlertCircle className="h-3.5 w-3.5" /> : fired ? <Check className="h-3.5 w-3.5" /> : <Zap className="h-3.5 w-3.5" />}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block break-words font-medium leading-4 text-foreground">{trigger.label || "Untitled event"}</span>
                                    <span className="mt-1 block break-all font-mono text-[10px] leading-3.5 text-muted-foreground">{trigger.event}</span>
                                  </span>
                                  <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
                                    {hasErrors ? "Issue" : fired ? (trigger.once ? "Fired" : "Again") : (trigger.once ? "Once" : "Repeat")}
                                  </span>
                                </button>
                                {hasErrors && (
                                  <div className="border-t border-destructive/20 bg-destructive/5 px-2.5 py-2 text-[11px] text-destructive">
                                    {eventErrors.map((error, index) => {
                                      const actionIndex = trigger.actions.findIndex((action) => action.id === error.actionId)
                                      return (
                                        <div key={`${error.actionId ?? "event"}-${index}`} className="flex items-start gap-1.5">
                                          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                                          <span>{actionIndex >= 0 ? `Action ${actionIndex + 1}: ` : ""}{error.message === "Trigger action is empty" ? "Add content before running this event." : error.message}</span>
                                        </div>
                                      )
                                    })}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </section>
                    <section className="rounded-lg border bg-background/70 p-3.5 shadow-sm">
                      <h3 className="mb-2 font-semibold">Variable watch</h3>
                      {Object.keys(playVariables).length === 0 ? <p className="text-muted-foreground">No variables set.</p> : (
                        <dl className="space-y-1.5 font-mono">
                          {Object.entries(playVariables).sort(([a], [b]) => a.localeCompare(b)).map(([name, value]) => (
                            <div key={name} className="flex justify-between gap-2"><dt>${name}</dt><dd className="truncate text-muted-foreground">{JSON.stringify(value)}</dd></div>
                          ))}
                        </dl>
                      )}
                    </section>
                    <section className="rounded-lg border bg-background/70 p-3.5 shadow-sm">
                      <h3 className="mb-2 flex items-center gap-1.5 font-semibold"><Activity className="h-3.5 w-3.5" /> Execution history</h3>
                      {playEvents.length === 0 ? <p className="text-muted-foreground">No logic executed yet.</p> : (
                        <ol className="inkwell-quiet-scroll max-h-60 space-y-2 overflow-y-auto pr-1 text-muted-foreground">{playEvents.map((event, index) => <li key={`${event.elementId}-${index}`} className="flex gap-2 leading-4"><span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" /><span>{event.message}</span></li>)}</ol>
                      )}
                    </section>
                  </aside>
                  </div>
                )}
              </div>
            </div>
          )
        })()}

        {/* Write view — the active passage on an A4 sheet, element tool
            rail riding the margin. */}
        {view === "write" && (
          <div
            ref={writeSurfaceRef}
            className="relative flex flex-1 overflow-hidden"
            onFocus={(e) => {
              // Structured blocks (trigger, conditional, set variable) focus an
              // inner field, so resolve the enclosing block. Focusing the
              // passage heading targets the passage itself.
              const block = (e.target as HTMLElement).closest?.('[id^="el-"], [id^="head-"]')
              if (!block) return
              setFocusedElementId(block.id.startsWith("el-") ? block.id.slice(3) : null)
            }}
          >
            <PagedSheets
              pages={writeSheets}
              renderBlock={renderBlock}
              fontFamily={editorFontStack("if")}
              railItems={IF_RAIL_ITEMS}
              onRailSelect={handleRailSelect}
              railStorageKey="editor.rail.if"
              pageIdPrefix="if-page"
              isEmpty={!activePassage}
              emptyState={
                <div className="flex flex-col items-center justify-center gap-4 py-32 text-center">
                  <p className="text-muted-foreground text-sm">No passages yet.</p>
                  <Button size="sm" onClick={() => handleAddPassage("Start")}>
                    <Plus className="h-3.5 w-3.5 mr-1.5" /> Create Start passage
                  </Button>
                </div>
              }
            />
            <RemoteCarets containerRef={writeSurfaceRef} subscribeCarets={subscribeCarets} />
          </div>
        )}
        <EditorAssistant
          isOpen={isAIChatOpen}
          onClose={() => setIsAIChatOpen(false)}
          category={projectData.category}
          projectId={projectData.id}
          currentUnitId={activePassageId ?? passages[0]?.id}
          onToolComplete={() => void refreshDocument().catch(() => {})}
        />
        </div>
    </ProjectShell>
      {autocomplete && (
        <PassageAutocomplete
          passages={passages.map((p) => p.scene_heading).filter(Boolean)}
          query={autocomplete.query}
          position={autocomplete.position}
          onSelect={handleAutocompleteSelect}
          onCreate={handleAutocompleteCreate}
          onDismiss={() => setAutocomplete(null)}
        />
      )}
    </>
  )
}
