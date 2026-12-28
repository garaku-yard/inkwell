"use client"

import type React from "react"
import { useState, useRef, useCallback, useMemo, useEffect } from "react"
import { ProjectShell } from "./shared/ProjectShell"
import { EditorToolbar } from "./shared/EditorToolbar"
import { InlineFormattingToolbar } from "./shared/InlineTextEditable"
import { type RailEntry } from "./shared/EditorToolRail"
import { PagedSheets, type SheetMetrics } from "./shared/PagedSheets"
import { useEditorRealtime } from "./shared/useEditorRealtime"
import { paginate } from "@/lib/editor/paginate"
import { inlineLabelText } from "@/lib/editor/inline-content"
import { SidePanel } from "./SidePanel"
import { EditableElement } from "./EditableElement"
import { parseFdx } from "@/lib/import/screenplay-fdx"
import { importIntoProject } from "@/lib/import/import-into-project"
import { nextSceneOrder } from "@/lib/editor/scene-order"
import {
  updateProject,
  updateSceneContent,
  type FullProject,
  type Scene,
  type ProjectElement,
} from "@/services/project"
import { dispatchKey } from "@/lib/editor/keymap";
import { createScreenplayEnterTap, createScreenplayKeymap } from "./screenplay/keymap";
import { ELEMENT_ORDER, SCRIPT_ELEMENT_CONFIG, type ToolbarScriptElementType } from "@/lib/helpers/screenplay-config"
import { EditorWorkspace } from "./shared/EditorWorkspace"
import { useScreenplayElements } from "./screenplay/useScreenplayElements"
import { useEditorComments } from "./shared/useEditorComments"
import { useElementAutosave } from "./shared/useElementAutosave"
import { useEditorDocument } from "./shared/useEditorDocument"
import { useAuth } from "@/lib/AuthContext"
import { useTheme } from "@/lib/ThemeContext"
import { exportScreenplayToFDX } from "@/lib/export/screenplay-fdx"
import { useExportToast } from "@/lib/export/use-export-toast"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import { ScreenplayExportDialog } from "./screenplay/ScreenplayExportDialog"
import { continuedCueIds, groupSpeeches } from "@/lib/screenplay/speech"
import { readTitlePage, withTitlePage, type TitlePage } from "@/lib/project-metadata"
import { TitlePageDialog } from "./screenplay/TitlePageDialog"
import { SceneNumbersMenu } from "./screenplay/SceneNumbersMenu"
import { ReportsDialog } from "./screenplay/ReportsDialog"
import { RevisionsMenu } from "./screenplay/RevisionsMenu"
import { lockedSceneNumber, readScreenplaySettings, sceneNumbers, withScreenplaySettings } from "@/lib/screenplay/scene-numbers"
import { readDocumentMetadata, writeDocumentMetadata } from "@/lib/editor/document-metadata"
import { updateScriptElement } from "@/services/editor"
import {
  CUT_SEPARATOR, elementRevisionDetail, readRevisions, removeLatestRevision, revisionInUse, revisedFormatting, sceneRevisionDetail, revisionDate, revisionSwatch, startRevision, withRevisions,
  type RevisionDetail, type Revisions,
} from "@/lib/screenplay/revisions"

/** Today as YYYY-MM-DD in the writer's own time zone. */
const localDate = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
}
import {
  compareSceneNumbers, omittedToPrint, readLockedPages, withLockedPages, withOmittedScenes, withSceneOmitted,
} from "@/lib/screenplay/locked-pages"
import type { ScreenplaySubmissionOptions } from "@/lib/export/screenplay-pdf"

type ScriptItem = { type: "SCENE_HEADING"; data: Scene } | { type: "ELEMENT"; data: ProjectElement }

interface ScreenplayEditorProps {
  projectData: FullProject
}

/** Screenplay element vocabulary for the right-edge tool rail — the
 *  active (non "coming soon") element types in script order. Clicking one
 *  transforms the focused element or inserts a fresh one; with nothing focused,
 *  Scene starts a new scene and everything else inserts. */
const SCREENPLAY_RAIL_ITEMS: RailEntry[] = ELEMENT_ORDER.filter(
  (type) => !("comingSoon" in SCRIPT_ELEMENT_CONFIG[type] && SCRIPT_ELEMENT_CONFIG[type].comingSoon),
).map((type) => ({
  type,
  label: SCRIPT_ELEMENT_CONFIG[type].tooltip,
  icon: SCRIPT_ELEMENT_CONFIG[type].icon,
}))

/** True US-Letter geometry for the screenplay sheets. Page count is semantic
 *  here (1 page ≈ 1 minute of screen time), so the 8.5×11in paper and inch
 *  margins are preserved exactly from the old EditorPane. */
const US_LETTER: SheetMetrics = {
  width: "8.5in",
  minHeight: "11in",
  paddingClass: "pt-[1in] pb-[1in] pl-[1.5in] pr-[1in]",
  contentClass: "text-[12pt] leading-[1.5]",
  pageNumber: { position: "top-right", render: (n) => `Page ${n}` },
}

