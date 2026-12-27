"use client"

import { useState, useCallback, useEffect, useMemo, useRef } from "react"
import { Files, LayoutGrid, Plus, Square, User, MessageSquare, Captions, Zap, ArrowRightLeft, StickyNote } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/lib/AuthContext"
import { useTheme } from "@/lib/ThemeContext"
import { useToast } from "@/hooks/use-toast"
import { ProjectShell } from "./shared/ProjectShell"
import { EditorToolbar } from "./shared/EditorToolbar"
import { EmptyEditorState } from "./shared/EmptyEditorState"
import { useElementAutosave } from "./shared/useElementAutosave"
import { focusContentEditableAtEnd, focusWhenMounted } from "@/lib/editor/element-navigation"
import { dispatchKey } from "@/lib/editor/keymap"
import { ComicLine, type ComicLineActions } from "./comic/ComicLine"
import { ComicPageHead, type ComicPageActions } from "./comic/ComicPageHead"
import {
  COMIC_NOTES,
  continuedLettering,
  nextLetteringType,
  pageLettering,
  withLetteringType,
  type PageLettering,
} from "@/lib/comic/lettering"
import { FrontMatterDialog } from "./comic/FrontMatterDialog"
import { DeletePageDialog, type PageToDelete } from "./comic/DeletePageDialog"
import { PageFlowDialog } from "./comic/PageFlowDialog"
import { withFrontMatter, type ComicFrontMatter } from "@/lib/comic/front-matter"
import { comicPages, headingHasLabel, type ComicPage, type PageLayout } from "@/lib/comic/pages"
import { plainInlineText } from "@/lib/editor/inline-content"
import { writeDocumentMetadata } from "@/lib/editor/document-metadata"
import { updateScriptElement } from "@/services/editor"
import { createComicKeymap, type ComicElementType as KeymapComicElementType } from "./comic/keymap"
import { exportProjectToText } from "@/lib/export/text-export"
import { useExportToast } from "@/lib/export/use-export-toast"
import { InlineFormattingToolbar } from "./shared/InlineTextEditable"
import { EditorWorkspace } from "./shared/EditorWorkspace"
import { useEditorRealtime } from "./shared/useEditorRealtime"
import { PresencePips } from "./shared/PresencePips"
import { useScrollSpy } from "./shared/useScrollSpy"
import { useEditorDocument } from "./shared/useEditorDocument"
import { useEditorCommentTarget } from "./shared/useEditorCommentTarget"
import { useEditorMutations } from "./shared/useEditorMutations"
import {
  EditorSidebar,
  type EditorSidebarItem,
} from "./shared/EditorSidebar"
import { useEditorComments } from "./shared/useEditorComments"
import { PagedSheets } from "./shared/PagedSheets"
import { type RailEntry } from "./shared/EditorToolRail"
import { paginate } from "@/lib/editor/paginate"
import {
  updateProject,
  updateSceneContent,
  type ProjectElement,
  type FullProject,
} from "@/services/project"

// Element types follow standard Marvel/DC comic script conventions:
// panel       — visual action description for a panel
// character   — character name line (e.g. BATMAN or JOKER (off-panel))
// balloon     — dialogue that follows a character line
// caption     — narration caption box
// sfx         — sound effect
// transition  — page/scene transition (e.g. CUT TO—)
// artist_note, letterer_note — directions to the team, never lettered
type ComicElementType = KeymapComicElementType

interface ComicScriptEditorProps {
  projectData: FullProject
}

type ComicScene = NonNullable<FullProject["scenes"]>[number]

/** One renderable unit on a comic-script sheet — a page header, the
 *  empty-page placeholder, or a single script element. Pagination packs
 *  these onto A4 sheets; every page header opens a fresh sheet. */
type ComicBlock =
  | { key: string; kind: "pageHead"; page: ComicScene; index: number; info: ComicPage; panels: number }
  | { key: string; kind: "emptyPage"; page: ComicScene }
  | { key: string; kind: "element"; page: ComicScene; el: ProjectElement; elIdx: number; panelNum: number; lettering: PageLettering }

/** Comic's element vocabulary for the right-edge tool rail. Mirrors the
 *  Marvel/DC script element set the old inline toolbar exposed. */
const COMIC_RAIL_ITEMS: RailEntry[] = [
  { type: "panel", label: "Panel", icon: Square },
  { type: "character", label: "Character", icon: User },
  { type: "balloon", label: "Dialogue", icon: MessageSquare },
  { type: "caption", label: "Caption", icon: Captions },
  { type: "sfx", label: "SFX", icon: Zap },
  { type: "transition", label: "Transition", icon: ArrowRightLeft },
  {
    label: "Notes",
    icon: StickyNote,
    items: Object.entries(COMIC_NOTES).map(([type, label]) => ({ type, label, icon: StickyNote })),
  },
]

