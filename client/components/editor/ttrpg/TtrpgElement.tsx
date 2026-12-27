"use client"

import { memo, type KeyboardEvent } from "react"
import { ChevronRight, ChevronDown, Table, Pencil, Dice6, Library } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { SelectField } from "@/components/ui/select-field"
import { parseTtrpgBlock } from "@/lib/ttrpg/blocks"
import type { LinkTarget } from "@/lib/ttrpg/link-targets"
import { parseRandomTable, type RandomTableRow } from "@/lib/ttrpg/random-table"
import { parseRuleBox, serializeRuleBox } from "@/lib/ttrpg/rule-box"
import { parseStatInstance, statInstanceToText, type StatInstance, type StatSchema } from "@/lib/ttrpg/stat-schemas"
import { cn } from "@/lib/utils"
import type { ProjectElement } from "@/services/project"
import { InlineTextEditable } from "../shared/InlineTextEditable"
import { StableContentEditable } from "../shared/StableContentEditable"
import { TypedBlockEditor } from "./TypedBlockEditor"

interface ParsedTable {
  headers: string[]
  rows: string[][]
}

function parsePipeTable(content: string): ParsedTable | null {
  const lines = content.split("\n").map(l => l.trim()).filter(Boolean)
  if (lines.length < 2) return null
  const splitRow = (line: string) => line.replace(/^\||\|$/g, "").split("|").map(c => c.trim())
  const headers = splitRow(lines[0])
  if (!headers.length) return null
  if (!/^[-|\s:]+$/.test(lines[1])) return null
  return { headers, rows: lines.slice(2).map(splitRow) }
}

/** What a block or section title can ask the editor to do. The object never
 *  changes, so it doesn't defeat their memo. */
export interface TtrpgActions {
  /** Hands over the title's node, for scrolling to the section. */
  ref: (sectionId: string, node: HTMLElement | null) => void
  rename: (sectionId: string, title: string) => void
  /** Text typed in a contentEditable; the page catches up on a pause. */
  change: (elementId: string, content: string) => void
  /** A value typed in an input or textarea, which needs it back at once. */
  input: (elementId: string, content: string) => void
  /** `change` for a body line, which can also open the slash menu. */
  changeBody: (text: string, sectionId: string, element: ProjectElement, index: number) => void
  keyDown: (e: KeyboardEvent<HTMLDivElement>, sectionId: string, element: ProjectElement, index: number) => void
  remove: (sectionId: string, elementId: string) => void
  toggleCollapsed: (elementId: string) => void
  togglePreview: (elementId: string) => void
  roll: (elementId: string, content: string) => void
  pickTemplate: (elementId: string) => void
  editTemplates: () => void
  /** Everything a cross-reference can point at. */
  linkTargets: () => LinkTarget[]
}

interface TtrpgElementProps {
  element: ProjectElement
  sectionId: string
  projectId: string
  index: number
  collapsed: boolean
  /** Whether a table shows as a table rather than its text. */
  preview: boolean
  /** A random table's last roll. */
  roll: { roll: number; result: string } | undefined
  /** A stat block's template. */
  schema: StatSchema | undefined
  /** What a cross-reference points at. */
  targetLabel: string | undefined
  actions: TtrpgActions
}

/** One block of a rulebook. Memoized: typing in one block must not re-render
 *  the others, so pass only values about this block, plus `actions`. */
