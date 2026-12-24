import type { SceneStorage } from "@/lib/storage"
import { enqueueTombstones, getDb, markDirty, newId, now, toScene, type SceneRow } from "./shared"

// ─── Scenes ───────────────────────────────────────────────────────────────

export const scenes: SceneStorage = {
  create: async (projectId, _userId, input) => {
    const db = await getDb()
    const id = newId()
    const ts = now()
    const order = input.order_index ?? 0
    // Positions are unique within a project. Inserting at one that is taken
    // moves it and every later scene down one, so a tie can't reorder on reload.
    const later = await db.select<Array<{ id: string; order_index: number }>>(
      "SELECT id, order_index FROM scenes WHERE project_id = ? AND deleted_at IS NULL AND order_index >= ?",
      [projectId, order],
    )
    if (later.some((row) => row.order_index === order)) {
      await db.execute(
        "UPDATE scenes SET order_index = order_index + 1, updated_at = ? WHERE project_id = ? AND deleted_at IS NULL AND order_index >= ?",
        [ts, projectId, order],
      )
      for (const row of later) await markDirty(db, "scene", projectId, row.id)
    }
    await db.execute(
      `INSERT INTO scenes (id, project_id, outline_unit_id, scene_heading, content, order_index, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        projectId,
        input.outline_unit_id ?? null,
        input.scene_heading,
        input.content ?? "",
        order,
        ts,
        ts,
      ],
    )
    await markDirty(db, "scene", projectId, id)
    const rows = await db.select<SceneRow[]>("SELECT * FROM scenes WHERE id = ?", [id])
    return toScene(rows[0])
  },

  listForProject: async (projectId) => {
    const db = await getDb()
    const rows = await db.select<SceneRow[]>(
      "SELECT * FROM scenes WHERE project_id = ? AND deleted_at IS NULL ORDER BY order_index, created_at, id",
      [projectId],
    )
    return rows.map(toScene)
  },

  updateHeading: async (sceneId, _userId, heading) => {
    const db = await getDb()
    const ts = now()
    await db.execute(
      "UPDATE scenes SET scene_heading = ?, updated_at = ? WHERE id = ?",
      [heading, ts, sceneId],
    )
    const rows = await db.select<SceneRow[]>("SELECT * FROM scenes WHERE id = ?", [sceneId])
    if (rows[0]) await markDirty(db, "scene", rows[0].project_id, sceneId)
    return toScene(rows[0])
  },

  updateContent: async (sceneId, _userId, content) => {
    const db = await getDb()
    const ts = now()
    await db.execute(
      "UPDATE scenes SET content = ?, updated_at = ? WHERE id = ?",
      [content, ts, sceneId],
    )
    const rows = await db.select<SceneRow[]>("SELECT * FROM scenes WHERE id = ?", [sceneId])
    if (rows[0]) await markDirty(db, "scene", rows[0].project_id, sceneId)
    return toScene(rows[0])
  },

  delete: async (sceneId) => {
    const db = await getDb()
    const ts = now()
    const sceneRows = await db.select<Array<{ project_id: string }>>(
      "SELECT project_id FROM scenes WHERE id = ?",
      [sceneId],
    )
    // Soft-delete the scene and cascade a tombstone to its elements (hard
    // DELETE's FK CASCADE doesn't fire for an UPDATE), so both propagate on sync.
    await db.execute(
      "UPDATE scenes SET deleted_at = ?, updated_at = ? WHERE id = ?",
      [ts, ts, sceneId],
    )
    if (sceneRows[0]) await markDirty(db, "scene", sceneRows[0].project_id, sceneId, "delete")
    await db.execute(
      "UPDATE script_elements SET deleted_at = ?, updated_at = ? WHERE scene_id = ? AND deleted_at IS NULL",
      [ts, ts, sceneId],
    )
    await enqueueTombstones(db, "element", "script_elements", "scene_id", sceneId, ts)
  },
}