function panelCount(elements: ProjectElement[]): number {
  return elements.filter(el => el.element_type === "panel").length
}

export function ComicScriptEditor({ projectData }: ComicScriptEditorProps) {
  const { user } = useAuth()
  const [pages, setPages] = useState(() => projectData.scenes ?? [])
  const [metadata, setMetadata] = useState(projectData.metadata)
  const [isAIChatOpen, setIsAIChatOpen] = useState(false)
  const pageRefs = useRef<Map<string, HTMLElement | null>>(new Map())
  const { saveStatus, scheduleSave, flushSave } = useElementAutosave({ userId: user?.id })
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
  // Last-focused element — what a new comment attaches to (set by a single
  // focus listener on the scroll container that reads the focused el-<id>).
  const [focusedElementId, setFocusedElementId] = useState<string | null>(null)
  const [pageToDelete, setPageToDelete] = useState<PageToDelete | null>(null)
  const activePageId = useScrollSpy({ refs: pageRefs, orderedIds: pages.map((p) => p.id) })

  // Live co-editing + remote carets (no-op on the desktop build).
  const writeSurfaceRef = useRef<HTMLDivElement | null>(null)
  const { broadcastEdit, subscribeCarets, peersByElement } = useEditorRealtime({
    projectId: projectData.id,
    userId: user?.id,
    scenes: pages,
    setScenes: setPages,
    surfaceRef: writeSurfaceRef,
    focusId: activePageId,
    focusLabel: pages.find((p) => p.id === activePageId)?.scene_heading || "Page",
  })
  const { handleTextChange, refreshDocument } = useEditorDocument({
    projectId: projectData.id,
    userId: user?.id,
    units: pages,
    setUnits: setPages,
    scheduleSave,
    broadcastEdit,
  })
  const { createUnit, moveUnit, deleteUnit, insertElement: insertDocumentElement, deleteElement } = useEditorMutations({
    projectId: projectData.id, userId: user?.id, units: pages, setUnits: setPages,
  })

  const numbered = useMemo(() => comicPages(pages), [pages])
  const totalPages = numbered.at(-1)?.last ?? 0
  const totalPanels = pages.reduce((acc, p) => acc + panelCount(p.elements ?? []), 0)

  const activeCommentTarget = useEditorCommentTarget({ units: pages, focusedElementId, activeUnitId: activePageId })

  const sidebarItems = useMemo<EditorSidebarItem[]>(
    () =>
      pages.map((page, i) => {
        const pc = panelCount(page.elements ?? [])
        const here = peersByElement.get(page.id)
        const info = numbered[i]
        const meta = [
          info.layout === "splash" ? "Splash" : info.layout === "spread" ? "Spread" : "",
          pc > 0 ? `${pc} panel${pc !== 1 ? "s" : ""}` : "",
        ].filter(Boolean).join(", ")
        return {
          id: page.id,
          title: info.title || info.label,
          index: info.first,
          meta: meta || undefined,
          commentTargetIds: [page.id, ...(page.elements ?? []).map((e) => e.id)],
          adornment: here && here.length ? <PresencePips peers={here} /> : undefined,
        }
      }),
    [numbered, pages, peersByElement],
  )

  const handleAddPage = async (orderIndex?: number) => {
    const page = await createUnit({ orderIndex })
    if (!page) return
    setTimeout(() => {
      pageRefs.current.get(page.id)?.scrollIntoView({ behavior: "smooth", block: "start" })
    }, 100)
  }

  const handleMovePage = async (pageId: string, toIndex: number) => {
    try {
      await moveUnit(pageId, toIndex)
    } catch (err) {
      console.error("Failed to move page:", err)
      toast({
        title: "Couldn't move that page",
        description: err instanceof Error ? err.message : "Try again, or refresh if it persists.",
        variant: "destructive",
      })
    }
  }

  /** Moves a page one place from the page itself, and follows it there. */
  const stepPage = (pageId: string, toIndex: number) => {
    void handleMovePage(pageId, toIndex)
    setTimeout(() => pageRefs.current.get(pageId)?.scrollIntoView({ behavior: "smooth", block: "start" }), 100)
  }

  const deletePage = async (pageId: string) => {
    // Typing that is still waiting to be saved can't be once its page is gone.
    flushSave()
    try {
      await deleteUnit(pageId)
    } catch (err) {
      console.error("Failed to delete page:", err)
      toast({
        title: "Couldn't delete that page",
        description: err instanceof Error ? err.message : "Try again, or refresh if it persists.",
        variant: "destructive",
      })
    }
  }

  /** What deleting a page would lose; an empty page goes without asking. */
  const askToDeletePage = (page: ComicScene, info: ComicPage) => {
    const elements = page.elements ?? []
    const ids = new Set([page.id, ...elements.map((el) => el.id)])
    const comments = projectComments.filter((comment) => comment.elementId && ids.has(comment.elementId)).length
    const written = info.title || comments > 0 || elements.some((el) => plainInlineText(el.content).trim())
    if (written) setPageToDelete({ id: page.id, label: info.label, title: info.title, panels: panelCount(elements), comments })
    else void deletePage(page.id)
  }

  const insertElement = async (
    pageId: string,
    type: ComicElementType,
    content: string,
    afterIdx?: number,
  ) => {
    const above = afterIdx === undefined ? undefined : pages.find((p) => p.id === pageId)?.elements?.[afterIdx]
    return insertDocumentElement(pageId, {
      elementType: type,
      content,
      afterIndex: afterIdx,
      formatting: above && continuedLettering(above, type),
    })
  }

  const handleAddElement = async (pageId: string, type: ComicElementType, afterIdx?: number) => {
    const el = await insertElement(pageId, type, "", afterIdx)
    if (el) focusWhenMounted(`el-${el.id}`)
  }

  const handleAddPanel = async (pageId: string, afterIdx?: number) => {
    const el = await insertElement(pageId, "panel", "", afterIdx)
    if (el) focusWhenMounted(`el-${el.id}`)
  }

  const handleDeleteElement = useCallback(
    async (pageId: string, elementId: string) => {
      const ids: string[] = []
      for (const p of pages) {
        for (const el of p.elements ?? []) {
          ids.push(el.id)
        }
      }
      const idx = ids.indexOf(elementId)
      const prevId = idx > 0 ? ids[idx - 1] : null
      // Before the delete, so the caret doesn't wait for it to be stored.
      if (prevId) focusContentEditableAtEnd(document.getElementById(`el-${prevId}`))

      try {
        await deleteElement(pageId, elementId)
      } catch (err) {
        console.error("Failed to delete element:", err)
        toast({
          title: "Couldn't delete that element",
          description: err instanceof Error ? err.message : "Try again, or refresh if it persists.",
          variant: "destructive",
        })
      }
    },
    [deleteElement, pages, toast],
  )

  const saveFrontMatter = async (matter: ComicFrontMatter) => {
    if (!user?.id) throw new Error("Sign in again to save the front matter.")
    const next = withFrontMatter(metadata, matter)
    const saved = await updateProject(projectData.id, user.id, { metadata: next })
    setMetadata(saved.metadata ?? next)
  }

  const setPageLayout = async (page: ComicScene, layout: PageLayout) => {
    if (!user?.id) return
    const apply = (content: string) => setPages((current) => current.map((item) => (item.id === page.id ? { ...item, content } : item)))
    try {
      const content = writeDocumentMetadata(page.content ?? "", { pageLayout: layout === "standard" ? undefined : layout })
      apply(content)
      await updateSceneContent(page.id, user.id, content)
    } catch (err) {
      console.error("Failed to change page layout:", err)
      apply(page.content)
      toast({
        title: "Couldn't change that page's layout",
        description: err instanceof Error ? err.message : "Try again, or refresh if it persists.",
        variant: "destructive",
      })
    }
  }

  const setLetteringType = useCallback(
    async (el: ProjectElement, typeId: string) => {
      const apply = (formatting: Record<string, string>) => setPages((current) => current.map((page) => (
        page.elements?.some((item) => item.id === el.id)
          ? { ...page, elements: page.elements.map((item) => (item.id === el.id ? { ...item, formatting } : item)) }
          : page
      )))
      const formatting = withLetteringType(el.formatting, typeId)
      apply(formatting)
      try {
        await updateScriptElement(el.id, { formatting })
      } catch (err) {
        console.error("Failed to change lettering type:", err)
        apply(el.formatting)
        toast({
          title: "Couldn't change that type",
          description: err instanceof Error ? err.message : "Try again, or refresh if it persists.",
          variant: "destructive",
        })
      }
    },
    [toast],
  )

  const keyMap = useMemo(
    () =>
      createComicKeymap({
        pages,
        insertElementAfter: (pageId, type, afterIdx) =>
          void handleAddElement(pageId, type, afterIdx),
        deleteEmptyElement: (pageId, elementId) => void handleDeleteElement(pageId, elementId),
        cycleLetteringType: (elementId) => {
          const el = pages.flatMap((p) => p.elements ?? []).find((item) => item.id === elementId)
          const next = el && nextLetteringType(el)
          if (el && next) void setLetteringType(el, next.id)
        },
      }),
    // handleAddElement intentionally omitted to avoid re-creating the keymap each render
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pages, handleDeleteElement, setLetteringType],
  )

  const handleKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLDivElement>,
      pageId: string,
      el: ProjectElement,
      elIdx: number,
    ) => {
      dispatchKey(e, keyMap, {
        pageId,
        elementId: el.id,
        elementType: el.element_type as ComicElementType,
        elementIndex: elIdx,
      })
    },
    [keyMap],
  )

  // Pack each page's header + elements onto A4 sheets; every page opens a
  // fresh sheet (one comic page = one manuscript sheet).
  const sheets = useMemo<ComicBlock[][]>(() => {
    const blocks: ComicBlock[] = []
    pages.forEach((page, pageIdx) => {
      const els = page.elements ?? []
      blocks.push({ key: `head-${page.id}`, kind: "pageHead", page, index: pageIdx, info: numbered[pageIdx], panels: panelCount(els) })
      if (els.length === 0) {
        blocks.push({ key: `empty-${page.id}`, kind: "emptyPage", page })
        return
      }
      const lettering = pageLettering(els)
      let panelNum = 0
      els.forEach((el, elIdx) => {
        if (el.element_type === "panel") panelNum++
        blocks.push({ key: el.id, kind: "element", page, el, elIdx, panelNum, lettering })
      })
    })
    const estimate = (b: ComicBlock): number => {
      if (b.kind === "pageHead") return 70
      if (b.kind === "emptyPage") return 48
      switch (b.el.element_type) {
        case "panel":
          return 64
        case "caption":
        case "artist_note":
        case "letterer_note":
          return 56
        case "sfx":
          return 44
        default:
          return 34
      }
    }
    return paginate(blocks, estimate, { maxHeight: 940, startsNewSheetBefore: (b) => b.kind === "pageHead" })
  }, [numbered, pages])

  // Rail click: insert after the focused element, else append to the page in view.
  const handleRailSelect = (type: string) => {
    let pageId: string | undefined
    let afterIdx: number | undefined
    if (focusedElementId) {
      for (const p of pages) {
        const idx = (p.elements ?? []).findIndex((e) => e.id === focusedElementId)
        if (idx >= 0) {
          pageId = p.id
          afterIdx = idx
          break
        }
      }
    }
    pageId = pageId ?? activePageId ?? pages[0]?.id
    if (!pageId) return
    void handleAddElement(pageId, type as ComicElementType, afterIdx)
  }

  // Two objects that never change and call whichever handlers are current; see
  // ComicLine and ComicPageHead.
  const latestLineActions = useRef<ComicLineActions | null>(null)
  const latestPageActions = useRef<Omit<ComicPageActions, "ref"> | null>(null)
  useEffect(() => {
    const withPage = (pageId: string, act: (page: ComicScene, index: number) => void) => {
      const index = pages.findIndex((page) => page.id === pageId)
      if (index !== -1) act(pages[index], index)
    }
    latestLineActions.current = {
      change: (id, content) => handleTextChange(id, content, false),
      keyDown: handleKeyDown,
      setLetteringType: (el, typeId) => void setLetteringType(el, typeId),
    }
    latestPageActions.current = {
      rename: (pageId, heading) => handleTextChange(pageId, heading, true),
      setLayout: (pageId, layout) => withPage(pageId, (page) => void setPageLayout(page, layout)),
      add: (pageId, where) => withPage(pageId, (page) => void handleAddPage(page.order_index + (where === "after" ? 1 : 0))),
      move: (pageId, by) => withPage(pageId, (_, index) => stepPage(pageId, index + by)),
      remove: (pageId) => withPage(pageId, (page, index) => askToDeletePage(page, numbered[index])),
    }
  })
  const [lineActions] = useState<ComicLineActions>(() => ({
    change: (...args) => latestLineActions.current?.change(...args),
    keyDown: (...args) => latestLineActions.current?.keyDown(...args),
    setLetteringType: (...args) => latestLineActions.current?.setLetteringType(...args),
  }))
  const [pageActions] = useState<ComicPageActions>(() => ({
    // Called while the page is first drawn, before the handlers above exist.
    ref: (pageId, node) => { pageRefs.current.set(pageId, node) },
    rename: (...args) => latestPageActions.current?.rename(...args),
    setLayout: (...args) => latestPageActions.current?.setLayout(...args),
    add: (...args) => latestPageActions.current?.add(...args),
    move: (...args) => latestPageActions.current?.move(...args),
    remove: (...args) => latestPageActions.current?.remove(...args),
  }))

  /** Render any block — page header, empty-page placeholder, or element. */
  const renderBlock = (b: ComicBlock) => {
    if (b.kind === "pageHead") {
      return (
        <ComicPageHead
          pageId={b.page.id}
          heading={b.page.scene_heading ?? ""}
          label={headingHasLabel(b.page.scene_heading, b.info) ? null : b.info.label}
          layout={b.info.layout}
          splitByTurn={b.info.splitByTurn}
          panels={b.panels}
          isFirst={b.index === 0}
          isLast={b.index === pages.length - 1}
          actions={pageActions}
        />
      )
    }
    if (b.kind === "emptyPage") {
      return (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs gap-1 font-sans -ml-2 text-muted-foreground/60"
          onClick={() => handleAddPanel(b.page.id)}
        >
          <Plus className="h-3 w-3" /> Add panel
        </Button>
      )
    }
    return (
      <ComicLine
        element={b.el}
        pageId={b.page.id}
        index={b.elIdx}
        panel={b.panelNum}
        number={b.lettering.numbers.get(b.el.id)}
        words={(b.el.element_type === "panel" ? b.lettering.panelWords : b.lettering.words).get(b.el.id)}
        actions={lineActions}
      />
    )
  }

  return (
    <ProjectShell
      projectId={projectData.id}
      title={projectData.title}
      category={projectData.category}
      current="editor"
      sidebar={
      /* Pages sidebar — shared rail with list + comments. */
      <EditorSidebar
        headerIcon={Files}
        headerLabel="Pages"
        stats={[
          { icon: Files, label: `${totalPages} ${totalPages === 1 ? "page" : "pages"}` },
          { icon: LayoutGrid, label: `${totalPanels} ${totalPanels === 1 ? "panel" : "panels"}` },
        ]}
        items={sidebarItems}
        activeItemId={activePageId}
        onItemClick={(id) => pageRefs.current.get(id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
        addLabel="Add page"
        onAdd={() => void handleAddPage()}
        emptyLabel="No pages yet."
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
          leading={<>
            <InlineFormattingToolbar />
            <FrontMatterDialog title={projectData.title} metadata={metadata} pages={pages} onSave={saveFrontMatter} />
            <PageFlowDialog
              pages={pages}
              onMovePage={(id, toIndex) => void handleMovePage(id, toIndex)}
              onOpenPage={(id) => pageRefs.current.get(id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
            />
          </>}
          exportItems={[
            {
              label: "Export as Plain Text (.txt)",
              onClick: () => void runExport({
                extension: "txt",
                projectTitle: projectData.title,
                run: () => exportProjectToText({ ...projectData, metadata, scenes: pages }),
              }),
            },
            {
              label: "Export as Comic Script (.pdf)",
              onClick: () => void runExport({
                extension: "pdf",
                projectTitle: projectData.title,
                run: async () => {
                  const { exportComicScriptToPDF } = await import("@/lib/export/comic-script")
                  return exportComicScriptToPDF({ ...projectData, metadata, scenes: pages })
                },
              }),
            },
            {
              label: "Export as Comic Script (.docx)",
              onClick: () => void runExport({
                extension: "docx",
                projectTitle: projectData.title,
                run: async () => {
                  const { exportComicScriptToDOCX } = await import("@/lib/export/comic-script")
                  return exportComicScriptToDOCX({ ...projectData, metadata, scenes: pages })
                },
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
          category={projectData.category}
          projectId={projectData.id}
          currentUnitId={activePageId ?? pages[0]?.id}
          onToolComplete={() => void refreshDocument().catch(() => {})}
          onSurfaceFocus={(e) => {
            const id = (e.target as HTMLElement)?.id
            if (id?.startsWith("el-")) setFocusedElementId(id.slice(3))
          }}
        >
          <PagedSheets
            pages={sheets}
            renderBlock={renderBlock}
            fontFamily={editorFontStack("comic")}
            railItems={COMIC_RAIL_ITEMS}
            onRailSelect={handleRailSelect}
            railStorageKey="editor.rail.comic"
            pageIdPrefix="comic-page"
            isEmpty={pages.length === 0}
            emptyState={
              <EmptyEditorState
                message="No pages yet."
                actionLabel="Add first page"
                onAction={() => void handleAddPage()}
              />
            }
          />
        </EditorWorkspace>
        <DeletePageDialog page={pageToDelete} onClose={() => setPageToDelete(null)} onDelete={(id) => void deletePage(id)} />
    </ProjectShell>
  )
}
