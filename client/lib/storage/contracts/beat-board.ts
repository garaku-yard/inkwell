import type { Beat, BeatBoardData, Connection } from "@/services/beat"
import type { Drawing, Lane, OutlineItem } from "@/services/beat-board"

// ─── Beat board ───────────────────────────────────────────────────────────

export interface BeatBoardStorage {
  /** Load the entire board for a project — beats, connections, lanes, outline
   *  items — in one call. */
  getBoard(projectId: string): Promise<BeatBoardData>

  createBeat(projectId: string, input: Partial<Beat>): Promise<Beat>
  updateBeat(beatId: string, patch: Partial<Beat>): Promise<Beat>
  deleteBeat(beatId: string): Promise<void>
  /** Keep a picture for a beat, and return what to store as its `imageUrl`. */
  savePicture(picture: Blob): Promise<string>

  createConnection(projectId: string, input: Partial<Connection>): Promise<Connection>
  deleteConnection(connectionId: string): Promise<void>

  createLane(projectId: string, input: Partial<Lane>): Promise<Lane>
  updateLane(laneId: string, patch: Partial<Lane>): Promise<void>
  updateLaneOrder(projectId: string, orderedIds: string[]): Promise<void>

  createOutlineItem(projectId: string, input: Partial<OutlineItem>): Promise<OutlineItem>
  updateOutlineItem(itemId: string, patch: Partial<OutlineItem>): Promise<void>
  deleteOutlineItem(itemId: string): Promise<void>

  /** Drawing layer. One row per shape (decisions/0022), so each shape syncs,
   *  conflicts and tombstones on its own rather than the whole layer being a
   *  single last-write-wins cell. */
  createDrawing(projectId: string, input: Partial<Drawing>): Promise<Drawing>
  updateDrawing(drawingId: string, patch: Partial<Drawing>): Promise<Drawing>
  deleteDrawing(drawingId: string): Promise<void>
}
