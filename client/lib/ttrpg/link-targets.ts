import { parseTtrpgBlock, ttrpgBlockToText } from "@/lib/ttrpg/blocks"
import { parseStatInstance } from "@/lib/ttrpg/stat-schemas"
import type { Scene } from "@/services/project"

export interface LinkTarget { id: string; label: string }

/** Every section and block a cross-reference in the same project can point at. */
export function ttrpgLinkTargets(sections: Scene[]): LinkTarget[] {
  return sections.flatMap((section) => {
    const heading = section.scene_heading || "Untitled"
    return [{ id: section.id, label: `${heading} (passage)` }, ...(section.elements ?? [])
      .filter((item) => item.element_type !== "ttrpg_cross_reference")
      .map((item) => {
        const stat = item.element_type === "ttrpg_stat" ? parseStatInstance(item.content) : null
        const typed = parseTtrpgBlock(item.element_type, item.content)
        return { id: item.id, label: `${heading} / ${stat?.name || (typed && ttrpgBlockToText(typed).split("\n")[0]) || item.content.slice(0, 60) || item.element_type}` }
      })]
  })
}
