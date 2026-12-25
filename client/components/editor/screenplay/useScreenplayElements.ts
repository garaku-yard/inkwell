import type React from "react"
import { useCallback, useMemo, useRef, type RefObject } from "react"

import {
  createScene,
  createElement,
  type FullProject,
  type Scene,
  type ProjectElement,
} from "@/services/project"
import { deleteScriptElement, updateScriptElement, deleteScene, dissolveScene } from "@/services/editor"
import type { ToolbarScriptElementType } from "@/lib/helpers/screenplay-config"
import { cueTypeAt } from "@/lib/screenplay/speech"
import { insertPosition, placeInserted } from "@/lib/editor/element-positions"
import { placeCreatedScene, sceneOrderAfter } from "@/lib/editor/scene-order"
import { writeDocumentMetadata } from "@/lib/editor/document-metadata"

/** Discriminated union mirroring ScreenplayEditor's local `ScriptItem` —
 *  the flat list of scenes interleaved with their elements that the
 *  delete and navigate handlers walk to find neighbours. */
type ScriptItem =
  | { type: "SCENE_HEADING"; data: Scene }
  | { type: "ELEMENT"; data: ProjectElement }

interface ToastInput {
  title?: string
  description?: string
  variant?: "default" | "destructive"
}

interface UseScreenplayElementsOptions {
  project: FullProject
  setProject: React.Dispatch<React.SetStateAction<FullProject>>
  activeElementId: string | null
  setActiveElementType: React.Dispatch<
    React.SetStateAction<ToolbarScriptElementType | "SCENE_HEADING" | null>
  >
  /** Flat list of scenes + their elements in render order. Owned by the
   *  parent because other call sites (the side panel, comment threads)
   *  consume it too. */
  flattenedScriptItems: ScriptItem[]
  /** Convenience handle for the "no target -> append at end" branch in
   *  handleInsertElement. Owned by the parent for the same reason as
   *  flattenedScriptItems. */
  allScenes: Scene[]
  elementRefs: RefObject<Map<string, HTMLDivElement | null>>
  scrollToElement: (id: string) => void
  focusElementAtEnd: (id: string, delay?: number) => void
  userId: string | undefined
  toast: (input: ToastInput) => void
  /** The active revision set: new elements and scenes are created marked with it. */
  revision?: string
  /** Marks an existing element or heading as changed in the active revision;
   *  `cut` is text deleted beside it. */
  onRevised?: (id: string, isScene: boolean, cut?: string) => void
  /** Called once a scene is deleted, with the scene as it was. */
  onSceneDeleted?: (scene: Scene) => void
}

/** Returns the element-mutation handlers ScreenplayEditor binds to its
 *  toolbar, keymap, and side-panel callbacks. State (project, scenes,
 *  active element id) stays in the parent — the hook only owns the
 *  reasons to mutate it: insert / transform / delete / navigate /
 *  select-all / change-type / add-scene. Bodies are moved verbatim from
 *  the parent; this is rehoming, not redesign. */
