import { beforeEach, describe, expect, it, vi } from "vitest"
import { buildScreenplayFdx } from "@/lib/export/screenplay-fdx"
import { screenplayLayout } from "@/lib/export/screenplay-pdf"
import { parseFdx } from "@/lib/import/screenplay-fdx"
import { importFdxAsProject } from "@/lib/import/import-fdx"
import { writeDocumentMetadata } from "@/lib/editor/document-metadata"
import { finalDraftRevisionName } from "@/lib/screenplay/fdx-revisions"
import { readLockedPages, readOmittedScenes, withLockedPages } from "@/lib/screenplay/locked-pages"
import { elementRevision, readRevisions, revisionColor, sceneRevision } from "@/lib/screenplay/revisions"
import type { FullProject, ProjectElement, Scene } from "@/services/project"

const db = vi.hoisted(() => ({ metadata: {} as Record<string, unknown>, scenes: [] as Scene[] }))

vi.mock("@/services/project", () => ({
  createProject: async (data: { title: string }) => ({ id: "new", metadata: {}, ...data }),
  updateProject: async (_id: string, _user: string, data: { metadata: Record<string, unknown> }) => {
    db.metadata = data.metadata
    return data
  },
  createScene: async (_project: string, _user: string, data: Partial<Scene>) => {
    const scene = { id: `scene-${db.scenes.length}`, content: "", elements: [], ...data } as unknown as Scene
    db.scenes.push(scene)
    return scene
  },
  createSceneElement: async (_project: string, sceneId: string, _user: string, data: { element_type: string; content: string; order_index: number; formatting?: Record<string, string> }) => {
    const elements = db.scenes.find((scene) => scene.id === sceneId)!.elements!
    const line = { id: `${sceneId}-${elements.length}`, scene_id: sceneId, line_number: data.order_index, formatting: {}, ...data } as unknown as ProjectElement
    elements.push(line)
    return line
  },
}))

beforeEach(() => { db.metadata = {}; db.scenes = [] })

type Line = [type: string, content: string, revision?: string]

function script(metadata: FullProject["metadata"], scenes: Array<{ heading: string; number?: string; revision?: string; lines: Line[] }>): FullProject {
  return {
    id: "p", title: "The Crossing", description: "", owner_id: "u", category: "screenplay",
    status: "draft", is_starred: false, created_at: "", updated_at: "", metadata,
    scenes: scenes.map(({ heading, number, revision, lines }, s) => ({
      id: `s${s}`, project_id: "p", scene_heading: heading, order_index: s, created_at: "", updated_at: "",
      content: number || revision
        ? writeDocumentMetadata("", { ...(number ? { sceneNumber: number } : {}), ...(revision ? { revision } : {}) }) : "",
      elements: lines.map(([type, content, mark], line) => ({
        id: `s${s}e${line}`, project_id: "p", scene_id: `s${s}`, element_type: type, content, line_number: line,
        formatting: (mark ? { revision: mark } : {}) as Record<string, string>, created_at: "", updated_at: "",
      })),
    })),
  }
}

const imported = async (fdx: string): Promise<FullProject> => {
  const project = await importFdxAsProject(parseFdx(fdx), "u")
  return { ...project, title: "The Crossing", metadata: db.metadata, scenes: db.scenes } as FullProject
}

const SETS = [{ id: "one", color: "Blue", date: "2026-12-01" }, { id: "two", color: "Pink", date: "2026-12-19" }]

