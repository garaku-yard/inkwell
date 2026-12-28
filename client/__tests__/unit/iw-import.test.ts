import { beforeEach, expect, it, vi } from "vitest"
import { importIwAsProject } from "@/lib/import/iw"
import { buildIwFile, parseIw, serializeIw, type IwFile } from "@/lib/iw/format"
import type { FullProject } from "@/services/project"

const db = vi.hoisted(() => ({ metadata: undefined as unknown, elements: [] as Array<Record<string, unknown>>, scenes: 0 }))

vi.mock("@/services/project", () => ({
  createProject: async () => ({ id: "new" }),
  updateProject: async (_id: string, _user: string, data: { metadata: unknown }) => { db.metadata = data.metadata },
  createScene: async () => ({ id: `new-scene-${db.scenes++}` }),
  createSceneElement: async (_p: string, scene: string, _u: string, data: Record<string, unknown>) => {
    db.elements.push(data)
    return { id: `${scene}-line-${data.order_index}` }
  },
}))
vi.mock("@/services/beat", () => ({}))
vi.mock("@/services/beat-board", () => ({}))

beforeEach(() => { db.metadata = undefined; db.elements = []; db.scenes = 0 })

const revisions = { sets: [{ id: "blue", color: "Blue", date: "2026-12-01" }], active: "blue" }
const lockedPages = [{ label: "1", start: "s" }, { label: "2", start: "e1" }, { label: "3", start: null }, { label: "4", start: "omitted:7" }]

const saved = (): IwFile => parseIw(serializeIw(buildIwFile({
  project: {
    id: "p", title: "T", category: "screenplay", status: "draft", metadata: { screenplay: { revisions, lockedPages } },
    scenes: [{ id: "s", scene_heading: "INT. A", content: "", order_index: 0, elements: [
      { id: "e0", element_type: "ACTION", content: "One.", line_number: 0, formatting: { revision: "blue", revisionBefore: "Won." } },
      { id: "e1", element_type: "ACTION", content: "Two.", line_number: 1, formatting: {} },
    ] }],
  } as unknown as FullProject,
  characters: [], locations: [], beats: [], lanes: [], connections: [], outlineItems: [], exportedAt: "",
})))

it("keeps each line's formatting, such as revision marks and balloon types", async () => {
  await importIwAsProject(saved(), "u")
  expect(db.elements.map((line) => line.formatting)).toEqual([{ revision: "blue", revisionBefore: "Won." }, {}])
})

it("points locked pages at the new project's lines", async () => {
  await importIwAsProject(saved(), "u")
  expect(db.metadata).toEqual({ screenplay: { revisions, lockedPages: [
    { label: "1", start: "new-scene-0" }, { label: "2", start: "new-scene-0-line-1" }, { label: "3", start: null }, { label: "4", start: "omitted:7" },
  ] } })
})

it("unlocks pages from an older file, which doesn't say what they start with", async () => {
  const old = saved()
  for (const scene of old.scenes) { delete scene.id; for (const line of scene.elements) delete line.id }
  await importIwAsProject(old, "u")
  expect(db.metadata).toEqual({ screenplay: { revisions } })
  expect(db.elements[0].formatting).toEqual({ revision: "blue", revisionBefore: "Won." })
})
