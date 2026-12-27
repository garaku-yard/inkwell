"use client"

import { useRef, useState } from "react"
import { Camera, Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { squarePhoto } from "@/lib/photo"

interface PhotoFieldProps {
  photo: string | undefined
  /** Names the picture, and gives the initials shown without one. */
  name: string
  /** Saves the new photo, or "" to remove it. */
  onSave: (photo: string) => Promise<void>
  readOnly?: boolean
}

function initials(name: string): string {
  return (name.trim() || "?").split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()
}

/** The photo of a workspace or organization, with upload and remove. */
export function PhotoField({ photo, name, onSave, readOnly = false }: PhotoFieldProps) {
  const { toast } = useToast()
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const save = async (next: () => Promise<string>, done: string, failed: string) => {
    setSaving(true)
    try {
      await onSave(await next())
      toast({ title: done })
    } catch {
      toast({ title: failed, variant: "destructive" })
    } finally {
      setSaving(false)
    }
  }

  const choose = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // Cleared so that choosing the same file again still counts as a change.
    event.target.value = ""
    if (file) void save(() => squarePhoto(file), "Photo updated", "Couldn't use that photo")
  }

  return (
    <div className="flex items-center gap-5">
      <div className="relative">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt={name} className="h-16 w-16 rounded-[18px] object-cover border border-border" />
        ) : (
          <div className="h-16 w-16 rounded-[18px] bg-muted flex items-center justify-center border border-border text-lg font-bold text-muted-foreground">
            {initials(name)}
          </div>
        )}
        {saving && (
          <div className="absolute inset-0 rounded-[18px] bg-background/70 flex items-center justify-center">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        )}
      </div>
      {!readOnly && (
        <div className="flex flex-col gap-2">
          <input ref={inputRef} type="file" accept="image/*" aria-label="Photo" className="hidden" onChange={choose} />
          <Button variant="outline" size="sm" className="gap-2" disabled={saving} onClick={() => inputRef.current?.click()}>
            <Camera className="h-3.5 w-3.5" />
            {photo ? "Change photo" : "Upload photo"}
          </Button>
          {photo && (
            <Button variant="ghost" size="sm" className="text-muted-foreground text-xs" disabled={saving}
              onClick={() => void save(async () => "", "Photo removed", "Couldn't remove the photo")}>
              Remove
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
