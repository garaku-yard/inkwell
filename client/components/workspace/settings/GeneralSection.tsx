"use client"

import { useEffect, useState } from "react"
import { Loader2, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useToast } from "@/hooks/use-toast"
import { deleteWorkspace, updateWorkspace, type Workspace } from "@/services/workspace"
import { isTauri } from "@tauri-apps/api/core"
import { PhotoField } from "./PhotoField"

interface GeneralSectionProps {
  workspace: Workspace
  /** Called after a successful save / avatar change. Lets the parent
   *  refresh the in-memory workspace object so other sections see fresh
   *  data without remounting. */
  onUpdated: (workspace: Workspace) => void
  /** Called after a successful delete so the parent can navigate away
   *  before this section unmounts. */
  onDeleted: () => void
}

/** General workspace settings — name + description form, avatar upload,
 *  and the delete-workspace danger zone. Owns its own form state and
 *  the delete-confirmation dialog. */
export function GeneralSection({ workspace, onUpdated, onDeleted }: GeneralSectionProps) {
  const { toast } = useToast()
  const [isDesktop, setIsDesktop] = useState(false)
  const recoverableProjects = isDesktop && workspace.type === "personal"
  useEffect(() => setIsDesktop(isTauri()), [])
  const [name, setName] = useState(workspace.name)
  const [description, setDescription] = useState(workspace.description ?? "")
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Keep the inputs synced when the parent reloads the workspace (e.g.
  // after a save in another tab). Without this, props would update but
  // the form would stay on the previous values.
  useEffect(() => {
    setName(workspace.name)
    setDescription(workspace.description ?? "")
  }, [workspace.name, workspace.description])

  const handleSave = async () => {
    setSaving(true)
    try {
      const updated = await updateWorkspace(workspace.id, { name, description })
      onUpdated(updated)
      toast({ title: "Workspace updated" })
    } catch {
      toast({ title: "Failed to save changes", variant: "destructive" })
    } finally {
      setSaving(false)
    }
  }

  const savePhoto = async (photo: string) => {
    const updated = await updateWorkspace(workspace.id, { avatar_url: photo })
    onUpdated({ ...updated, avatar_url: photo || undefined })
  }

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await deleteWorkspace(workspace.id)
      toast({
        title: "Workspace deleted",
        ...(recoverableProjects ? { description: "Its projects are hidden for 30 days. Recreate a workspace for the same format to recover them." } : {}),
      })
      onDeleted()
    } catch {
      toast({ title: "Failed to delete workspace", variant: "destructive" })
      setDeleting(false)
    }
  }

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <h2 className="text-lg font-semibold">General</h2>
        <p className="text-sm text-muted-foreground">Basic workspace information</p>
      </div>

      <Card>
        <CardContent className="pt-6 space-y-6">
          <PhotoField photo={workspace.avatar_url} name={name || workspace.name} onSave={savePhoto} />

          <div className="space-y-1.5">
            <Label htmlFor="ws-name">Name</Label>
            <Input
              id="ws-name"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Workspace name"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ws-desc">Description</Label>
            <Input
              id="ws-desc"
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="What is this workspace for?"
            />
          </div>
          <div className="flex justify-end">
            <Button onClick={handleSave} disabled={saving} size="sm">
              {saving && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
              Save changes
            </Button>
          </div>
        </CardContent>
      </Card>

      <Separator />

      <Card className="border-destructive/50">
        <CardHeader>
          <CardTitle className="text-base text-destructive">Danger Zone</CardTitle>
          <CardDescription>
            {recoverableProjects
              ? "Remove this workspace. Projects with no other workspace for their format can be recovered for 30 days."
              : "Permanently delete this workspace and all its data."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 className="mr-2 h-3.5 w-3.5" />
            Delete workspace
          </Button>
        </CardContent>
      </Card>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete &quot;{workspace.name}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>
              {recoverableProjects
                ? "Projects with no other workspace for their format will be hidden for 30 days, then deleted from this device. Recreate a workspace for that format within 30 days to recover them. External vault folders and cloud backups stay where they are."
                : "This will permanently delete the workspace and all its data. This action cannot be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Deleting…" : "Delete workspace"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
