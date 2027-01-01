import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { DeleteAccountDialog } from "@/components/settings/delete-account-dialog"
import type { SettingsStorage } from "@/lib/storage"
import type { Organization } from "@/services/organization"
import { installFakeStorage } from "../helpers/fake-storage"

const logout = vi.fn(async () => {})
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" }, logout }) }))

const studio = (owner: string): Organization => ({ id: "o", name: "Studio", slug: "studio", owner_id: owner })

function setup(orgs: Organization[]) {
  const settings = {
    accountOrganizations: vi.fn(async () => orgs),
    verifyPassword: vi.fn(async () => true),
    deleteAccount: vi.fn(async () => {}),
  }
  installFakeStorage({ settings: settings as unknown as SettingsStorage })
  render(<DeleteAccountDialog open onOpenChange={() => {}} userEmail="me@example.com" />)
  return settings
}

describe("DeleteAccountDialog", () => {
  it("sends a member to their organization's admins", async () => {
    setup([studio("boss")])
    expect(await screen.findByText(/Studio manages your account/)).toBeInTheDocument()
    expect(screen.getByText(/Ask one of its admins to remove you/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull()
  })

  it("tells an owner to hand the organization over", async () => {
    setup([studio("me")])
    expect(await screen.findByText(/You own Studio/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull()
  })

  it("deletes after the password and the typed confirmation, then signs out", async () => {
    const settings = setup([])
    await userEvent.click(await screen.findByRole("button", { name: "Continue" }))
    await userEvent.type(screen.getByLabelText("Password"), "secret")
    await userEvent.click(screen.getByRole("button", { name: "Verify" }))
    const confirm = await screen.findByRole("button", { name: /Delete Account Permanently/ })
    expect(confirm).toBeDisabled()
    await userEvent.type(screen.getByPlaceholderText("Type DELETE"), "DELETE")
    await userEvent.click(confirm)
    expect(settings.deleteAccount).toHaveBeenCalledOnce()
    expect(logout).toHaveBeenCalledOnce()
  })
})
