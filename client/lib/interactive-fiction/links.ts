import { plainInlineText } from "@/lib/editor/inline-content"

// Parse all [[text -> target]] or [[target]] links from a string.
// Tolerant of null/undefined content because elements loaded from the
// database (or freshly created via handleAddElement) can have an
// empty content field that arrives as undefined through the storage
// abstraction in some code paths.
export function parseLinks(text: string | null | undefined): string[] {
  if (!text) return []
  text = plainInlineText(text)
  const re = /\[\[(?:[^\]]*?->\s*)?([^\]|>]+?)(?:\s*\|[^\]]*)?\]\]/g
  const targets: string[] = []
  let m
  while ((m = re.exec(text)) !== null) {
    targets.push(m[1].trim())
  }
  return targets
}
