"use client"

import { useState, useEffect } from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Edit3, Loader2 } from "lucide-react"

interface RenameProjectDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (newName: string, newDescription: string) => void
  projectName: string
  projectDescription: string
  isRenaming?: boolean
}

export function RenameProjectDialog({
  open,
  onOpenChange,
  onConfirm,
  projectName,
  projectDescription,
  isRenaming = false,
}: RenameProjectDialogProps) {
  const [newName, setNewName] = useState(projectName)
  const [newDescription, setNewDescription] = useState(projectDescription)

  useEffect(() => {
    if (open) {
      setNewName(projectName)
      setNewDescription(projectDescription || "")
    }
  }, [open, projectName, projectDescription])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newName.trim()) return
    onConfirm(newName.trim(), newDescription)
  }

  const hasChanges =
    newName.trim() !== projectName || newDescription !== projectDescription

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Edit3 className="h-5 w-5" />
            Rename Project
          </DialogTitle>
          <DialogDescription>
            Change the name or description of your project.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="project-name">Project Name</Label>
            <Input
              id="project-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Enter project name"
              disabled={isRenaming}
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="project-description">Description</Label>
            <Textarea
              id="project-description"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Brief description of your project"
              className="max-h-48 wrap-anywhere"
              disabled={isRenaming}
            />
          </div>

          <DialogFooter className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isRenaming}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isRenaming || !newName.trim() || !hasChanges}
            >
              {isRenaming ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                "Save Changes"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
