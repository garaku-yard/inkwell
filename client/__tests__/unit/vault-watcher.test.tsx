/** Outside edits must reach the open note, and must never cost the writer text. */
import { act, render, renderHook } from "@testing-library/react"
import { undo } from "@codemirror/commands"
import { EditorView } from "@codemirror/view"
import type { WatchEvent } from "@tauri-apps/plugin-fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { changedRange, MarkdownEditor } from "@/components/editor/markdown/MarkdownEditor"
import { NoteBuffer } from "@/components/editor/vault/note-buffer"
import { useVaultAutosave } from "@/components/editor/vault/useVaultAutosave"
import { useVaultWatcher } from "@/components/editor/vault/useVaultWatcher"
import { noteTitle, readVaultChange } from "@/components/editor/vault/watch-events"
import type { Storage } from "@/lib/storage"

const fs = vi.hoisted(() => ({ emit: (_: unknown) => {}, stop: vi.fn() }))
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }))
vi.mock("@/lib/tauri-scope", () => ({ allowFsDir: vi.fn(async () => {}) }))
vi.mock("@tauri-apps/plugin-fs", () => ({
  watch: vi.fn(async (_path: string, handler: (event: unknown) => void) => {
    fs.emit = handler
    return fs.stop
  }),
}))

const modified = (...paths: string[]): WatchEvent => ({
  type: { modify: { kind: "data", mode: "any" } },
  paths,
  attrs: {},
})

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

function setup(initial: Record<string, string>, open: string) {
  const disk = { ...initial }
  const vault = {
    readNote: vi.fn(async (_: string, filename: string) => {
      if (!(filename in disk)) throw new Error("missing")
      return disk[filename]
    }),
    writeNote: vi.fn(async (_: string, filename: string, body: string) => {
      disk[filename] = body
    }),
    reindexLinks: vi.fn(async () => {}),
    pruneOrphanedIndex: vi.fn(async () => {}),
    getBacklinks: vi.fn(async () => []),
  }
  const storage = { vault } as unknown as Storage
  const buffer = new NoteBuffer()
  buffer.load(open, disk[open])
  const onSidebarRefresh = vi.fn()
  const onContentReload = vi.fn()
  const setError = vi.fn()
  const { result } = renderHook(() => {
    useVaultWatcher({
      vaultPath: "/vault",
      projectId: "p",
      storage,
      buffer,
      onSidebarRefresh,
      onBacklinksReload: () => {},
      onContentReload,
    })
    return useVaultAutosave({ projectId: "p", storage, buffer, setError })
  })
  const type = (text: string) => {
    buffer.edit(text)
    result.current.scheduleSave(buffer.filename!, text)
  }
  return { disk, vault, buffer, onSidebarRefresh, onContentReload, autosave: result, type }
}

const pass = (ms = 200) => act(() => vi.advanceTimersByTimeAsync(ms))

describe("vault watcher", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("loads an outside edit into the open note", async () => {
    const t = setup({ "a.md": "old" }, "a.md")
    await pass()
    t.disk["a.md"] = "from vim"
    fs.emit(modified("/vault/a.md"))
    await pass()
    expect(t.onContentReload).toHaveBeenCalledWith("from vim")
    expect(t.buffer.text).toBe("from vim")
    expect(t.buffer.dirty).toBe(false)
  })

  it("leaves unsaved typing alone", async () => {
    const t = setup({ "a.md": "old" }, "a.md")
    await pass()
    t.buffer.edit("typing")
    t.disk["a.md"] = "from vim"
    fs.emit(modified("/vault/a.md"))
    await pass()
    expect(t.onContentReload).not.toHaveBeenCalled()
    expect(t.buffer.text).toBe("typing")
  })

  it("drops a reload when the writer types while the note is being read", async () => {
    const t = setup({ "a.md": "old" }, "a.md")
    await pass()
    t.disk["a.md"] = "from vim"
    const gate = deferred()
    // First read identifies the change, the second is the reload itself.
    t.vault.readNote.mockImplementationOnce(async () => "from vim")
    t.vault.readNote.mockImplementationOnce(async () => {
      await gate.promise
      return "from vim"
    })
    fs.emit(modified("/vault/a.md"))
    await pass()
    expect(t.vault.readNote).toHaveBeenCalledTimes(2)
    t.buffer.edit("typing")
    gate.resolve()
    await pass()
    expect(t.onContentReload).not.toHaveBeenCalled()
    expect(t.buffer.text).toBe("typing")
  })

  it("does not load the previous note's body after switching", async () => {
    const t = setup({ "a.md": "old", "b.md": "b" }, "a.md")
    await pass()
    const gate = deferred()
    t.vault.readNote.mockImplementationOnce(async () => "from vim")
    t.vault.readNote.mockImplementationOnce(async () => {
      await gate.promise
      return "from vim"
    })
    fs.emit(modified("/vault/a.md"))
    await pass()
    t.buffer.load("b.md", "b")
    gate.resolve()
    await pass()
    expect(t.onContentReload).not.toHaveBeenCalled()
    expect(t.buffer.text).toBe("b")
  })

  it("ignores the editor's own autosave", async () => {
    const t = setup({ "a.md": "old" }, "a.md")
    await pass()
    t.type("new")
    await pass(700)
    expect(t.disk["a.md"]).toBe("new")
    fs.emit(modified("/vault/a.md"))
    await pass()
    expect(t.vault.reindexLinks).not.toHaveBeenCalled()
    expect(t.onSidebarRefresh).not.toHaveBeenCalled()
    expect(t.onContentReload).not.toHaveBeenCalled()
  })

  it("still reloads when an agent or sync writes after our autosave", async () => {
    const t = setup({ "a.md": "old" }, "a.md")
    await pass()
    t.type("new")
    await pass(700)
    t.disk["a.md"] = "from agent"
    fs.emit(modified("/vault/a.md"))
    await pass()
    expect(t.onContentReload).toHaveBeenCalledWith("from agent")
  })

  it("handles a burst in one pass", async () => {
    const t = setup({ "a.md": "a", "sub/b.md": "b" }, "a.md")
    await pass()
    for (let i = 0; i < 20; i++) fs.emit(modified("/vault/sub/b.md"))
    await pass()
    expect(t.onSidebarRefresh).toHaveBeenCalledTimes(1)
    expect(t.vault.reindexLinks).toHaveBeenCalledExactlyOnceWith("p", "sub/b.md")
  })

  it("looks up backlinks by title for a nested note", async () => {
    const t = setup({ "sub/b.md": "b", "a.md": "a" }, "sub/b.md")
    await pass()
    fs.emit(modified("/vault/a.md"))
    await pass()
    expect(t.vault.getBacklinks).toHaveBeenCalledWith("p", "b")
  })
})