export function useScreenplayElements({
  project,
  setProject,
  activeElementId,
  setActiveElementType,
  flattenedScriptItems,
  allScenes,
  elementRefs,
  scrollToElement,
  focusElementAtEnd,
  userId,
  toast,
  revision,
  onRevised,
  onSceneDeleted,
}: UseScreenplayElementsOptions) {
  // New material counts as revised: it carries the active set from creation.
  const newFormatting = useMemo(() => (revision ? { revision } : undefined), [revision])
  const newSceneContent = revision ? writeDocumentMetadata("", { revision }) : ""

  // Scenes being turned into lines, so a second click can't do it twice.
  const dissolving = useRef(new Set<string>())

  // Dual dialogue pairs with the speech just before it. Placed where there is
  // no first speaker, a Dual cue is stored as a plain character cue instead,
  // and the writer is told why.
  const resolveCueType = useCallback(
    <T extends ToolbarScriptElementType | "SCENE_HEADING">(elements: ProjectElement[], index: number, type: T): T => {
      const resolved = cueTypeAt(elements, index, type) as T
      if (resolved !== type) {
        toast({
          title: "Added as a character cue",
          description: "Dual pairs with the speaker before it. Add a character cue first.",
        })
      }
      return resolved
    },
    [toast],
  )

  const handleInsertElement = useCallback(
    (requestedType: ToolbarScriptElementType, targetElementId?: string, isTargetScene?: boolean): Promise<ProjectElement | null> => {
      const idToInsertAfter = targetElementId || activeElementId
      let sceneId = ""
      let sceneElements: ProjectElement[] = []
      let insertIndex = -1

      if (idToInsertAfter && project.scenes) {
        for (const scene of project.scenes) {
          if (isTargetScene && scene.id === idToInsertAfter) {
            sceneId = scene.id
            sceneElements = scene.elements ?? []
            insertIndex = 0
            break
          }

          const foundIndex = scene.elements?.findIndex((el) => el.id === idToInsertAfter) ?? -1
          if (foundIndex !== -1) {
            sceneId = scene.id
            sceneElements = scene.elements ?? []
            insertIndex = foundIndex + 1
            break
          }
        }
      } else if (allScenes.length > 0) {
        const lastScene = allScenes[allScenes.length - 1]
        sceneId = lastScene.id
        sceneElements = lastScene.elements ?? []
        insertIndex = lastScene.elements?.length || 0
      }

      if (!sceneId) {
        console.warn("No location to insert new element.")
        return Promise.resolve(null)
      }

      if (!project.id || !userId) {
        console.error("Cannot add element: No project ID or user ID available.")
        return Promise.resolve(null)
      }

      const type = resolveCueType(sceneElements, insertIndex, requestedType)
      const newElementData = {
        scene_id: sceneId,
        element_type: type,
        content: "",
        line_number: insertPosition(sceneElements, insertIndex),
        formatting: newFormatting,
      }

      return createElement(project.id, userId, newElementData)
        .then((createdElement) => {
          setProject((prevProject) => {
            const newScenes =
              prevProject.scenes?.map((scene) => {
                if (scene.id !== sceneId) return scene
                return { ...scene, elements: placeInserted(scene.elements ?? [], insertIndex, createdElement) }
              }) || []
            return { ...prevProject, scenes: newScenes }
          })

          scrollToElement(createdElement.id)
          focusElementAtEnd(createdElement.id, 0)
          return createdElement
        })
        .catch((err) => {
          console.error("Failed to create new element:", err)
          toast({
            title: "Error",
            description: "Failed to create new element. Please try again.",
            variant: "destructive",
          })
          return null
        })
    },
    [
      project.scenes,
      project.id,
      activeElementId,
      newFormatting,
      allScenes,
      userId,
      toast,
      scrollToElement,
      focusElementAtEnd,
      setProject,
      resolveCueType,
    ],
  )

  const handleTransformElement = useCallback(
    (requestedType: ToolbarScriptElementType | "SCENE_HEADING") => {
      let newType = requestedType
      if (!activeElementId || !userId || !project.id) return

      let elementToTransform: ProjectElement | null = null
      let sceneToTransform: Scene | null = null
      let parentSceneId: string | null = null
      let elementIndex = -1
      let parentElements: ProjectElement[] = []

      for (const scene of project.scenes || []) {
        if (scene.id === activeElementId) {
          sceneToTransform = scene
          break
        }
        const foundIndex = scene.elements?.findIndex((el) => el.id === activeElementId) ?? -1
        if (foundIndex !== -1) {
          elementToTransform = scene.elements![foundIndex]
          parentSceneId = scene.id
          elementIndex = foundIndex
          parentElements = scene.elements!
          break
        }
      }

      // Case 1: Transform Element → Scene
      if (elementToTransform && newType === "SCENE_HEADING") {
        const content = elementToTransform.content
        const newSceneData = {
          scene_heading: content,
          content: newSceneContent,
          order_index: sceneOrderAfter(project.scenes ?? [], parentSceneId ?? undefined),
        }

        createScene(project.id, userId, newSceneData)
          .then((createdScene) => {
            setProject((prevProject) => {
              const newScenes =
                prevProject.scenes?.map((scene) => {
                  if (scene.id !== parentSceneId) return scene
                  return {
                    ...scene,
                    elements: scene.elements?.filter((el) => el.id !== activeElementId),
                  }
                }) || []

              return { ...prevProject, scenes: placeCreatedScene(newScenes, createdScene) }
            })

            deleteScriptElement(activeElementId).catch(console.error)

            scrollToElement(createdScene.id)
            focusElementAtEnd(createdScene.id, 100)
            setActiveElementType("SCENE_HEADING")
          })
          .catch((err) => {
            console.error("Failed to create scene from element:", err)
            toast({
              title: "Error",
              description: "Failed to transform to scene. Please try again.",
              variant: "destructive",
            })
          })
        return
      }

      // Case 2: Transform Scene → Element
      if (sceneToTransform && newType !== "SCENE_HEADING") {
        const dissolved = sceneToTransform
        const scenes = project.scenes ?? []
        const targetScene = scenes[scenes.indexOf(dissolved) - 1]
        if (!targetScene) {
          toast({
            title: "The first heading stays a heading",
            description: "Every line belongs to a scene, and there is none above this one.",
          })
          return
        }
        if (dissolving.current.has(dissolved.id)) return
        dissolving.current.add(dissolved.id)

        const targetElements = targetScene.elements ?? []
        const lineType = resolveCueType(targetElements, targetElements.length, newType)

        dissolveScene(project.id, dissolved.id, targetScene.id, {
          element_type: lineType,
          content: dissolved.scene_heading,
          formatting: newFormatting,
        })
          .then((added) => {
            setProject((prevProject) => {
              const own = new Map(
                prevProject.scenes?.find((scene) => scene.id === dissolved.id)?.elements?.map((el) => [el.id, el]),
              )
              // The editor's copy of a moved line can be newer than the stored one.
              const lines = added.map((el) => ({ ...el, ...own.get(el.id), scene_id: el.scene_id, line_number: el.line_number }))
              return {
                ...prevProject,
                scenes: prevProject.scenes
                  ?.filter((scene) => scene.id !== dissolved.id)
                  .map((scene) => (scene.id === targetScene.id
                    ? { ...scene, elements: [...(scene.elements ?? []), ...lines] }
                    : scene)),
              }
            })

            onSceneDeleted?.(dissolved)
            scrollToElement(added[0].id)
            focusElementAtEnd(added[0].id, 100)
            setActiveElementType(lineType as ToolbarScriptElementType)
          })
          .catch((err) => {
            console.error("Failed to turn the heading into a line:", err)
            toast({
              title: "Couldn't change the heading",
              description: "Please try again.",
              variant: "destructive",
            })
          })
          .finally(() => dissolving.current.delete(dissolved.id))
        return
      }

      // Case 3: Transform Element → Element (same type check)
      if (elementToTransform) {
        newType = resolveCueType(parentElements, elementIndex, newType)
        if (elementToTransform.element_type === newType) return

        setProject((prevProject) => {
          const newScenes = prevProject.scenes?.map((scene) => ({
            ...scene,
            elements: scene.elements?.map((el) =>
              el.id === activeElementId
                ? { ...el, element_type: newType as ToolbarScriptElementType }
                : el,
            ),
          }))
          return { ...prevProject, scenes: newScenes }
        })

        setActiveElementType(newType as ToolbarScriptElementType)
        onRevised?.(activeElementId, false)

        updateScriptElement(activeElementId, {
          elementType: newType as ToolbarScriptElementType,
        }).catch((err) => {
          console.error("Failed to transform element:", err)
          setProject((prevProject) => {
            const newScenes = prevProject.scenes?.map((scene) => ({
              ...scene,
              elements: scene.elements?.map((el) =>
                el.id === activeElementId
                  ? { ...el, element_type: elementToTransform!.element_type }
                  : el,
              ),
            }))
            return { ...prevProject, scenes: newScenes }
          })
          setActiveElementType(elementToTransform!.element_type as ToolbarScriptElementType)
          toast({
            title: "Error",
            description: "Failed to transform element. Please try again.",
            variant: "destructive",
          })
        })
      }
    },
    [
      activeElementId,
      project.id,
      project.scenes,
      userId,
      toast,
      scrollToElement,
      focusElementAtEnd,
      setProject,
      setActiveElementType,
      resolveCueType,
      newFormatting,
      newSceneContent,
      onRevised,
      onSceneDeleted,
    ],
  )

  const handleDeleteElement = useCallback(
    (elementIdToDelete: string) => {
      const originalProjectState = project

      // A cut leaves nothing to mark, so the line after it (or before it, or
      // the heading) carries the revision asterisk instead.
      const owner = project.scenes?.find((scene) => scene.elements?.some((el) => el.id === elementIdToDelete))
      if (owner && onRevised) {
        const siblings = owner.elements ?? []
        const at = siblings.findIndex((el) => el.id === elementIdToDelete)
        const neighbour = siblings[at + 1] ?? siblings[at - 1]
        // A line added in this set and cut again was never on a page: no note.
        const gone = siblings[at]
        const addedNow = gone?.formatting?.revision === revision && gone.formatting.revisionBefore === undefined
        const cut = (!addedNow && gone?.content) || undefined
        if (neighbour) onRevised(neighbour.id, false, cut)
        else onRevised(owner.id, true, cut)
      }

      const deletedItemIndex = flattenedScriptItems.findIndex(
        (item) => item.data.id === elementIdToDelete,
      )
      if (deletedItemIndex > 0) {
        const previousElementId = flattenedScriptItems[deletedItemIndex - 1].data.id
        scrollToElement(previousElementId)
        focusElementAtEnd(previousElementId, 50)
      }

      setProject((prevProject) => {
        if (!prevProject.scenes) return prevProject

        const newScenes = prevProject.scenes.map((scene: Scene) => ({
          ...scene,
          elements: scene.elements?.filter(
            (el: ProjectElement) => el.id !== elementIdToDelete,
          ),
        }))

        return { ...prevProject, scenes: newScenes }
      })

      deleteScriptElement(elementIdToDelete).catch((err) => {
        console.error("Failed to delete element:", err)
        setProject(originalProjectState)
      })
    },
    [project, flattenedScriptItems, scrollToElement, focusElementAtEnd, setProject, onRevised, revision],
  )

  const handleDeleteScene = useCallback(
    (sceneIdToDelete: string) => {
      const originalProjectState = project

      const deletedItemIndex = flattenedScriptItems.findIndex(
        (item) => item.data.id === sceneIdToDelete,
      )
      if (deletedItemIndex > 0) {
        const previousElementId = flattenedScriptItems[deletedItemIndex - 1].data.id
        scrollToElement(previousElementId)
        focusElementAtEnd(previousElementId, 50)
      }

      setProject((prevProject) => {
        if (!prevProject.scenes) return prevProject

        const newScenes = prevProject.scenes.filter(
          (scene: Scene) => scene.id !== sceneIdToDelete,
        )

        return { ...prevProject, scenes: newScenes }
      })

      const deleted = project.scenes?.find((scene) => scene.id === sceneIdToDelete)
      deleteScene(sceneIdToDelete)
        .then(() => { if (deleted) onSceneDeleted?.(deleted) })
        .catch((err) => {
          console.error("Failed to delete scene:", err)
          setProject(originalProjectState)
        })
    },
    [project, flattenedScriptItems, scrollToElement, focusElementAtEnd, setProject, onSceneDeleted],
  )

  const handleSelectAll = useCallback(
    async (e: React.KeyboardEvent<HTMLDivElement>) => {
      e.preventDefault()
      e.stopPropagation()

      const textElements = Array.from(
        document.querySelectorAll("[data-screenplay-text]"),
      ) as HTMLElement[]

      if (textElements.length === 0) return

      const screenplay = textElements.map((el) => el.textContent || "").join("\n")

      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(screenplay)
        } else {
          const textArea = document.createElement("textarea")
          textArea.value = screenplay
          textArea.style.position = "fixed"
          textArea.style.left = "-999999px"
          textArea.style.top = "-999999px"
          document.body.appendChild(textArea)
          textArea.focus()
          textArea.select()

          try {
            document.execCommand("copy")
          } finally {
            textArea.remove()
          }
        }

        toast({
          title: "Copied to clipboard",
          description: `${textElements.length} screenplay elements copied successfully.`,
        })

        const selection = window.getSelection()
        if (selection) {
          selection.removeAllRanges()

          textElements.forEach((element) => {
            const range = document.createRange()
            range.selectNodeContents(element)
            selection.addRange(range)
          })

          setTimeout(() => {
            selection.removeAllRanges()
          }, 150)
        }
      } catch (err) {
        console.error("Failed to copy screenplay:", err)
        toast({
          title: "Copy failed",
          description: "Could not copy screenplay to clipboard.",
          variant: "destructive",
        })
      }
    },
    [toast],
  )

  const handleChangeElementType = useCallback(
    (elementId: string, newType: ToolbarScriptElementType, currentContent: string) => {
      const originalProjectState = project

      if (!userId) {
        console.error("Cannot change element type: No user ID available.")
        return
      }

      setProject((prevProject) => {
        if (!prevProject.scenes) return prevProject

        const newScenes = prevProject.scenes.map((scene: Scene) => ({
          ...scene,
          elements: scene.elements?.map((el: ProjectElement) =>
            el.id === elementId
              ? { ...el, element_type: newType, content: currentContent }
              : el,
          ),
        }))

        return { ...prevProject, scenes: newScenes }
      })

      onRevised?.(elementId, false)
      updateScriptElement(elementId, {
        elementType: newType,
        content: currentContent,
      }).catch((err) => {
        console.error("Failed to change element type:", err)
        setProject(originalProjectState)
        toast({
          title: "Error",
          description: "Failed to change element type.",
          variant: "destructive",
        })
      })
    },
    [project, userId, toast, setProject, onRevised],
  )

  const handleNavigateToPrevious = useCallback(
    (currentElementId: string) => {
      const currentIndex = flattenedScriptItems.findIndex(
        (item) => item.data.id === currentElementId,
      )
      if (currentIndex > 0) {
        const previousElementId = flattenedScriptItems[currentIndex - 1].data.id
        scrollToElement(previousElementId)
        focusElementAtEnd(previousElementId, 0)
      }
    },
    [flattenedScriptItems, scrollToElement, focusElementAtEnd],
  )

  const handleNavigateToNext = useCallback(
    (currentElementId: string) => {
      const currentIndex = flattenedScriptItems.findIndex(
        (item) => item.data.id === currentElementId,
      )
      if (currentIndex < flattenedScriptItems.length - 1) {
        const nextElementId = flattenedScriptItems[currentIndex + 1].data.id
        const nextElement = elementRefs.current?.get(nextElementId) ?? null
        if (nextElement) {
          nextElement.focus()
          const selection = window.getSelection()
          if (selection) {
            const range = document.createRange()
            range.selectNodeContents(nextElement)
            range.collapse(true)
            selection.removeAllRanges()
            selection.addRange(range)
          }
        }
        scrollToElement(nextElementId)
      }
    },
    [flattenedScriptItems, scrollToElement, elementRefs],
  )

  // A new scene goes right after the one being written in; with nothing
  // focused it goes at the end of the script.
  const handleAddNewScene = useCallback(async (fromId?: string, replacing?: Promise<ProjectElement | null>) => {
    if (!project.id || !userId) {
      console.error("Cannot add a scene: No project ID or user ID available.")
      return
    }

    const scenes = project.scenes ?? []
    // A keypress names its own line: activeElementId follows focus events and
    // can lag behind it, which would send the scene to the end.
    const anchorId = fromId ?? activeElementId
    const current = anchorId
      ? scenes.find((scene) => scene.id === anchorId || scene.elements?.some((el) => el.id === anchorId))
      : undefined
    const newSceneData = {
      scene_heading: "",
      content: newSceneContent,
      order_index: sceneOrderAfter(scenes, current?.id),
    }

    // The first Enter of a double one already added a line; the scene replaces it.
    const line = await replacing
    if (line) {
      setProject((prev) => ({
        ...prev,
        scenes: prev.scenes?.map((scene) => (scene.id === line.scene_id
          ? { ...scene, elements: scene.elements?.filter((el) => el.id !== line.id) }
          : scene)),
      }))
      await deleteScriptElement(line.id).catch(console.error)
    }

    await createScene(project.id, userId, newSceneData)
      .then((createdScene) => {
        setProject((prevProject) => ({
          ...prevProject,
          scenes: placeCreatedScene(prevProject.scenes ?? [], createdScene),
        }))

        scrollToElement(createdScene.id)
        focusElementAtEnd(createdScene.id, 0)
      })
      .catch((err) => {
        console.error("Failed to create new scene:", err)
      })
  }, [
    project.id,
    newSceneContent,
    project.scenes,
    activeElementId,
    userId,
    scrollToElement,
    focusElementAtEnd,
    setProject,
  ])

  return {
    handleInsertElement,
    handleTransformElement,
    handleDeleteElement,
    handleDeleteScene,
    handleSelectAll,
    handleChangeElementType,
    handleNavigateToPrevious,
    handleNavigateToNext,
    handleAddNewScene,
  }
}
