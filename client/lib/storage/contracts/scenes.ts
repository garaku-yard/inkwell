import type { ProjectElement, Scene } from "@/services/project"

// ─── Scenes & elements ────────────────────────────────────────────────────

/** Fields accepted when creating a new scene. Mirrors what the scripts service
 *  expects; `outline_unit_id` and `order_index` are optional. */
export interface CreateSceneInput {
  scene_heading: string
  content?: string
  outline_unit_id?: string
  order_index?: number
}

/** The line a scene heading becomes when its scene is dissolved. */
export interface DissolvedHeading {
  element_type: string
  content: string
  formatting?: Record<string, string>
}

/** Where a scene goes in script order. */
export interface ScenePosition {
  id: string
  order_index: number
}

export interface SceneStorage {
  create(projectId: string, userId: string, input: CreateSceneInput): Promise<Scene>
  listForProject(projectId: string, userId: string): Promise<Scene[]>
  updateHeading(sceneId: string, userId: string, heading: string): Promise<Scene>
  updateContent(sceneId: string, userId: string, content: string): Promise<Scene>
  /** Gives scenes new positions. Pass every scene whose position changes. */
  setPositions(projectId: string, positions: ScenePosition[]): Promise<void>
  delete(sceneId: string): Promise<void>
  /** Turns a scene's heading into a line at the end of `intoSceneId`, moves the
   *  scene's own lines after it, and deletes the scene. Returns the lines that
   *  were added there, the former heading first. */
  dissolve(projectId: string, sceneId: string, intoSceneId: string, heading: DissolvedHeading): Promise<ProjectElement[]>
}
