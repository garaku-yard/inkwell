import type React from "react"
import { useCallback } from "react"

import { useToast } from "@/hooks/use-toast"
import { createBeat, saveBeatPicture, updateBeat, type Beat } from "@/services/beat"
import { toCanvasPoint } from "./canvasGeometry"

interface UseBeatImageUploadOptions {
  projectId: string
  beats: Beat[]
  setBeats: React.Dispatch<React.SetStateAction<Beat[]>>
  /** The canvas surface — used to convert the drop point into canvas
   *  coordinates, so an image dropped below the fold lands under the
   *  cursor rather than back up at the top. */
  surfaceRef: React.RefObject<HTMLDivElement | null>
  snapToGrid: (value: number) => number
}

interface UseBeatImageUploadResult {
  /** Open a hidden file picker, upload the chosen image, and attach it
   *  to the existing beat row by id. */
  uploadImageForBeat: (beatId: string) => void
  /** Drop-handler for the canvas: when an image file is dropped, upload
   *  it and create a fresh beat at the drop coordinates. */
  onImageDrop: (e: React.DragEvent<HTMLDivElement>) => Promise<void>
}

/** Adds pictures to beats, from the file window or by dropping one on the board. */
export function useBeatImageUpload({
  projectId,
  beats,
  setBeats,
  surfaceRef,
  snapToGrid,
}: UseBeatImageUploadOptions): UseBeatImageUploadResult {
  const { toast } = useToast()

  const uploadImageForBeat = useCallback(
    (beatId: string) => {
      const input = document.createElement("input")
      input.type = "file"
      input.accept = "image/*"
      input.onchange = async (e) => {
        const file = (e.target as HTMLInputElement).files?.[0]
        if (!file) return
        try {
          const imageUrl = await saveBeatPicture(file)
          await updateBeat(beatId, { imageUrl })
          setBeats((prev) =>
            prev.map((b) => (b.id === beatId ? { ...b, imageUrl } : b)),
          )
        } catch (err) {
          console.error("Failed to add a picture:", err)
          toast({ title: "Couldn't add that picture", variant: "destructive" })
        }
      }
      input.click()
    },
    [setBeats, toast],
  )

  const onImageDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault()

      const files = Array.from(e.dataTransfer.files)
      const imageFile = files.find((file) => file.type.startsWith("image/"))
      if (!imageFile) return

      if (!surfaceRef.current) return
      const point = toCanvasPoint(surfaceRef.current, e.clientX, e.clientY)
      const x = snapToGrid(point.x)
      const y = snapToGrid(point.y)

      try {
        const imageUrl = await saveBeatPicture(imageFile)
        const beatData: Partial<Beat> = {
          title: "New Image Beat",
          description: "",
          startPage: 1,
          endPage: 1,
          sceneNumbers: "Pg. 1",
          color: "#ffffff",
          imageUrl,
          position: { x, y },
          width: 250,
          height: 250,
          act: 1,
          order: beats.length,
        }
        const createdBeat = await createBeat(projectId, beatData)
        setBeats((prev) => [...prev, createdBeat])
      } catch (err) {
        console.error("Failed to create a beat with a picture:", err)
        toast({ title: "Couldn't add that picture", variant: "destructive" })
      }
    },
    [beats.length, surfaceRef, projectId, setBeats, snapToGrid, toast],
  )

  return { uploadImageForBeat, onImageDrop }
}
