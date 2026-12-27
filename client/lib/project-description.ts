import categoryList from "@/lib/categories.json"

/** What new projects used to get as a description when the writer left it empty. */
const PLACEHOLDERS = new Set(["New Project", ...categoryList.categories.map((category) => category.name)])

/** The description to print, or "" when it's only an old placeholder. */
export function printableDescription(description: string | undefined): string {
  const text = description?.trim() ?? ""
  return PLACEHOLDERS.has(text) ? "" : text
}
