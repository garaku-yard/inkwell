import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { ReadOnlyWhenArchived } from "@/components/editor/shared/ReadOnlyWhenArchived"
import { ArchivedOrgNotice } from "@/components/workspace/ArchivedOrgNotice"
import { getProjectById, type Project } from "@/services/project"
import type { Organization } from "@/services/organization"

vi.mock("@/services/project", () => ({ getProjectById: vi.fn() }))
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" } }) }))
const isTauri = vi.hoisted(() => vi.fn(() => false))
vi.mock("@tauri-apps/api/core", () => ({ isTauri }))

const org = { id: "o", name: "Studio", slug: "studio", owner_id: "u", archived: true } as Organization

describe("ReadOnlyWhenArchived", () => {
  const setup = (org_archived?: boolean) => {
    vi.mocked(getProjectById).mockResolvedValue({ id: "p", org_archived } as Project)
    const onKeyDown = vi.fn()
    render(
      <ReadOnlyWhenArchived projectId="p">
        <textarea aria-label="Page" defaultValue="Once" onKeyDown={onKeyDown} />
      </ReadOnlyWhenArchived>,
    )
    return { page: screen.getByLabelText("Page"), onKeyDown }
  }

  it("blocks changes and says why when the organization is archived", async () => {
    const { page, onKeyDown } = setup(true)
    expect(await screen.findByRole("status")).toHaveTextContent("read-only")
    await userEvent.type(page, " upon a time")
    expect(page).toHaveValue("Once")
    fireEvent.keyDown(page, { key: "Enter" })
    expect(onKeyDown.mock.calls.some(([e]) => e.key === "Enter")).toBe(false)
    fireEvent.keyDown(page, { key: "ArrowDown" })
    expect(onKeyDown.mock.calls.some(([e]) => e.key === "ArrowDown")).toBe(true)
  })

  it("leaves other projects alone", async () => {
    const { page } = setup()
    await waitFor(() => expect(getProjectById).toHaveBeenCalled())
    await userEvent.type(page, " upon a time")
    expect(page).toHaveValue("Once upon a time")
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })
})

describe("ArchivedOrgNotice", () => {
  beforeEach(() => isTauri.mockReturnValue(false))

  it("lets only the owner renew", () => {
    const { rerender } = render(<ArchivedOrgNotice org={{ ...org, member_role: "editor" }} />)
    expect(screen.getByRole("status")).toHaveTextContent("open and export its projects, but not change them")
    expect(screen.queryByRole("link")).not.toBeInTheDocument()
    rerender(<ArchivedOrgNotice org={{ ...org, member_role: "owner" }} />)
    expect(screen.getByRole("link", { name: "Renew Business" })).toHaveAttribute("href", "/settings?section=billing")
  })

  it("says writing continues on the desktop", () => {
    isTauri.mockReturnValue(true)
    render(<ArchivedOrgNotice org={org} />)
    expect(screen.getByRole("status")).toHaveTextContent("keep writing on this device, but changes won't sync")
  })

  it("gives the deletion date, and says what stays on the desktop", () => {
    const due = { ...org, deletes_at: "2027-07-10T12:00:00Z" }
    const { unmount } = render(<ArchivedOrgNotice org={due} />)
    expect(screen.getByRole("status")).toHaveTextContent(/deleted with its projects on .*2027/)
    unmount()
    isTauri.mockReturnValue(true)
    render(<ArchivedOrgNotice org={due} />)
    expect(screen.getByRole("status")).toHaveTextContent(/servers will be deleted on .*2027.*Projects on this device stay/)
  })
})