/** One renderable unit on a screenplay page — a scene heading, an element, or
 *  a dual-dialogue pair laid out as two columns — carrying its precomputed
 *  owning-scene id so renderBlock stays dumb. */
type ScreenplayBlock =
  | { key: string; kind: "item"; item: ScriptItem; currentSceneId: string }
  | { key: string; kind: "dual"; left: ProjectElement[]; right: ProjectElement[]; currentSceneId: string }
  | { key: string; kind: "omitted"; number: string }

// Page-height estimate constants, ported verbatim from the old EditorPane so the
// page count is byte-for-byte identical (US Letter: 9in content × 96 DPI).
const PAGE_CONTENT_HEIGHT = 9 * 96 // 864px
const LINE_HEIGHT = 24 // 12pt at 1.5 line-height
const ELEMENT_PADDING = 8 // py-1 = 4px top + 4px bottom

function estimateText(content: string | undefined, charsPerLine: number): number {
  const lines = Math.max(1, Math.ceil((content?.length || 0) / charsPerLine))
  return lines * LINE_HEIGHT + ELEMENT_PADDING
}

function estimateScreenplayBlock(b: ScreenplayBlock): number {
  if (b.kind === "omitted") return estimateText("OMITTED", 60)
  if (b.kind === "dual") {
    // Each column is about half the line; the taller column sets the height.
    const column = (elements: ProjectElement[]) => elements.reduce((sum, el) => sum + estimateText(el.content, 28), 0)
    return Math.max(column(b.left), column(b.right))
  }
  return estimateText(b.item.type === "SCENE_HEADING" ? b.item.data.scene_heading : b.item.data.content, 60)
}

const plainText = (html: string) => html.replace(/<[^>]+>/g, "")


/** Interactive empty state for a script with no scenes yet. Focusable, and
 *  creates the first scene on a double-Enter (matching the original behaviour). */
function ScreenplayEmptyState({ onAddNewScene }: { onAddNewScene: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const lastEnterRef = useRef(0)
  const DOUBLE_ENTER_THRESHOLD = 300

  useEffect(() => {
    const t = setTimeout(() => ref.current?.focus(), 100)
    return () => clearTimeout(t)
  }, [])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return
    e.preventDefault()
    const now = Date.now()
    if (now - lastEnterRef.current < DOUBLE_ENTER_THRESHOLD) onAddNewScene()
    lastEnterRef.current = now
  }

  return (
    <div
      ref={ref}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="flex h-full items-start justify-center pt-20 outline-none"
    >
      <div className="text-muted-foreground text-sm text-center">
        <p className="mb-2">
          Press <kbd className="px-2 py-1 bg-muted rounded border">Enter</kbd> twice to create a new scene
        </p>
        <p>or click Scene in the toolbar</p>
      </div>
    </div>
  )
}

