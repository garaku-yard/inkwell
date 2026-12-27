/** Editor service — thin wrappers around the Storage abstraction for the
 *  create/update/delete flows used by the editor UI. */
import { getStorage, type ScenePosition } from "@/lib/storage"
import type { ProjectElement } from "./project"

export interface CreateElementRequest {
  /** Required by the remote gateway, which doesn't derive project
   *  membership from scene id (the gRPC contract requires both).
   *  The local SQLite impl ignores this field and looks up project_id
   *  via the scene row, so it's safe to pass an empty string from
   *  desktop-only call paths if absolutely necessary — though every
   *  current caller already has it available. */
  projectId: string
  sceneId: string
  elementOrder: number
  elementType: ProjectElement["element_type"]
  content: string
  /** Per-element attributes, such as the screenplay revision it was changed in. */
  formatting?: Record<string, string>
}

export interface UpdateElementRequest {
  content?: string
  elementType?: ProjectElement["element_type"]
  /** Replaces the element's attributes as a whole. */
  formatting?: Record<string, string>
}

export const updateScriptElement = (
  elementId: string,
  updateData: UpdateElementRequest,
): Promise<ProjectElement> => getStorage().elements.update(elementId, updateData)

export const deleteScriptElement = (elementId: string): Promise<void> =>
  getStorage().elements.delete(elementId)

export const deleteScene = (sceneId: string): Promise<void> =>
  getStorage().scenes.delete(sceneId)

export const setScenePositions = (projectId: string, positions: ScenePosition[]): Promise<void> =>
  getStorage().scenes.setPositions(projectId, positions)

/** Turns a scene's heading into a line at the end of `intoSceneId`, followed by
 *  the scene's own lines, and deletes the scene. Resolves to the added lines. */
export const dissolveScene = (
  projectId: string,
  sceneId: string,
  intoSceneId: string,
  heading: { element_type: string; content: string; formatting?: Record<string, string> },
): Promise<ProjectElement[]> => getStorage().scenes.dissolve(projectId, sceneId, intoSceneId, heading)
