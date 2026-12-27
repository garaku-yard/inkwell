import type { Organization } from "@/services/organization"
import type { ProjectCategory } from "@/services/project"

import { organizations } from "../organizations"
import { projects } from "../projects"
import { LOCAL_USER_ID } from "../shared"
import { workspaces } from "../workspaces"
import { canCreateIn, organizationLine } from "./list-organizations"
import type { ToolArgs, ToolEntry } from "./types"

/** Formats a tool may create.
 *
 *  `vault` is absent on purpose: a vault project is a folder of markdown on
 *  disk, and the folder is chosen through a native picker the writer has to
 *  answer. Creating the row without one would leave a project that opens onto
 *  nothing. */
const CREATABLE: ProjectCategory[] = [
  "novel",
  "memoir",
  "screenplay",
  "comic_script",
  "poetry",
  "lyrics",
  "interactive_fiction",
  "tabletop_rpg",
  "board",
]

function stringArg(args: ToolArgs, key: string): string {
  const value = args[key]
  return typeof value === "string" ? value.trim() : ""
}

/** Makes sure a personal workspace exists that can show this format, creating
 *  one if not. Returns whether it had to.
 *
 *  The dashboard lists a project only when the active workspace's categories
 *  include its format (`hooks/useProjects.ts`), and the app's own new-project
 *  dialog can only offer formats the active workspace already holds — so a
 *  project made through the UI is always visible somewhere. A tool that can
 *  create any format has to close that gap itself; otherwise it produces a
 *  project the writer has nowhere to find, which is only a slower way of
 *  losing their work. */
async function ensureWorkspaceFor(category: ProjectCategory): Promise<boolean> {
  const { personal } = await workspaces.list()
  const covered = personal.some((ws) =>
    (ws.categories ?? []).some((c) => c.slug === category),
  )
  if (covered) return false
  await workspaces.createPersonal(LOCAL_USER_ID, [category])
  return true
}

/** The org a call asked for, or the reason it can't be used. A bad id is
 *  refused, never treated as "personal": the project would land somewhere the
 *  writer didn't ask for, and nothing would say so. */
async function requestedOrg(orgId: unknown): Promise<Organization | string | null> {
  if (orgId === undefined || orgId === null || orgId === "") return null
  const orgs = await organizations.list()
  const org = orgs.find((candidate) => candidate.id === orgId)
  if (!org) {
    const choices = orgs.length > 0
      ? `The writer's organisations:\n${orgs.map(organizationLine).join("\n")}`
      : "The writer has no organisations on this device."
    return (
      `Nothing was created: no organisation has the id "${String(orgId)}". ${choices}\n` +
      "An organisation from an Inkwell account only shows while signed in and online."
    )
  }
  if (!canCreateIn(org)) {
    return `Nothing was created: the writer is a viewer in ${org.name}, so they can't add projects to it.`
  }
  return org
}

/** Starts a new project. Account-scoped: it makes the thing the other tools
 *  act on, so it can't require one to have been chosen first. */
export const createProject: ToolEntry = {
  spec: {
    name: "create_project",
    description:
      "Start a new project for the writer. Pick the format that matches what " +
      "they're writing — it decides the editor they get and how their text is " +
      "stored, and it can't be changed afterwards. Follow with use_project to " +
      "work on it.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "What the project is called." },
        category: {
          type: "string",
          enum: CREATABLE,
          description:
            "The format: novel or memoir for prose, screenplay, comic_script, " +
            "poetry or lyrics for verse, interactive_fiction for branching " +
            "passages, tabletop_rpg for supplements, board for a bare planning " +
            "canvas.",
        },
        description: {
          type: "string",
          description: "Optional one-line description.",
        },
        org_id: {
          type: "string",
          description:
            "The id of the organisation the project belongs to, from " +
            "list_organizations. Leave it out for a personal project.",
        },
      },
      required: ["title", "category"],
    },
  },
  scope: "account",
  mutates: true,
  label: (args) => {
    const title = stringArg(args, "title")
    return title ? `Creating "${title}"` : "Creating a project"
  },
  async run(args) {
    const title = stringArg(args, "title")
    if (!title) return "Give the project a title."

    const category = stringArg(args, "category") as ProjectCategory
    if (!CREATABLE.includes(category)) {
      return (
        `"${category}" isn't a format a tool can create. ` +
        `Choose one of: ${CREATABLE.join(", ")}.`
      )
    }

    const org = await requestedOrg(args.org_id)
    if (typeof org === "string") return org

    const project = await projects.create({
      title,
      description: stringArg(args, "description") || undefined,
      owner_id: LOCAL_USER_ID,
      category,
      org_id: org?.id,
    })

    // An org's dashboard shows every format, so it needs no workspace for this one.
    if (org) {
      return (
        `Created the ${category} project "${project.title}" in ${org.name}. Its id is ` +
        `${project.id} — call use_project with it to start writing.`
      )
    }

    let where = ""
    try {
      if (await ensureWorkspaceFor(category)) {
        where = ` Added a ${category} workspace to the dashboard rail for it — the writer may need to switch to it.`
      }
    } catch (err) {
      // The project is real and reachable by id even if this failed; say so
      // rather than implying it will be sitting on the dashboard.
      where =
        ` It may not show on the dashboard: no workspace holds ${category} ` +
        `projects and one couldn't be added (${(err as Error).message}).`
    }

    return (
      `Created the ${category} project "${project.title}". Its id is ` +
      `${project.id} — call use_project with it to start writing.${where}`
    )
  },
}