export function ScreenplayEditor({ projectData: initialProjectData }: ScreenplayEditorProps) {
  const { user } = useAuth()
  const { toast } = useToast()
  const { editorFontStack } = useTheme()
  const runExport = useExportToast()
  const [project, setProject] = useState<FullProject>(initialProjectData)
  const projectRef = useRef(project)
  projectRef.current = project
  const [activeElementId, setActiveElementId] = useState<string | null>(null)
  const [activeElementType, setActiveElementType] = useState<ToolbarScriptElementType | "SCENE_HEADING" | null>(null)
  const [focusAtEndId, setFocusAtEndId] = useState<string | null>(null)
  const [isAIChatOpen, setIsAIChatOpen] = useState(false)
  const { saveStatus, scheduleSave, flushSave } = useElementAutosave({ userId: user?.id, debounceMs: 2000 })
  const elementRefs = useRef<Map<string, HTMLDivElement | null>>(new Map())
  const sidePanelRef = useRef<HTMLDivElement>(null)

  // Live co-editing + remote carets (no-op on the desktop build). The shared
  // hook works on a Scene[] setter, so adapt the FullProject state to one.
  const writeSurfaceRef = useRef<HTMLDivElement | null>(null)
  const setScenes = useCallback((value: React.SetStateAction<Scene[]>) => {
    setProject((p) => ({
      ...p,
      scenes: typeof value === "function" ? (value as (s: Scene[]) => Scene[])(p.scenes ?? []) : value,
    }))
  }, [])
  // The scene the caret sits in — derived from the focused element (which may be
  // a scene heading or one of its elements) — reported as focus so screenplay
  // users take part in presence "editing X" and durable soft-locks. Screenplay's
  // writing surface is paginated (no scene rail on the page), so the soft-lock
  // pips live in the SidePanel's scene lists (peersByElement, keyed by scene id);
  // the header presence bar covers who else is in the room.
  const activeScene = activeElementId
    ? (project.scenes ?? []).find(
        (s) => s.id === activeElementId || (s.elements ?? []).some((el) => el.id === activeElementId),
      )
    : undefined
  const { broadcastEdit, subscribeCarets, peersByElement } = useEditorRealtime({
    projectId: project.id,
    userId: user?.id,
    scenes: project.scenes ?? [],
    setScenes,
    surfaceRef: writeSurfaceRef,
    focusId: activeScene?.id,
    focusLabel: inlineLabelText(activeScene?.scene_heading ?? "") || "Untitled",
  })
  // While a revision set is active, the first real edit to an element or a
  // heading stamps it with the set, so it prints with the set's asterisk.
  // `content` is the edited text: an edit that leaves it as stored marks nothing.
  // The first mark in a set keeps the line as it read before, for the margin
  // popover; `cut` is text deleted beside the line.
  const activeRevision = readRevisions(project.metadata).active
  const marked = useRef(new Set<string>())
  const markRevised = useCallback((id: string, isScene: boolean, content?: string, cut?: string) => {
    if (!activeRevision || !user?.id || id.startsWith("new-")) return
    if (!cut && marked.current.has(`${id}:${activeRevision}`)) return
    const scenes = projectRef.current.scenes ?? []
    if (isScene) {
      const scene = scenes.find((s) => s.id === id)
      if (!scene) return
      const metadata = readDocumentMetadata(scene.content ?? "")
      const already = metadata.revision === activeRevision
      if ((already && !cut) || (!already && content === scene.scene_heading)) return
      marked.current.add(`${id}:${activeRevision}`)
      const next = writeDocumentMetadata(scene.content ?? "", already
        ? { revisionCut: metadata.revisionCut ? `${metadata.revisionCut}${CUT_SEPARATOR}${cut}` : cut }
        : { revision: activeRevision, revisionBefore: scene.scene_heading, revisionCut: cut })
      setScenes((current) => current.map((s) => (s.id === id ? { ...s, content: next } : s)))
      void updateSceneContent(id, user.id, next).catch(() => marked.current.delete(`${id}:${activeRevision}`))
      return
    }
    const element = scenes.flatMap((s) => s.elements ?? []).find((el) => el.id === id)
    if (!element || content === element.content) return
    const formatting = revisedFormatting(element, activeRevision, cut)
    if (!formatting) return
    marked.current.add(`${id}:${activeRevision}`)
    setScenes((current) => current.map((s) => ({
      ...s,
      elements: s.elements?.map((el) => (el.id === id ? { ...el, formatting } : el)),
    })))
    void updateScriptElement(id, { formatting }).catch(() => marked.current.delete(`${id}:${activeRevision}`))
  }, [activeRevision, user?.id, setScenes])
  const markRevisedNearby = useCallback(
    (id: string, isScene: boolean, cut?: string) => markRevised(id, isScene, undefined, cut),
    [markRevised],
  )
  const scheduleRevisedSave = useCallback((id: string, content: string, isScene: boolean) => {
    scheduleSave(id, content, isScene)
    markRevised(id, isScene, content)
  }, [scheduleSave, markRevised])

  const { handleContentChange, refreshDocument } = useEditorDocument({
    projectId: project.id,
    userId: user?.id,
    units: project.scenes ?? [],
    setUnits: setScenes,
    scheduleSave: scheduleRevisedSave,
    broadcastEdit,
    updateStateOnChange: false,
    skipTemporaryIds: true,
  })

  // Comments use the same shared model as the other five editors: a flat list
  // loaded once + reload-after-write. The inline EditableElement badge and the
  // SidePanel both derive from this list (see unresolvedCountByElement below).
  const {
    comments: projectComments,
    onAddComment: handleAddComment,
    onUpdateComment: handleUpdateComment,
    onDeleteComment: handleDeleteComment,
    onToggleCommentResolved: handleToggleCommentResolved,
  } = useEditorComments(project.id)

  const blurTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const hasInitialFocused = useRef(false)

  const handleFocusHandled = useCallback(() => {
    setFocusAtEndId(null)
  }, [])

  const allScenes = useMemo(() => project?.scenes || [], [project.scenes])

  // Scene numbers: shown per the project setting; locked numbers live in each
  // scene's metadata (see lib/screenplay/scene-numbers.ts).
  const showSceneNumbers = readScreenplaySettings(project.metadata).sceneNumbers === true
  const numbersLocked = useMemo(() => allScenes.some((scene) => lockedSceneNumber(scene.content)), [allScenes])
  const displayedNumbers = useMemo(
    () => (showSceneNumbers ? sceneNumbers(allScenes, (scene) => lockedSceneNumber(scene.content)) : null),
    [allScenes, showSceneNumbers],
  )
  const totalScenes = allScenes.length
  const totalElements = useMemo(
    () => allScenes.reduce((acc, scene) => acc + (scene.elements?.length || 0), 0),
    [allScenes],
  )

  const flattenedScriptItems: ScriptItem[] = useMemo(() => {
    if (!project?.scenes?.length) return []

    return project.scenes.flatMap((scene) => [
      { type: "SCENE_HEADING", data: scene },
      ...(scene.elements?.map((el): ScriptItem => ({ type: "ELEMENT", data: el })) || []),
    ])
  }, [project.scenes])

  // Scroll an element into view by its own DOM node. Nothing is virtualized, so
  // every element is always mounted in elementRefs — landing on the element
  // itself is more precise than the old scroll-to-its-page-center hop.
  const scrollToElement = useCallback((elementId: string) => {
    elementRefs.current.get(elementId)?.scrollIntoView({ behavior: "smooth", block: "center" })
  }, [])

  // Helper function to focus an element and place cursor at end
  const focusElementAtEnd = useCallback((elementId: string, delay: number = 100) => {
    const giveUpAt = Date.now() + delay + 2000
    const focus = () => {
      const element = elementRefs.current.get(elementId)
      // A line that was just added may not have rendered yet.
      if (!element && Date.now() < giveUpAt) requestAnimationFrame(focus)
      if (element) {
        element.focus()
        // Place cursor at end after focus
        requestAnimationFrame(() => {
          const selection = window.getSelection()
          if (selection && element) {
            const range = document.createRange()
            range.selectNodeContents(element)
            range.collapse(false) // false = collapse to end
            selection.removeAllRanges()
            selection.addRange(range)
          }
        })
      }
    }
    setTimeout(focus, delay)
  }, [])

  // Focus the last element when opening the project. All elements mount on the
  // first render (no virtualization), so focusElementAtEnd's own timeout +
  // requestAnimationFrame is enough — no 500ms / double-rAF dance needed.
  useEffect(() => {
    if (hasInitialFocused.current || flattenedScriptItems.length === 0) return
    hasInitialFocused.current = true
    const lastId = flattenedScriptItems[flattenedScriptItems.length - 1].data.id
    scrollToElement(lastId)
    focusElementAtEnd(lastId, 0)
  }, [flattenedScriptItems, scrollToElement, focusElementAtEnd])

  // Unresolved-comment count per element/scene id, derived from the flat list —
  // drives the inline badge in EditableElement (and matches how SidePanel
  // counts). Recomputed only when the comment list changes.
  const unresolvedCountByElement = useMemo(() => {
    const map = new Map<string, number>()
    for (const c of projectComments) {
      if (c.isResolved || !c.elementId) continue
      map.set(c.elementId, (map.get(c.elementId) ?? 0) + 1)
    }
    return map
  }, [projectComments])

  const handleFinalizeUpdate = useCallback(
    (id: string, content: string, isScene: boolean) => {
      if (id.startsWith("new-")) return
      if (!user?.id) return

      // Sync the finalised content into React state so the sidebar (scene list,
      // structure tab) reflects what the user actually typed. We only do this on
      // blur, not on every keystroke — contentEditable owns keystroke-level state
      // to avoid a re-render cascade across all elements while typing.
      setScenes((current) => current.map((scene: Scene) => {
          if (isScene && scene.id === id) {
            return { ...scene, scene_heading: content }
          }
          if (!isScene && scene.elements?.some((el: ProjectElement) => el.id === id)) {
            return {
              ...scene,
              elements: scene.elements.map((el: ProjectElement) =>
                el.id === id ? { ...el, content } : el,
              ),
            }
          }
          return scene
        }))
      scheduleSave(id, content, isScene)
      flushSave()
    },
    [flushSave, scheduleSave, setScenes, user?.id],
  )

  const handleFocus = useCallback((id: string, type: ToolbarScriptElementType | "SCENE_HEADING" | null) => {
    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current)
      blurTimeoutRef.current = null
    }
    setActiveElementId(id)
    if (type && type !== "SCENE_HEADING") {
      setActiveElementType(type)
    } else {
      setActiveElementType(null)
    }
  }, [])

  const handleBlur = useCallback(() => {
    blurTimeoutRef.current = setTimeout(() => {
      // Keep the active element when focus moves into the side panel (e.g.
      // clicking a comment). Rail clicks are handled separately —
      // handleRailSelect cancels this timeout before it can fire.
      if (sidePanelRef.current && sidePanelRef.current.contains(document.activeElement)) {
        return
      }
      setActiveElementId(null)
      setActiveElementType(null)
    }, 50)
  }, [])

  const {
    handleInsertElement,
    handleTransformElement,
    handleDeleteElement,
    handleDeleteScene,
    handleSelectAll,
    handleChangeElementType,
    handleNavigateToPrevious,
    handleNavigateToNext,
    handleAddNewScene,
  } = useScreenplayElements({
    project,
    setProject,
    activeElementId,
    setActiveElementType,
    flattenedScriptItems,
    allScenes,
    elementRefs,
    scrollToElement,
    focusElementAtEnd,
    userId: user?.id,
    toast,
    revision: activeRevision,
    onRevised: markRevisedNearby,
    onSceneDeleted: (scene) => {
      void saveMetadata((metadata) => withSceneOmitted(metadata, lockedSceneNumber(scene.content)), "Couldn't keep the deleted scene's number")
    },
  })

  const [enterTap] = useState(createScreenplayEnterTap)
  const keyMap = useMemo(() => createScreenplayKeymap({
    handleFinalizeUpdate,
    handleInsertElement,
    handleDeleteScene,
    handleDeleteElement,
    handleSelectAll,
    handleChangeElementType,
    handleNavigateToPrevious,
    handleNavigateToNext,
    handleAddNewScene,
  }, enterTap), [
    enterTap,
    handleFinalizeUpdate,
    handleInsertElement,
    handleDeleteScene,
    handleDeleteElement,
    handleSelectAll,
    handleChangeElementType,
    handleNavigateToPrevious,
    handleNavigateToNext,
    handleAddNewScene,
  ]);

  const handleKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLDivElement>,
      elementId: string,
      isScene: boolean,
      elementType: ToolbarScriptElementType | "SCENE_HEADING",
    ) => {
      dispatchKey(e, keyMap, { elementId, isScene, elementType });
    },
    [keyMap],
  );

  // Rail click — with an element focused, retype it (unless it's already that
  // type); with nothing focused, Scene starts a new scene and everything else
  // inserts. The rail lives in the page margin, so clicking it blurs the editor;
  // cancel the pending blur-clear first so the active element survives until the
  // transform runs (handleTransformElement reads activeElementId).
  const handleRailSelect = useCallback(
    (type: string) => {
      if (blurTimeoutRef.current) {
        clearTimeout(blurTimeoutRef.current)
        blurTimeoutRef.current = null
      }
      const t = type as ToolbarScriptElementType | "SCENE_HEADING"
      if (activeElementId) {
        if (activeElementType !== t) handleTransformElement(t)
      } else if (t === "SCENE_HEADING") {
        handleAddNewScene()
      } else {
        handleInsertElement(t as ToolbarScriptElementType)
      }
    },
    [activeElementId, activeElementType, handleTransformElement, handleInsertElement, handleAddNewScene],
  )

  const toggleAIChat = useCallback(() => {
    setIsAIChatOpen((prev) => !prev)
  }, [])

  // Import a Final Draft (.fdx) file as new scenes appended to THIS project
  // (the dashboard's Import still creates a new project — editor Import imports
  // into the open one).
  const handleImportFdx = async (text: string, fileName: string) => {
    if (!user?.id) return
    try {
      const parsed = parseFdx(text)
      const created = await importIntoProject(project.id, user.id, parsed, nextSceneOrder(project.scenes ?? []))
      setProject((prev) => ({ ...prev, scenes: [...(prev.scenes ?? []), ...created] }))
      if (created[0]) scrollToElement(created[0].id)
      const word = created.length === 1 ? "scene" : "scenes"
      toast({ title: "Import complete", description: `Added ${created.length} ${word} from ${fileName}.${parsed.notes.map((note) => ` ${note}`).join("")}${parsed.revisions || parsed.lockedPages || parsed.omittedScenes ? " Revision marks, locked pages and omitted scenes belong to that script and were left out; open the file as its own project to keep them." : ""}${parsed.warnings.length ? ` Unsupported paragraph types preserved as Action: ${parsed.warnings.join(", ")}.` : ""}${parsed.unsupportedStyles.length ? ` Unsupported inline styles omitted: ${parsed.unsupportedStyles.join(", ")}.` : ""}` })
    } catch (err) {
      console.error("Failed to import FDX:", err)
      toast({
        title: "Import failed",
        description: err instanceof Error ? err.message : "Couldn't import that file.",
        variant: "destructive",
      })
    }
  }

  // Pack scene headings + elements onto US-Letter sheets. The estimate is the
  // old EditorPane's verbatim, so the page count is identical; no
  // startsNewSheetBefore — a scene mid-page is correct for screenplays.
  // With scene numbers shown, a deleted scene's locked number keeps its place as OMITTED.
  const omitted = useMemo(
    () => (displayedNumbers ? omittedToPrint(project.metadata, displayedNumbers.values()) : []),
    [displayedNumbers, project.metadata],
  )

  const pages = useMemo<ScreenplayBlock[][]>(() => {
    const pending = [...omitted]
    const omittedBefore = (number: string | undefined): ScreenplayBlock[] => {
      const count = number === undefined ? pending.length : pending.findIndex((n) => compareSceneNumbers(n, number) >= 0)
      return pending.splice(0, count < 0 ? pending.length : count).map((n) => ({ key: `omitted-${n}`, kind: "omitted", number: n }))
    }
    const blocks: ScreenplayBlock[] = (project.scenes ?? []).flatMap((scene): ScreenplayBlock[] => [
      ...(displayedNumbers?.has(scene.id) ? omittedBefore(displayedNumbers.get(scene.id)) : []),
      { key: scene.id, kind: "item", item: { type: "SCENE_HEADING", data: scene }, currentSceneId: scene.id },
      ...groupSpeeches(scene.elements ?? []).map((run): ScreenplayBlock => run.kind === "dual"
        ? { key: `dual-${run.left[0].id}`, kind: "dual", left: run.left, right: run.right, currentSceneId: scene.id }
        : { key: run.element.id, kind: "item", item: { type: "ELEMENT", data: run.element }, currentSceneId: run.element.scene_id || scene.id }),
    ])
    blocks.push(...omittedBefore(undefined))
    return paginate(blocks, estimateScreenplayBlock, { maxHeight: PAGE_CONTENT_HEIGHT })
  }, [project.scenes, omitted, displayedNumbers])

  // Each revision set's on-screen mark, by set id.
  // The newest set can be taken back while no line carries its mark yet.
  const latestUnused = useMemo(() => {
    const latest = readRevisions(project.metadata).sets.at(-1)
    return !!latest && !revisionInUse(project.scenes ?? [], latest.id)
  }, [project.metadata, project.scenes])

  const revisionMarks = useMemo(
    () => new Map(readRevisions(project.metadata).sets.map((set) => [
      set.id, { color: set.color, label: [`${set.color} revision`, revisionDate(set.date)].filter(Boolean).join(", "), swatch: revisionSwatch(set.color) },
    ])),
    [project.metadata],
  )

  // What each marked line's asterisk says when opened: how it read before
  // its set first changed it, or that the set added it, and what was cut beside it.
  const revisionNotes = useMemo(() => {
    const notes = new Map<string, { label: string; swatch: string; lines: string[] }>()
    // The editor doesn't write typing back into project state, so the stored
    // "before" is shown as is rather than compared with the line's text.
    const note = (id: string, detail: RevisionDetail | undefined, type?: string) => {
      const mark = detail && revisionMarks.get(detail.revision)
      if (!detail || !mark) return
      const lines: string[] = []
      if (detail.before === undefined && !detail.cut) lines.push(`Added in ${mark.color}.`)
      if (detail.before !== undefined) {
        lines.push(`Before: ${inlineLabelText(detail.before).trim() || "(empty)"}`)
        if (type && detail.beforeType && detail.beforeType !== type) {
          lines.push(`Was ${SCRIPT_ELEMENT_CONFIG[detail.beforeType as keyof typeof SCRIPT_ELEMENT_CONFIG]?.tooltip ?? detail.beforeType}.`)
        }
      }
      for (const cut of detail.cut?.split(CUT_SEPARATOR) ?? []) {
        const text = inlineLabelText(cut).trim()
        if (text) lines.push(`Cut here: ${text}`)
      }
      notes.set(id, { label: mark.label, swatch: mark.swatch, lines })
    }
    for (const scene of project.scenes ?? []) {
      note(scene.id, sceneRevisionDetail(scene))
      for (const el of scene.elements ?? []) note(el.id, elementRevisionDetail(el), el.element_type)
    }
    return notes
  }, [project.scenes, revisionMarks])

  // Cues that show an automatic (CONT'D): the same speaker again in a scene.
  const continuedIds = useMemo(() => {
    const ids = new Set<string>()
    for (const scene of project.scenes ?? []) {
      for (const id of continuedCueIds(scene.elements ?? [], (el) => plainText(el.content))) ids.add(id)
    }
    return ids
  }, [project.scenes])

  // Turning a cue into (or out of) a second-speaker cue moves elements into
  // or out of a two-column block, which remounts them. Give focus back to the
  // element the writer was in.
  const dualSignature = pages.flat().filter((b) => b.kind === "dual").map((b) => b.key).join(",")
  const previousDualSignature = useRef(dualSignature)
  useEffect(() => {
    if (previousDualSignature.current === dualSignature) return
    previousDualSignature.current = dualSignature
    const active = document.activeElement
    if (activeElementId && !(active instanceof HTMLElement && active.isContentEditable)) {
      focusElementAtEnd(activeElementId, 0)
    }
  }, [dualSignature, activeElementId, focusElementAtEnd])

  const renderElement = useCallback(
    (data: ProjectElement | Scene, currentSceneId: string, inDualColumn = false) => (
        <EditableElement
          key={data.id}
          ref={(el) => { elementRefs.current.set(data.id, el) }}
          element={data}
          onContentChange={handleContentChange}
          onFinalizeUpdate={handleFinalizeUpdate}
          onKeyDown={handleKeyDown}
          activeElementId={activeElementId}
          onFocus={handleFocus}
          onBlur={handleBlur}
          focusAtEnd={focusAtEndId === data.id}
          onFocusHandled={handleFocusHandled}
          scenes={allScenes}
          currentSceneId={currentSceneId}
          unresolvedCommentsCount={unresolvedCountByElement.get(data.id) ?? 0}
          continued={continuedIds.has(data.id)}
          sceneNumber={"scene_heading" in data ? displayedNumbers?.get(data.id) : undefined}
          revision={revisionNotes.get(data.id)}
          inDualColumn={inDualColumn}
        />
    ),
    [
      handleContentChange,
      handleFinalizeUpdate,
      handleKeyDown,
      activeElementId,
      handleFocus,
      handleBlur,
      focusAtEndId,
      handleFocusHandled,
      allScenes,
      unresolvedCountByElement,
      continuedIds,
      displayedNumbers,
      revisionNotes,
    ],
  )

  const renderBlock = useCallback(
    (b: ScreenplayBlock) => b.kind === "omitted" ? (
      <div className="relative py-1 font-bold uppercase text-muted-foreground" aria-label={`Scene ${b.number} omitted`}>
        <span aria-hidden className="pointer-events-none absolute top-1 -left-[0.6in] w-[0.45in] select-none text-right">{b.number}</span>
        OMITTED
        <span aria-hidden className="pointer-events-none absolute top-1 -right-[0.6in] w-[0.45in] select-none">{b.number}</span>
      </div>
    ) : b.kind === "dual" ? (
      <div className="relative grid grid-cols-2 gap-x-[0.3in]" role="group" aria-label="Dual dialogue">
        <div>{b.left.map((el) => renderElement(el, b.currentSceneId, true))}</div>
        <div>{b.right.map((el) => renderElement(el, b.currentSceneId, true))}</div>
      </div>
    ) : (
      <div className="relative">{renderElement(b.item.data, b.currentSceneId)}</div>
    ),
    [renderElement],
  )

  const [showSubmissionExport, setShowSubmissionExport] = useState(false)
  const saveTitlePage = async (titlePage: TitlePage) => {
    if (!user?.id) throw new Error("Sign in again to save the title page.")
    const metadata = withTitlePage(project.metadata, titlePage)
    const saved = await updateProject(project.id, user.id, { metadata })
    setProject((prev) => ({ ...prev, metadata: saved.metadata ?? metadata }))
  }

  /** Saves a change to the project metadata; `change` returns null for no change. */
  const saveMetadata = async (change: (metadata: FullProject["metadata"]) => FullProject["metadata"] | null, failure: string) => {
    if (!user?.id) return
    const metadata = change(projectRef.current.metadata)
    if (!metadata) return
    try {
      const saved = await updateProject(project.id, user.id, { metadata })
      setProject((prev) => ({ ...prev, metadata: saved.metadata ?? metadata }))
    } catch {
      toast({ title: failure, description: "Your script is unchanged. Try again.", variant: "destructive" })
    }
  }

  const lockPages = async () => {
    const { screenplayLayout } = await import("@/lib/export/screenplay-pdf")
    const layout = screenplayLayout(projectRef.current)
    const locked = layout.labels.map((label, index) => ({ label, start: layout.pageStarts[index] ?? null }))
    await saveMetadata((metadata) => withLockedPages(metadata, locked), "Couldn't lock the pages")
    toast({ title: "Pages locked", description: `${locked.length} ${locked.length === 1 ? "page keeps its" : "pages keep their"} numbers. New material goes on A pages.` })
  }

  const unlockPages = () => void saveMetadata((metadata) => withLockedPages(metadata, undefined), "Couldn't unlock the pages")
    .then(() => toast({ title: "Pages unlocked", description: "The script paginates from the top again." }))

  const saveRevisions = (change: (current: Revisions) => Revisions, failure: string) =>
    saveMetadata((metadata) => withRevisions(metadata, change(readRevisions(metadata))), failure)

  const setSceneNumbersShown = async (shown: boolean) => {
    if (!user?.id) return
    const metadata = withScreenplaySettings(project.metadata, { sceneNumbers: shown })
    try {
      const saved = await updateProject(project.id, user.id, { metadata })
      setProject((prev) => ({ ...prev, metadata: saved.metadata ?? metadata }))
    } catch {
      toast({ title: "Couldn't change scene numbers", description: "Your script is unchanged. Try again.", variant: "destructive" })
    }
  }

  /** Stores the given number (or clears it) on each listed scene. */
  const writeSceneNumbers = useCallback(async (changes: Array<{ scene: Scene; number: string | undefined }>) => {
    if (!user?.id || changes.length === 0) return
    const written = new Map<string, string>()
    for (const { scene, number } of changes) {
      const content = writeDocumentMetadata(scene.content ?? "", { sceneNumber: number })
      await updateSceneContent(scene.id, user.id, content)
      written.set(scene.id, content)
    }
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes?.map((scene) => (written.has(scene.id) ? { ...scene, content: written.get(scene.id)! } : scene)),
    }))
  }, [user?.id, setProject])

  const lockSceneNumbers = () => {
    const numbers = sceneNumbers(allScenes, (scene) => lockedSceneNumber(scene.content))
    void writeSceneNumbers(allScenes.map((scene) => ({ scene, number: numbers.get(scene.id) })))
      .then(() => toast({ title: "Scene numbers locked", description: "New scenes will take letters, like 12A." }))
      .catch(() => toast({ title: "Couldn't lock every scene number", description: "Try locking again.", variant: "destructive" }))
  }

  const unlockSceneNumbers = () => {
    void writeSceneNumbers(allScenes.filter((scene) => lockedSceneNumber(scene.content)).map((scene) => ({ scene, number: undefined })))
      // Renumbered in order, there are no gaps left to mark as OMITTED.
      .then(() => saveMetadata((metadata) => withOmittedScenes(metadata, []), "Couldn't clear the omitted scenes"))
      .then(() => toast({ title: "Scene numbers unlocked", description: "Scenes are numbered in order again." }))
      .catch(() => toast({ title: "Couldn't unlock every scene number", description: "Try unlocking again.", variant: "destructive" }))
  }

  // While numbers are locked, a scene added later keeps the number it first
  // gets (12A), so a second insert can't rename it to 12B.
  const lockingNewScenes = useRef(false)
  useEffect(() => {
    if (!numbersLocked || lockingNewScenes.current) return
    const unlocked = allScenes.filter((scene) => !lockedSceneNumber(scene.content))
    if (unlocked.length === 0) return
    const numbers = sceneNumbers(allScenes, (scene) => lockedSceneNumber(scene.content))
    lockingNewScenes.current = true
    void writeSceneNumbers(unlocked.map((scene) => ({ scene, number: numbers.get(scene.id) })))
      .catch(() => {})
      .finally(() => { lockingNewScenes.current = false })
  }, [allScenes, numbersLocked, writeSceneNumbers])

  const exportSubmission = (options: ScreenplaySubmissionOptions) => void runExport({
    extension: "pdf", projectTitle: project.title,
    run: async () => {
      const { exportScreenplayToPDF } = await import("@/lib/export/screenplay-pdf")
      return exportScreenplayToPDF(project, options)
    },
  })

  const exportReportCsv = (name: string, csv: string) => void runExport({
    extension: "csv", projectTitle: project.title,
    run: async () => {
      const { saveExport } = await import("@/lib/export/save-file")
      const slug = project.title.replace(/[^a-z0-9]/gi, "_").toLowerCase() || "screenplay"
      return saveExport(`${slug}_${name}.csv`, csv, "text/csv")
    },
  })

  return (
    <>
    <ScreenplayExportDialog open={showSubmissionExport} onOpenChange={setShowSubmissionExport} onExport={exportSubmission} titlePage={readTitlePage(project.metadata)} latestRevision={readRevisions(project.metadata).sets.at(-1)?.color} />
    <ProjectShell
      projectId={project.id}
      title={project.title}
      category={project.category}
      current="editor"
      sidebar={
      <SidePanel
        ref={sidePanelRef}
        project={project}
        allScenes={allScenes}
        totalScenes={totalScenes}
        totalElements={totalElements}
        onScrollToElement={scrollToElement}
        activeElementId={activeElementId}
        peersByScene={peersByElement}
        comments={projectComments}
        onAddComment={handleAddComment}
        onUpdateComment={handleUpdateComment}
        onDeleteComment={handleDeleteComment}
        onToggleCommentResolved={handleToggleCommentResolved}
      />
      }
      toolbar={
      <EditorToolbar
        title={project.title}
        projectId={project.id}
        category={project.category}
        saveStatus={saveStatus}
        onToggleAI={toggleAIChat}
        isAIOpen={isAIChatOpen}
        leading={<>
          <InlineFormattingToolbar />
          <TitlePageDialog title={project.title} metadata={project.metadata} onSave={saveTitlePage} />
          <SceneNumbersMenu
            shown={showSceneNumbers}
            locked={numbersLocked}
            onShowChange={(shown) => void setSceneNumbersShown(shown)}
            onLock={lockSceneNumbers}
            onUnlock={unlockSceneNumbers}
            pagesLocked={!!readLockedPages(project.metadata)}
            onLockPages={() => void lockPages()}
            onUnlockPages={unlockPages}
          />
          <ReportsDialog project={project} onExportCsv={exportReportCsv} />
          <RevisionsMenu
            revisions={readRevisions(project.metadata)}
            onStart={() => void saveRevisions((current) => startRevision(current, localDate()), "Couldn't start the revision")}
            onStop={() => void saveRevisions((current) => ({ sets: current.sets }), "Couldn't stop marking")}
            onResume={() => void saveRevisions((current) => ({ sets: current.sets, active: current.sets.at(-1)?.id }), "Couldn't resume the revision")}
            onRemove={latestUnused ? () => void saveRevisions(
              (current) => removeLatestRevision(current, revisionInUse(projectRef.current.scenes ?? [], current.sets.at(-1)?.id ?? "")) ?? current,
              "Couldn't remove the revision",
            ) : undefined}
          />
        </>}
        importItems={[
          {
            label: "Final Draft (.fdx)",
            accept: ".fdx",
            onFile: (text, fileName) => void handleImportFdx(text, fileName),
          },
        ]}
        exportItems={[
          {
            label: "Export as PDF",
            onClick: () => setShowSubmissionExport(true),
          },
          {
            label: "Export as FDX (Final Draft)",
            onClick: () => void runExport({
              extension: "fdx",
              projectTitle: project.title,
              run: () => exportScreenplayToFDX(project),
            }),
          },
        ]}
      />
      }
    >
      <EditorWorkspace
        surfaceRef={writeSurfaceRef}
        subscribeCarets={subscribeCarets}
        isAIChatOpen={isAIChatOpen}
        onCloseAIChat={() => setIsAIChatOpen(false)}
        category={project.category}
        projectId={project.id}
        currentUnitId={activeScene?.id ?? allScenes[0]?.id}
        currentElement={activeElementId || undefined}
        onToolComplete={() => void refreshDocument().catch(() => {})}
        separateSurface
        surfaceClassName={cn(isAIChatOpen && "border-r")}
      >
          <PagedSheets
            pages={pages}
            renderBlock={renderBlock}
            fontFamily={editorFontStack("screenplay")}
            pageSize={US_LETTER}
            pageIdPrefix="screenplay-page"
            railItems={SCREENPLAY_RAIL_ITEMS}
            onRailSelect={handleRailSelect}
            railStorageKey="editor.rail.screenplay"
            isEmpty={flattenedScriptItems.length === 0}
            emptyState={<ScreenplayEmptyState onAddNewScene={() => handleAddNewScene()} />}
          />
      </EditorWorkspace>
    </ProjectShell>
    </>
  )
}
