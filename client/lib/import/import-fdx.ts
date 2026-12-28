/**
 * Turns a parsed `.fdx` document into a real Inkwell screenplay project.
 *
 * Lives next to the parser so callers (the dashboard import dialog, the
 * file-association handler) only depend on one entrypoint. The function
 * is sequential rather than parallel: scenes need a project id, and
 * elements need a scene id, so any concurrency would still need
 * round-trips between every step.
 */

import {
  createProject,
  createScene,
  createSceneElement,
  updateProject,
  type Project,
} from "@/services/project"
import { withTitlePage } from "@/lib/project-metadata"
import { withScreenplaySettings } from "@/lib/screenplay/scene-numbers"
import { withLockedPages, withOmittedScenes } from "@/lib/screenplay/locked-pages"
import { withRevisions } from "@/lib/screenplay/revisions"
import { writeDocumentMetadata } from "@/lib/editor/document-metadata"
import type { ParsedFdx } from "./screenplay-fdx"

/**
 * Persists `parsed` as a fresh screenplay project owned by `userId`.
 * Returns the created project so the caller can navigate to its editor.
 * Errors propagate — partial state may remain on disk if a later
 * createSceneElement fails, but the project itself is recoverable from
 * the user's project list.
 */
export async function importFdxAsProject(
  parsed: ParsedFdx,
  userId: string,
): Promise<Project> {
  const project = await createProject({
    title: parsed.title,
    owner_id: userId,
    category: "screenplay",
  })
  // A numbered script keeps its numbers: turn them on and lock each scene's.
  const { revisions, lockedPages, omittedScenes = [] } = parsed
  const numbered = omittedScenes.length > 0 || parsed.scenes.some(scene => scene.number)
  let metadata = withTitlePage(project.metadata, parsed.titlePage)
  if (numbered) metadata = withScreenplaySettings(metadata, { sceneNumbers: true })
  if (revisions) metadata = withRevisions(metadata, revisions)
  if (omittedScenes.length) metadata = withOmittedScenes(metadata, omittedScenes)
  if (Object.keys(parsed.titlePage).length || numbered || revisions) {
    await updateProject(project.id, userId, { metadata })
  }

  /** The ids each parsed scene and its elements were given. */
  const ids: Array<{ scene: string; elements: string[] }> = []
  for (let sceneIdx = 0; sceneIdx < parsed.scenes.length; sceneIdx++) {
    const scene = parsed.scenes[sceneIdx]
    const created = await createScene(project.id, userId, {
      scene_heading: scene.heading,
      order_index: sceneIdx,
      ...(scene.number || scene.revision
        ? { content: writeDocumentMetadata("", {
            ...(scene.number ? { sceneNumber: scene.number } : {}),
            ...(scene.revision ? { revision: scene.revision } : {}),
          }) }
        : {}),
    })
    const elementIds: string[] = []
    ids.push({ scene: created.id, elements: elementIds })

    for (let elIdx = 0; elIdx < scene.elements.length; elIdx++) {
      const el = scene.elements[elIdx]
      const line = await createSceneElement(project.id, created.id, userId, {
        element_type: el.type,
        content: el.content,
        order_index: elIdx,
        ...(el.revision ? { formatting: { revision: el.revision } } : {}),
      })
      elementIds.push(line.id)
    }
  }

  // Locked pages name what they start with, so they wait for the ids.
  if (lockedPages) {
    const pages = lockedPages.map(({ label, start }) => {
      if (!start) return { label, start: null }
      if ("omitted" in start) return { label, start: `omitted:${start.omitted}` }
      const scene = ids[start.scene]
      return { label, start: start.element === undefined ? scene.scene : scene.elements[start.element] }
    })
    await updateProject(project.id, userId, { metadata: withLockedPages(metadata, pages) })
  }

  return project
}
