import type { Organization } from "@/services/organization"

import { organizations } from "../organizations"
import type { ToolEntry } from "./types"

/** Whether the writer may add projects to this org. An unknown role is let
 *  through: the server has the final say when the project syncs. */
export function canCreateIn(org: Organization): boolean {
  return org.member_role !== "viewer"
}

/** One org as the model sees it, with the id create_project takes. */
export function organizationLine(org: Organization): string {
  const role = org.member_role ? `, ${org.member_role}` : ""
  return `- ${org.name}${role}${canCreateIn(org) ? "" : ", can't create projects here"} (id ${org.id})`
}

/** Lists the writer's organisations, including ones with no projects yet,
 *  which list_projects can't show. */
export const listOrganizations: ToolEntry = {
  spec: {
    name: "list_organizations",
    description:
      "List the organisations the writer belongs to: name, role and id for " +
      "each, including empty ones. Call this before create_project when a " +
      "project should go in an organisation.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  scope: "account",
  mutates: false,
  label: () => "Listing organisations",
  async run() {
    const orgs = await organizations.list()
    if (orgs.length === 0) {
      return "The writer has no organisations on this device. Projects are created as personal ones."
    }
    return orgs.map(organizationLine).join("\n")
  },
}