describe("revisions through FDX", () => {
  const project = script({ screenplay: { revisions: { sets: SETS, active: "two" } } }, [
    { heading: "INT. STATION - NIGHT", revision: "one", lines: [["ACTION", "A train <strong>arrives</strong>.", "two"], ["ACTION", "It stops."]] },
  ])

  it("numbers the sets and marks changed text as Final Draft does", () => {
    const fdx = buildScreenplayFdx(project)
    expect(fdx).toContain('<Revisions ActiveSet="2"')
    expect(fdx).toContain('ID="1" Mark="*" Name="Blue Rev. (12/01/26)" PageColor="#C6C6EDEDFEFE"')
    expect(fdx).toContain('<Text RevisionID="1">INT. STATION - NIGHT</Text>')
    expect(fdx).toContain('<Text Style="Bold" RevisionID="2">arrives</Text>')
    expect(fdx).toContain("<Text>It stops.</Text>")
  })

  it("reads the sets and marks back", async () => {
    const back = await imported(buildScreenplayFdx(project))
    const { sets, active } = readRevisions(back.metadata)
    expect(sets.map(({ color, date }) => [color, date])).toEqual([["Blue", "2026-12-01"], ["Pink", "2026-12-19"]])
    expect(active).toBe(sets[1].id)
    expect(sceneRevision(back.scenes![0])).toBe(sets[0].id)
    expect(back.scenes![0].elements!.map(elementRevision)).toEqual([sets[1].id, undefined])
  })

  it("gives every colour Inkwell uses a name it reads back", () => {
    for (let index = 0; index < 30; index++) {
      const color = revisionColor(index)
      const name = finalDraftRevisionName({ id: "x", color, date: "2026-12-19" })
      const xml = `<FinalDraft><Content/><Revisions><Revision ID="1" Name="${name}"/></Revisions></FinalDraft>`
      expect(parseFdx(xml).revisions?.sets[0]).toMatchObject({ color, date: "2026-12-19" })
    }
  })

  it("reads set names people typed themselves", () => {
    const names = ["Blue Revisions", "2/10/26", "Yellow pages", "2nd Blue Rev. (3/9/14)", "Network polish"]
    const xml = `<FinalDraft><Content/><Revisions ActiveSet="5" RevisionMode="Yes">${names.map((name, i) => `<Revision ID="${i + 1}" Name="${name}"/>`).join("")}</Revisions></FinalDraft>`
    expect(parseFdx(xml).revisions?.sets.map(({ color, date }) => [color, date])).toEqual([
      ["Blue", ""], ["Pink", "2026-02-10"], ["Yellow", ""], ["Double Blue", "2014-03-09"], ["Network polish", ""],
    ])
  })

  it("writes no revision block for a script without revisions", () => {
    expect(buildScreenplayFdx(script({}, [{ heading: "INT. A", lines: [["ACTION", "One."]] }]))).not.toMatch(/Revision|LockedPage/)
  })
})

describe("omitted scenes through FDX", () => {
  it("keeps the numbers in place and reads them back", async () => {
    const project = script({ screenplay: { sceneNumbers: true, omittedScenes: ["2", "4"] } }, [
      { heading: "INT. ONE", number: "1", lines: [["ACTION", "One."]] },
      { heading: "INT. THREE", number: "3", lines: [["ACTION", "Three."]] },
    ])
    const fdx = buildScreenplayFdx(project)
    expect([...fdx.matchAll(/Number="(\w+)" Type="Scene Heading"/g)].map((m) => m[1])).toEqual(["1", "2", "3", "4"])
    const back = await imported(fdx)
    expect(back.scenes!.map((scene) => scene.scene_heading)).toEqual(["INT. ONE", "INT. THREE"])
    expect(readOmittedScenes(back.metadata)).toEqual(["2", "4"])
  })

  it("keeps a cut scene's text out of the script and says so", () => {
    const parsed = parseFdx(`<FinalDraft><Content>
      <Paragraph Number="1" Type="Scene Heading"><Text>INT. ONE</Text></Paragraph>
      <Paragraph Number="2" Type="Scene Heading"><Text>OMITTED</Text><OmittedScene>
        <Paragraph Type="Scene Heading"><Text>EXT. HARBOUR</Text></Paragraph>
        <Paragraph Type="Action"><Text>Rain.</Text></Paragraph>
      </OmittedScene></Paragraph>
      <Paragraph Number="3" Type="Scene Heading"><Text>INT. THREE</Text></Paragraph>
    </Content></FinalDraft>`)
    expect(parsed.scenes.map((scene) => scene.heading)).toEqual(["INT. ONE", "INT. THREE"])
    expect(parsed.omittedScenes).toEqual(["2"])
    expect(parsed.notes).toHaveLength(1)
  })
})

