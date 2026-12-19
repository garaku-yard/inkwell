"use client"

import { useEffect, useState } from "react"
import { ClipboardList, Download } from "lucide-react"

import type { FullProject } from "@/services/project"
import type { ScreenplayReports } from "@/lib/screenplay/reports"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

type Report = "scenes" | "characters" | "locations"
type ReportsLib = typeof import("@/lib/screenplay/reports")

interface Props {
  project: FullProject
  /** Saves one report as CSV; `name` is the report's part of the filename. */
  onExportCsv: (name: Report, csv: string) => void
}

const cell = "px-2 py-1.5 align-top"
const head = `${cell} sticky top-0 bg-background text-left font-medium text-muted-foreground`
const num = `${cell} text-right tabular-nums`

/** Scene, character and location breakdowns, measured from the printed layout. */
export function ReportsDialog({ project, onExportCsv }: Props) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<Report>("scenes")
  const [loaded, setLoaded] = useState<{ reports: ScreenplayReports; lib: ReportsLib } | null>(null)
  const [error, setError] = useState("")

  // Laid out only while open, and loaded on first open: the layout pass sets
  // the whole script in type with the PDF exporter, which the editor otherwise
  // loads only to export.
  useEffect(() => {
    if (!open) return
    let current = true
    import("@/lib/screenplay/reports")
      .then((lib) => { if (current) setLoaded({ reports: lib.screenplayReports(project), lib }) })
      .catch((cause) => { if (current) setError(cause instanceof Error ? cause.message : "Couldn't build the reports.") })
    return () => { current = false }
  }, [open, project])

  const reports = open ? loaded?.reports ?? null : null
  const formatEighths = (eighths: number) => loaded?.lib.formatEighths(eighths) ?? ""

  const exportCurrent = () => {
    if (!loaded) return
    const { reports: current, lib } = loaded
    const csv = tab === "scenes" ? lib.scenesCsv(current.scenes) : tab === "characters" ? lib.charactersCsv(current.characters) : lib.locationsCsv(current.locations)
    onExportCsv(tab, csv)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs">
          <ClipboardList className="h-3.5 w-3.5" /> Reports
        </Button>
      </DialogTrigger>
      <DialogContent className="flex h-[min(85vh,720px)] flex-col sm:max-w-[880px]">
        <DialogHeader>
          <DialogTitle>Reports</DialogTitle>
          <DialogDescription>
            {reports
              ? `${reports.pages} ${reports.pages === 1 ? "page" : "pages"}, ${reports.scenes.length} ${reports.scenes.length === 1 ? "scene" : "scenes"}. Lengths are in eighths of a page, as the PDF prints.`
              : "Lengths are in eighths of a page, as the PDF prints."}
          </DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive">{error}</p>}
        {reports && (
          <Tabs value={tab} onValueChange={(value) => setTab(value as Report)} className="min-h-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <TabsList>
                <TabsTrigger value="scenes">Scenes</TabsTrigger>
                <TabsTrigger value="characters">Characters</TabsTrigger>
                <TabsTrigger value="locations">Locations</TabsTrigger>
              </TabsList>
              <Button variant="outline" size="sm" className="gap-1.5" onClick={exportCurrent}>
                <Download className="h-3.5 w-3.5" /> Export CSV
              </Button>
            </div>

            <TabsContent value="scenes" className="min-h-0 overflow-y-auto">
              {reports.scenes.length === 0 ? <Empty>No scenes yet.</Empty> : (
                <table className="w-full text-sm">
                  <thead><tr>
                    <th className={head}>Scene</th><th className={head}>Heading</th><th className={`${head} text-right`}>Page</th>
                    <th className={`${head} text-right`}>Length</th><th className={head}>Characters</th>
                  </tr></thead>
                  <tbody>
                    {reports.scenes.map((row) => (
                      <tr key={row.sceneId} className="border-t border-border/50">
                        <td className={`${cell} tabular-nums`}>{row.number}</td>
                        <td className={cell}>{row.heading || <span className="text-muted-foreground">Untitled scene</span>}</td>
                        <td className={num}>{row.page}</td>
                        <td className={num}>{formatEighths(row.eighths)}</td>
                        <td className={`${cell} text-muted-foreground`}>{row.characters.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </TabsContent>

            <TabsContent value="characters" className="min-h-0 overflow-y-auto">
              {reports.characters.length === 0 ? <Empty>No one speaks yet.</Empty> : (
                <table className="w-full text-sm">
                  <thead><tr>
                    <th className={head}>Character</th><th className={`${head} text-right`}>Speeches</th><th className={`${head} text-right`}>Words</th>
                    <th className={`${head} text-right`}>Scenes</th><th className={`${head} text-right`}>First scene</th><th className={`${head} text-right`}>First page</th>
                  </tr></thead>
                  <tbody>
                    {reports.characters.map((row) => (
                      <tr key={row.name} className="border-t border-border/50">
                        <td className={cell}>{row.name}</td>
                        <td className={num}>{row.speeches}</td>
                        <td className={num}>{row.words}</td>
                        <td className={num}>{row.scenes}</td>
                        <td className={num}>{row.firstScene}</td>
                        <td className={num}>{row.firstPage}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </TabsContent>

            <TabsContent value="locations" className="min-h-0 overflow-y-auto">
              {reports.locations.length === 0 ? <Empty>No scenes yet.</Empty> : (
                <table className="w-full text-sm">
                  <thead><tr>
                    <th className={head}>Location</th><th className={head}>Int/Ext</th><th className={`${head} text-right`}>Scenes</th>
                    <th className={`${head} text-right`}>Length</th><th className={head}>Scene numbers</th>
                  </tr></thead>
                  <tbody>
                    {reports.locations.map((row) => (
                      <tr key={row.location} className="border-t border-border/50">
                        <td className={cell}>{row.location}</td>
                        <td className={`${cell} text-muted-foreground`}>{row.places.join(", ")}</td>
                        <td className={num}>{row.scenes}</td>
                        <td className={num}>{formatEighths(row.eighths)}</td>
                        <td className={`${cell} text-muted-foreground`}>{row.sceneNumbers.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>
}