describe("vault autosave", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("stays dirty when newer text was typed during the write", async () => {
    const t = setup({ "a.md": "old" }, "a.md")
    const gate = deferred()
    t.vault.writeNote.mockImplementationOnce(async (_: string, f: string, body: string) => {
      await gate.promise
      t.disk[f] = body
    })
    t.type("one")
    await pass(700)
    t.type("one two")
    gate.resolve()
    await pass(0)
    expect(t.disk["a.md"]).toBe("one")
    expect(t.buffer.dirty).toBe(true)
    await pass(700)
    expect(t.disk["a.md"]).toBe("one two")
    expect(t.buffer.dirty).toBe(false)
  })

  it("never lets an older write land last", async () => {
    const t = setup({ "a.md": "old" }, "a.md")
    const gate = deferred()
    t.vault.writeNote.mockImplementationOnce(async (_: string, f: string, body: string) => {
      await gate.promise
      t.disk[f] = body
    })
    t.type("one")
    await pass(700)
    t.type("one two")
    const flushed = t.autosave.current.flushPending()
    gate.resolve()
    await flushed
    expect(t.disk["a.md"]).toBe("one two")
  })
})

describe("watch events", () => {
  it("ignores reads, which the watcher causes itself", () => {
    const paths = ["/vault/a.md"]
    expect(readVaultChange("/vault", { type: { access: { kind: "open", mode: "any" } }, paths })).toBeNull()
  })

  it("ignores hidden folders inside the vault, not above it", () => {
    expect(readVaultChange("/vault", modified("/vault/.git/x.md"))).toBeNull()
    expect(readVaultChange("/vault", modified("/vault/sub/.obsidian/y.json"))).toBeNull()
    expect(readVaultChange("/home/.notes", modified("/home/.notes/a.md"))).toEqual({ notes: ["a.md"] })
  })

  it("reads Windows paths and non-note changes", () => {
    expect(readVaultChange("C:\\v\\", modified("C:\\v\\sub\\a.md"))).toEqual({ notes: ["sub/a.md"] })
    expect(readVaultChange("/vault", modified("/vault/folder"))).toEqual({ notes: [] })
    expect(noteTitle("sub/a.md")).toBe("a")
  })
})

describe("MarkdownEditor", () => {
  it("does not report loaded text as an edit, including CRLF", () => {
    const onChange = vi.fn()
    const { rerender } = render(<MarkdownEditor value="one" onChange={onChange} />)
    rerender(<MarkdownEditor value={"one\r\ntwo"} onChange={onChange} />)
    expect(onChange).not.toHaveBeenCalled()
  })

  it("keeps the caret in place and still reports typing", () => {
    const onChange = vi.fn()
    const { container, rerender } = render(
      <MarkdownEditor value={"first\nlast"} onChange={onChange} />,
    )
    const view = EditorView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!
    const end = view.state.doc.length
    view.dispatch({ selection: { anchor: end } })
    rerender(<MarkdownEditor value={"first, longer\nlast"} onChange={onChange} />)
    expect(view.state.selection.main.head).toBe(view.state.doc.length)
    view.dispatch({ changes: { from: 0, insert: "x" } })
    expect(onChange).toHaveBeenCalledOnce()
  })

  it("never undoes into the note that was open before", () => {
    const onChange = vi.fn()
    const { container, rerender } = render(
      <MarkdownEditor documentId={1} value="alpha" onChange={onChange} />,
    )
    const view = EditorView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!
    view.dispatch({ changes: { from: 5, insert: " typed" } })
    onChange.mockClear()
    rerender(<MarkdownEditor documentId={2} value="beta" onChange={onChange} />)
    expect(undo(view)).toBe(false)
    expect(view.state.doc.toString()).toBe("beta")
    expect(onChange).not.toHaveBeenCalled()
  })

  it("keeps undo working when the open note reloads from disk", () => {
    const { container, rerender } = render(
      <MarkdownEditor documentId={1} value={"top\nend"} onChange={() => {}} />,
    )
    const view = EditorView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!
    rerender(<MarkdownEditor documentId={1} value={"new top\nend"} onChange={() => {}} />)
    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe("top\nend")
  })

  it.each([
    ["aaa", "aa"], ["", "x"], ["x", ""], ["abab", "ab"], ["one two", "one 2 two"], ["same", "same"],
  ])("changes %j into %j", (a, b) => {
    const { from, to, insert } = changedRange(a, b)
    expect(a.slice(0, from) + insert + a.slice(to)).toBe(b)
  })
})
