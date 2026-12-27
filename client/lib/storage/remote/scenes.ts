import { apiClient } from "@/lib/api"

import type { ProjectElement, Scene, SceneStorage } from "@/lib/storage"
import { elements } from "./elements"
import { projectsHelpers } from "./shared"

// ─── Scenes ───────────────────────────────────────────────────────────────

export const scenes: SceneStorage = {
  create: async (projectId, userId, input) => {
    const response = await apiClient<{ scene: Scene }>("scenes", {
      method: "POST",
      body: { project_id: projectId, user_id: userId, ...input },
    })
    return response.scene
  },

  listForProject: (projectId, userId) => projectsHelpers.listSceneArray(projectId, userId),

  updateHeading: async (sceneId, userId, heading) => {
    const response = await apiClient<{ scene: Scene }>(`scenes/${sceneId}`, {
      method: "PUT",
      body: { user_id: userId, scene_heading: heading },
    })
    return response.scene
  },

  updateContent: async (sceneId, _userId, content) => {
    const response = await apiClient<{ scene: Scene }>(`scenes/${encodeURIComponent(sceneId)}`, {
      method: "PATCH",
      body: { content },
    })
    return response.scene
  },

  setPositions: async (_projectId, positions) => {
    for (const { id, order_index } of positions) {
      await apiClient(`scenes/${encodeURIComponent(id)}`, { method: "PATCH", body: { order_index } })
    }
  },

  delete: async (sceneId) => {
    await apiClient<void>(`scenes/${sceneId}`, { method: "DELETE" })
  },

  dissolve: async (projectId, sceneId, intoSceneId, heading) => {
    // The API can't move a line between scenes, so the lines are copied and get
    // new ids; comments on them don't follow. If a copy fails, the copies are
    // removed and the scene is left as it was. Once the delete is sent they
    // stay: it may have worked even when its reply is lost, and a line shown
    // twice is better than one that is gone.
    const [lines, target] = await Promise.all([
      elements.listForScene(sceneId, ""),
      elements.listForScene(intoSceneId, ""),
    ])
    const start = target.reduce((max, el) => Math.max(max, el.line_number), 0) + 1
    const added: ProjectElement[] = []
    try {
      for (const el of [heading, ...lines]) {
        added.push(await elements.create({
          projectId,
          sceneId: intoSceneId,
          elementType: el.element_type,
          content: el.content,
          elementOrder: start + added.length,
          formatting: el.formatting,
        }))
      }
    } catch (err) {
      await Promise.allSettled(added.map((el) => elements.delete(el.id)))
      throw err
    }
    await scenes.delete(sceneId)
    return added
  },
}