export const TtrpgElement = memo(function TtrpgElement({
  element: el, sectionId, projectId, index, collapsed, preview, roll, schema, targetLabel, actions,
}: TtrpgElementProps) {
  if (el.element_type.startsWith("ttrpg_") && el.element_type !== "ttrpg_stat") {
    const block = parseTtrpgBlock(el.element_type, el.content)
    if (!block) return <div className="my-4 rounded-lg border p-3 text-destructive">Invalid typed block data. The saved data has been kept.</div>
    const title = { clock: "Progress clock", read_aloud: "Read aloud", keyed_location: "Keyed location", cross_reference: "Cross-reference" }[block.kind]
    return <div id={`el-${el.id}`} className="my-4 rounded-lg border bg-muted/20 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{title}</span>
        <Button size="sm" variant="ghost" onClick={() => actions.remove(sectionId, el.id)}>Delete block</Button>
      </div>
      <TypedBlockEditor block={block} getTargets={actions.linkTargets} currentProjectId={projectId}
        resolvedTargetLabel={targetLabel}
        onChange={(next) => actions.input(el.id, JSON.stringify(next))}
        onNavigate={(id) => document.getElementById(`el-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })} />
    </div>
  }

  if (el.element_type === "ttrpg_stat") {
    const instance = parseStatInstance(el.content)
    if (!instance || !schema) return <div id={`el-${el.id}`} className="my-4 rounded-lg border p-3 text-sm text-destructive">
      This stat block&apos;s template is missing or its data is invalid. The saved data has been kept.
      <pre className="mt-2 whitespace-pre-wrap text-foreground">{instance ? statInstanceToText(instance) : el.content}</pre>
    </div>
    const write = (next: StatInstance) => actions.input(el.id, JSON.stringify(next))
    return <div id={`el-${el.id}`} className="my-4 rounded-lg border-2 border-amber-700/40 dark:border-amber-500/30 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-widest text-amber-700 dark:text-amber-500">{schema.name} stat block</span>
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => actions.editTemplates()}>Edit template</Button>
          <Button size="sm" variant="ghost" onClick={() => actions.remove(sectionId, el.id)}>Delete block</Button>
        </div>
      </div>
      <label className="grid gap-1 text-sm font-medium">Name
        <Input value={instance.name} onChange={(event) => write({ ...instance, name: event.target.value })} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {schema.fields.map((field) => <label key={field.id} className="grid gap-1 text-sm">{field.label}
          {field.kind === "choice" ? <SelectField value={instance.values[field.id] ?? ""}
            onValueChange={(next) => write({ ...instance, values: { ...instance.values, [field.id]: next } })}
            options={[{ value: "", label: "Choose…" }, ...(field.options ?? []).map((option) => ({ value: option, label: option }))]} /> : field.kind === "number" ? <Input type="number" value={instance.values[field.id] ?? ""}
            onChange={(event) => write({ ...instance, values: { ...instance.values, [field.id]: event.target.value } })} />
            : <textarea className="min-h-16 rounded-md border bg-background px-3 py-2" value={instance.values[field.id] ?? ""}
              onChange={(event) => write({ ...instance, values: { ...instance.values, [field.id]: event.target.value } })} />}
        </label>)}
      </div>
    </div>
  }

  if (el.element_type === "h2") {
    return (
      <InlineTextEditable
       
        id={`el-${el.id}`}
        value={el.content}
        onValueChange={(next) => actions.change(el.id, next)}
        onKeyDown={(e) => actions.keyDown(e, sectionId, el, index)}
        className="text-lg font-bold outline-none mt-7 mb-1.5 empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground/50"
        data-placeholder="Subsection title"
      />
    )
  }

  if (el.element_type === "stat_block") {
    return (
      <div className="my-4 rounded-lg border-2 border-amber-700/40 dark:border-amber-500/30 overflow-hidden">
        <div className="flex items-center justify-between px-3 py-1.5 bg-amber-700/10 dark:bg-amber-500/10 select-none">
          <button
            className="flex items-center gap-1.5 cursor-pointer flex-1 text-left"
            onClick={() => actions.toggleCollapsed(el.id)}
          >
            <span className="text-xs font-bold uppercase tracking-widest text-amber-700 dark:text-amber-500">Stat Block</span>
            {collapsed
              ? <ChevronRight className="h-3.5 w-3.5 text-amber-700/60 dark:text-amber-500/60" />
              : <ChevronDown className="h-3.5 w-3.5 text-amber-700/60 dark:text-amber-500/60" />}
          </button>
          <div className="flex items-center gap-1">
            {!collapsed && (
              <button
                onClick={() => actions.pickTemplate(el.id)}
                className="flex items-center gap-1 text-xs text-amber-700/80 dark:text-amber-500/80 hover:text-amber-700 dark:hover:text-amber-500 transition-colors px-2 py-0.5 rounded hover:bg-amber-700/10"
                title="Load template"
              >
                <Library className="h-3 w-3" /> Template
              </button>
            )}
            <Button size="sm" variant="ghost" onClick={() => actions.remove(sectionId, el.id)}>Delete block</Button>
          </div>
        </div>
        {!collapsed && (
          <StableContentEditable
            id={`el-${el.id}`}
            value={el.content}
            onValueChange={(next) => actions.change(el.id, next)}
            className="font-mono text-sm outline-none px-3 py-3 whitespace-pre-wrap min-h-[5rem] leading-relaxed"
          />
        )}
      </div>
    )
  }

  if (el.element_type === "dice_table") {
    const parsed = preview ? parseRandomTable(el.content) : null
    return (
      <div className="my-4 rounded-lg border overflow-hidden">
        <div className="flex items-center justify-between px-3 py-1.5 bg-muted select-none">
          <div className="flex items-center gap-1.5 cursor-pointer flex-1" onClick={() => actions.toggleCollapsed(el.id)}>
            <Dice6 className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Random Table{parsed ? ` (${parsed.die})` : ""}
            </span>
            {collapsed ? <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground/60" />}
          </div>
          <div className="flex items-center gap-1">
            {!collapsed && <>
              {preview && parsed && parsed.rows.length > 0 && (
                <button
                  onClick={() => actions.roll(el.id, el.content)}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-0.5 rounded hover:bg-background/60"
                  title={`Roll ${parsed.die}`}
                >
                  <Dice6 className="h-3 w-3" /> Roll
                </button>
              )}
              <button onClick={() => actions.togglePreview(el.id)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-0.5 rounded hover:bg-background/60">
                {preview ? <><Pencil className="h-3 w-3" /> Edit</> : <><Table className="h-3 w-3" /> Preview</>}
              </button>
            </>}
            <Button size="sm" variant="ghost" onClick={() => actions.remove(sectionId, el.id)}>Delete block</Button>
          </div>
        </div>
        {!collapsed && (
          preview && parsed ? (
            <div className="overflow-x-auto">
              {roll && (
                <div className="px-3 py-2 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200/50 dark:border-amber-900/30 text-sm">
                  <span className="font-mono text-xs text-amber-700 dark:text-amber-400 mr-2">{parsed.die === "weighted" ? "Selected row" : "Rolled"} {roll.roll}</span>
                  <span className="text-foreground">{roll.result}</span>
                </div>
              )}
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-muted/60">
                    <th className="px-3 py-2 text-left font-semibold border-b border-border text-xs uppercase tracking-wide w-16">{parsed.die}</th>
                    <th className="px-3 py-2 text-left font-semibold border-b border-border text-xs uppercase tracking-wide">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.rows.map(({ label, result, weight }: RandomTableRow, ri) => {
                    const isRolled = roll?.roll === ri + 1
                    return (
                      <tr
                        key={ri}
                        className={cn(
                          "border-b border-border/50 last:border-0",
                          isRolled
                            ? "bg-amber-100/60 dark:bg-amber-900/30"
                            : ri % 2 === 0
                              ? "bg-background"
                              : "bg-muted/20",
                        )}
                      >
                        <td className="px-3 py-2 font-mono text-muted-foreground text-sm">{parsed.die === "weighted" ? weight : label}</td>
                        <td className="px-3 py-2">{result}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div>
              <StableContentEditable
                id={`el-${el.id}`}
                value={el.content}
                onValueChange={(next) => actions.change(el.id, next)}
                className="font-mono text-sm outline-none px-3 py-2 whitespace-pre-wrap min-h-[5rem] text-xs"
              />
              <p className="px-3 pb-2 text-xs text-muted-foreground">For custom odds, use a <code>Weight | Result</code> header and one <code>number | outcome</code> per line.</p>
            </div>
          )
        )}
      </div>
    )
  }

  if (el.element_type === "table") {
    const parsed = preview ? parsePipeTable(el.content) : null
    return (
      <div className="my-4 rounded-lg border overflow-hidden">
        <div className="flex items-center justify-between px-3 py-1.5 bg-muted select-none">
          <div className="flex items-center gap-1.5 cursor-pointer flex-1" onClick={() => actions.toggleCollapsed(el.id)}>
            <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Table</span>
            {collapsed ? <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground/60" />}
          </div>
          <div className="flex items-center gap-1">
            {!collapsed && <button onClick={() => actions.togglePreview(el.id)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-0.5 rounded hover:bg-background/60">
              {preview ? <><Pencil className="h-3 w-3" /> Edit</> : <><Table className="h-3 w-3" /> Preview</>}
            </button>}
            <Button size="sm" variant="ghost" onClick={() => actions.remove(sectionId, el.id)}>Delete block</Button>
          </div>
        </div>
        {!collapsed && (
          preview && parsed ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-muted/60">
                    {parsed.headers.map((h, i) => (
                      <th key={i} className="px-3 py-2 text-left font-semibold border-b border-border text-xs uppercase tracking-wide">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parsed.rows.map((row, ri) => (
                    <tr key={ri} className={cn("border-b border-border/50 last:border-0", ri % 2 === 0 ? "bg-background" : "bg-muted/20")}>
                      {row.map((cell, ci) => <td key={ci} className="px-3 py-2">{cell}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : preview && !parsed ? (
            <div className="px-3 py-4 text-center text-muted-foreground text-xs">
              Use pipe syntax: <code className="font-mono">Col A | Col B</code> then <code className="font-mono">--- | ---</code>
            </div>
          ) : (
            <StableContentEditable
              id={`el-${el.id}`}
              value={el.content}
              onValueChange={(next) => actions.change(el.id, next)}
              className="font-mono text-sm outline-none px-3 py-2 whitespace-pre-wrap min-h-[3rem]"
            />
          )
        )}
      </div>
    )
  }

  if (el.element_type === "callout") {
    return (
      <div className="my-4 rounded-lg border-l-4 border-primary bg-primary/5 px-4 py-3">
        <div className="text-xs font-bold uppercase tracking-widest text-primary mb-1.5">Designer Note</div>
        <InlineTextEditable
          id={`el-${el.id}`}
          value={el.content}
          onValueChange={(next) => actions.change(el.id, next)}
          onKeyDown={(e) => actions.keyDown(e, sectionId, el, index)}
          className="text-sm italic outline-none leading-relaxed min-h-[1.5rem] empty:before:content-['Note…'] empty:before:text-muted-foreground/50"
        />
      </div>
    )
  }

  if (el.element_type === "rule_box") {
    const rule = parseRuleBox(el.content)
    return (
      <div className="my-4 rounded-lg border-2 border-border bg-muted/40 px-4 py-3">
        <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-1.5">Rule</div>
        <Input aria-label="Rule title" placeholder="Rule title (optional)" value={rule.name}
          onChange={(event) => actions.input(el.id, serializeRuleBox({ ...rule, name: event.target.value }))}
          className="mb-2 font-semibold" />
        <InlineTextEditable
          id={`el-${el.id}`}
          value={rule.content}
          onValueChange={(next) => actions.change(el.id, serializeRuleBox({ ...rule, content: next }))}
          onKeyDown={(e) => actions.keyDown(e, sectionId, el, index)}
          className="text-sm font-medium outline-none leading-relaxed min-h-[1.5rem] empty:before:content-['Rule\00a0text…'] empty:before:text-muted-foreground/50"
        />
      </div>
    )
  }

  // body
  return (
    <InlineTextEditable
     
      id={`el-${el.id}`}
      value={el.content}
      onValueChange={(next) => actions.changeBody(next, sectionId, el, index)}
      onKeyDown={(e) => actions.keyDown(e, sectionId, el, index)}
      className="text-base leading-relaxed outline-none min-h-[1.5rem] my-0.5 empty:before:content-['Write\00a0rules,\00a0lore,\00a0descriptions…'] empty:before:text-muted-foreground/50"
    />
  )
})

/** A section's title. Memoized for the same reason as TtrpgElement. */
export const SectionTitle = memo(function SectionTitle({ sectionId, title, actions }: {
  sectionId: string; title: string; actions: TtrpgActions
}) {
  return (
    <div ref={(node) => { actions.ref(sectionId, node) }}>
      <StableContentEditable
        id={`head-${sectionId}`}
        value={title}
        onValueChange={(next) => actions.rename(sectionId, next)}
        className="text-3xl font-black uppercase tracking-wider outline-none mb-8 pb-3 border-b-2 border-foreground empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground/50"
        data-placeholder="SECTION TITLE"
      />
    </div>
  )
})
