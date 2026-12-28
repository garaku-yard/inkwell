import { isTauri } from "@tauri-apps/api/core"

const PICTURE_TYPES: Record<string, string> = {
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
}

interface NativeDrop {
  paths: string[]
  position: { x: number; y: number }
}

/** A picture dropped on the desktop window, and where, in page coordinates. */
export interface DroppedPicture {
  clientX: number
  clientY: number
  read: () => Promise<File>
}

/** The first picture in a drop, or null when there is none. */
export function pictureInDrop({ paths, position }: NativeDrop): DroppedPicture | null {
  for (const path of paths) {
    const name = path.split(/[\\/]/).pop() ?? ""
    const type = PICTURE_TYPES[name.split(".").pop()?.toLowerCase() ?? ""]
    if (!type) continue
    // Windows reports screen pixels; Linux and macOS already use page ones.
    const scale = /Windows/i.test(navigator.userAgent) ? window.devicePixelRatio || 1 : 1
    return {
      clientX: position.x / scale,
      clientY: position.y / scale,
      read: async () => {
        const { readFile } = await import("@tauri-apps/plugin-fs")
        return new File([await readFile(path)], name, { type })
      },
    }
  }
  return null
}

/** Calls `onDrop` for each picture dropped on the desktop window, which takes
 *  dropped files before the page's own drop event can see them. Does nothing on
 *  the web. Returns the function that stops listening. */
export function listenForDroppedPictures(onDrop: (picture: DroppedPicture) => void): () => void {
  if (!isTauri()) return () => {}
  let stopped = false
  let unlisten: (() => void) | undefined
  void (async () => {
    // Only the drop itself: `onDragDropEvent` also reports every pointer move.
    const [{ getCurrentWebview }, { TauriEvent }] = await Promise.all([
      import("@tauri-apps/api/webview"),
      import("@tauri-apps/api/event"),
    ])
    if (stopped) return
    const stop = await getCurrentWebview().listen<NativeDrop>(TauriEvent.DRAG_DROP, ({ payload }) => {
      const picture = pictureInDrop(payload)
      if (picture && !stopped) onDrop(picture)
    })
    if (stopped) stop()
    else unlisten = stop
  })().catch((err) => console.error("Failed to listen for dropped pictures:", err))
  return () => {
    stopped = true
    unlisten?.()
  }
}