describe("locked pages through FDX", () => {
  const long = (words: string, count: number) => Array.from({ length: count }, (_, i) => `${words} ${i}.`).join(" ")
  const pages = script({ screenplay: { sceneNumbers: true, omittedScenes: ["2"] } }, [
    { heading: "INT. STATION - NIGHT", number: "1", lines: [
      ...Array.from({ length: 14 }, (_, i): Line => ["ACTION", long(`Beat ${i} &amp; the <em>train</em> waits`, 6)]),
      ["CHARACTER", "MARA"], ["DIALOG", long("We have to cross", 90)],
    ] },
    { heading: "EXT. PLATFORM - DAY", number: "3", lines: [
      ["CHARACTER", "MARA"], ["DIALOG", "Now."], ["DUAL_DIALOG", "JON"], ["PARENTHETICAL", "(low)"], ["DIALOG", "Never."],
      ...Array.from({ length: 20 }, (_, i): Line => ["ACTION", long(`After ${i} they wait`, 9)]),
    ] },
  ])
  const layout = screenplayLayout(pages)
  const locked = { ...pages, metadata: withLockedPages(pages.metadata, layout.labels.map((label, i) => ({ label, start: layout.pageStarts[i] ?? null }))) }

  it("places every page at the character it starts on", () => {
    const after = screenplayLayout(locked)
    expect(after.pageStarts).toContain(null) // a speech that runs over a page
    const fdx = buildScreenplayFdx(locked, after)
    const text = [...new DOMParser().parseFromString(fdx, "application/xml").querySelector("FinalDraft > Content")!.querySelectorAll("Paragraph")]
      .filter((p) => !p.querySelector("DualDialogue"))
      .map((p) => `${[...p.children].map((node) => node.textContent).join("")}\n`).join("")
    const found = [...fdx.matchAll(/PageNumber="(\w+)" Position="(\d+)"/g)].map((m) => [m[1], Number(m[2])] as const)
    expect(found.map(([label]) => label)).toEqual(after.labels)
    expect(found[0]).toEqual(["1", 0])
    // Each lands on the start of a word, never inside one.
    for (const [, position] of found.slice(1)) expect(text.slice(position - 1, position + 1)).toMatch(/^\s\S$/)
  })

  it("prints the same pages after a round trip", async () => {
    const before = screenplayLayout(locked)
    const back = await imported(buildScreenplayFdx(locked, before))
    expect(readLockedPages(back.metadata)!.map((page) => page.start === null)).toEqual(before.pageStarts.map((start) => start === null))
    expect(screenplayLayout(back).labels).toEqual(before.labels)
    expect(screenplayLayout(back).pageText.map((at) => at?.offset)).toEqual(before.pageText.map((at) => at?.offset))
  })

  it("leaves unlocked pages out", () => {
    expect(buildScreenplayFdx(pages, layout)).not.toContain("LockedPage")
  })
})

it("reads a script in the shape Final Draft saves", async () => {
  // Structure from a production script saved by Final Draft; the words are ours.
  const run = (text: string, revision?: number) => `<Text${revision === undefined ? "" : ` RevisionID="${revision}"`}>${text}</Text>`
  const xml = `<FinalDraft DocumentType="Script" Template="No" Version="2"><Content>
    <Paragraph Type="Scene Heading"><SceneProperties Length="1" Page="1" Title=""/>${run("INT. BARN")}</Paragraph>
    <Paragraph Type="Action">${run("Dust ")}${run("and light", 1)}${run(".", 0)}</Paragraph>
    <Paragraph Type="Action">${run("")}</Paragraph>
    <Paragraph Type="Character">${run("INES")}</Paragraph>
    <Paragraph Type="Dialogue">${run("Hold the lamp still.")}</Paragraph>
  </Content>
  <LockedPages>
    <LockedPage LevelIndex="0" LockLevel="0" PageNumber="1" Position="0"/>
    <LockedPage LevelIndex="1" LockLevel="0" PageNumber="2" Position="26"/>
    <LockedPage LevelIndex="2" LockLevel="0" PageNumber="3" Position="41"/>
    <LockedPage LevelIndex="3" LockLevel="0" PageNumber="4" Position="900"/>
  </LockedPages>
  <Revisions ActiveSet="1" RevisionMode="Yes">
    ${["Blue", "Pink", "Yellow"].map((color, i) => `<Revision ID="${i + 1}" Mark="*" Name="${color} Rev. (mm/dd/yy)"/>`).join("")}
  </Revisions></FinalDraft>`
  const back = await imported(xml)
  // Only the set in use comes in, not every colour the file could use.
  expect(readRevisions(back.metadata)).toEqual({ sets: [{ id: "fdx-1", color: "Blue", date: "" }], active: "fdx-1" })
  expect(back.scenes![0].elements!.map(elementRevision)).toEqual(["fdx-1", undefined, undefined])
  expect(readLockedPages(back.metadata)).toEqual([
    { label: "1", start: "scene-0" }, { label: "2", start: "scene-0-1" }, { label: "3", start: null },
  ])
})
