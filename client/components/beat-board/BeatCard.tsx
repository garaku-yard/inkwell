import React, { memo } from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { MoreHorizontal, Trash2, GripHorizontal, Upload, Palette, ImageOff } from "lucide-react"
import { getApiBaseUrl } from "@/lib/api"
import { cn } from "@/lib/utils"
import type { Beat } from "@/services/beat"
import { BEAT_COLORS, DEFAULT_BEAT_COLOR, beatShades } from "./beatColors"
import { useBeatDragPreview, type DragPreviewStore } from "./dragPreview"
import type { ConnectionSide } from "./useBeatConnections"
import type { BeatLook } from "./useBeatLook"

/** Everything a card can ask the board to do. The object never changes, so it
 *  doesn't defeat the card's memo; see BeatCanvas. */
export interface BeatCardActions {
  mouseDown: (e: React.MouseEvent, beatId: string) => void;
  dragStart: (e: React.DragEvent, beatId: string) => void;
  dragEnd: () => void;
  resizeMouseDown: (e: React.MouseEvent, beatId: string) => void;
  changeField: (beatId: string, field: keyof Beat, value: Beat[keyof Beat]) => void;
  editField: (beatId: string, field: keyof Beat) => void;
  blurField: () => void;
  setColorPickerOpen: (id: string | null) => void;
  changeColor: (beatId: string, color: string) => void;
  deleteBeat: (beatId: string) => void;
  uploadImage: (beatId: string) => void;
  startConnection: (e: React.MouseEvent, beatId: string, side: ConnectionSide) => void;
  endConnection: (beatId: string, side: ConnectionSide) => void;
}

interface BeatCardProps {
  beat: Beat;
  look: BeatLook;
  /** The field being edited, when it is on this card. */
  editingField: keyof Beat | null;
  colorPickerOpen: boolean;
  /** Being dragged to the timeline. */
  isDragged: boolean;
  /** Being moved on the canvas. */
  isMoving: boolean;
  isResizing: boolean;
  dragPreview: DragPreviewStore;
  actions: BeatCardActions;
}

const CONNECTION_HANDLES: Array<{ side: ConnectionSide; style: React.CSSProperties }> = [
  { side: "top", style: { top: "-6px", left: "50%", transform: "translateX(-50%)" } },
  { side: "right", style: { top: "50%", right: "-6px", transform: "translateY(-50%)" } },
  { side: "bottom", style: { bottom: "-6px", left: "50%", transform: "translateX(-50%)" } },
  { side: "left", style: { top: "50%", left: "-6px", transform: "translateY(-50%)" } },
]

/** "p. 1–3", or "p. 8" for a single page. Double-click to change either end. */
function BeatPages({ beat, editingField, actions }: Pick<BeatCardProps, "beat" | "editingField" | "actions">) {
  const { startPage, endPage } = beat
  if (editingField === "startPage" || editingField === "endPage") {
    const field = (name: "startPage" | "endPage", label: string) => (
      <Input type="number" min={1} aria-label={label} autoFocus={editingField === name} value={beat[name] || ""}
        onChange={(e) => actions.changeField(beat.id, name, e.target.value ? parseInt(e.target.value) : null)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") actions.blurField() }}
        className="h-5 w-10 px-1 py-0 text-center text-xs md:text-xs [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
    )
    return (
      // Moving between the two fields is not leaving them.
      <div className="flex items-center gap-1" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) actions.blurField() }}>
        p. {field("startPage", "First page")} – {field("endPage", "Last page")}
      </div>
    )
  }
  const first = startPage || endPage
  const last = endPage || startPage
  return (
    <p title="Double-click to change the pages" onDoubleClick={() => actions.editField(beat.id, "startPage")}>
      {!first ? "No pages yet" : first === last ? `p. ${first}` : `p. ${first}–${last}`}
    </p>
  )
}

/** Text on a picture gets its own dark label, so the picture itself keeps its
 *  colours. */
const ON_PICTURE = "-ml-1.5 w-fit max-w-full rounded bg-black/60 px-1.5 py-0.5 text-white"

/** A picture kept on this device is whole already; an uploaded one is a path on
 *  the server. */
function pictureSrc(url: string): string {
  return url.startsWith("/") ? `${getApiBaseUrl()}${url}` : url
}

/** Memoized: a change to one card must not re-render the others. Pass only
 *  values that are about this card, plus the unchanging `actions`. */
export const BeatCard = memo(function BeatCard({
  beat, look, editingField, colorPickerOpen, isDragged, isMoving, isResizing, dragPreview, actions,
}: BeatCardProps) {
  // Only the card being moved or resized re-renders as the pointer moves.
  const preview = useBeatDragPreview(dragPreview, beat.id)
  const { x, y } = preview ?? beat.position
  const { width, height } = preview ?? beat
  const image = Boolean(beat.imageUrl)
  const shades = beatShades(beat.color)
  // Nothing written and no colour picked: drawn as an outline to fill in.
  const blank = !image && !beat.description && (!beat.title || beat.title === "New Beat") && (beat.color || DEFAULT_BEAT_COLOR) === DEFAULT_BEAT_COLOR
  const tinted = look === "tinted" && !blank && !image

  return (
    <div
      data-beat-card="true"
      onMouseDown={(e) => actions.mouseDown(e, beat.id)}
      className={cn(
        "absolute group flex flex-col border px-4 py-3.5 text-foreground transition-shadow duration-100 hover:shadow-md",
        look === "tinted" ? "rounded-xl" : "rounded-md shadow-xs",
        blank && "border-dashed border-muted-foreground/70 shadow-none",
        tinted ? "border-transparent" : look === "cards" && "bg-card dark:bg-secondary",
        isMoving ? "cursor-grabbing" : "cursor-grab",
        (isDragged || isMoving) && "border-solid border-ring shadow-md",
        isDragged && "opacity-50",
      )}
      style={{
        left: x, top: y, width, height,
        backgroundColor: tinted ? shades.tint : undefined,
        zIndex: isDragged || isMoving || isResizing ? 10 : 2,
      }}
    >
      {CONNECTION_HANDLES.map(({ side, style }) => (
        <div
          key={side}
          className="connection-handle absolute w-3 h-3 bg-primary border border-background rounded-full opacity-0 group-hover:opacity-100 transition-opacity cursor-crosshair hover:bg-primary/80"
          style={style}
          onMouseDown={(e) => actions.startConnection(e, beat.id, side)}
          onMouseUp={() => actions.endConnection(beat.id, side)}
        />
      ))}
      <div
        className="resize-handle absolute -bottom-1 -right-1 w-3 h-3 bg-muted-foreground border border-background rounded-full opacity-0 group-hover:opacity-100 transition-opacity cursor-nwse-resize hover:bg-foreground"
        onMouseDown={(e) => actions.resizeMouseDown(e, beat.id)}
      />
      {beat.imageUrl && (
        <div className="absolute inset-0 rounded-[inherit] overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={pictureSrc(beat.imageUrl)}
            alt={beat.title}
            draggable={false}
            className="w-full h-full object-cover"
          />
        </div>
      )}
      <div className="mb-1 flex items-start justify-between">
        <div className="relative z-10 flex-1 min-w-0" onDoubleClick={() => actions.editField(beat.id, "title")}>
          {editingField === "title" ? (
            <Input autoFocus onBlur={actions.blurField} value={beat.title} onChange={(e) => actions.changeField(beat.id, "title", e.target.value)} className={`h-auto p-0 text-sm font-semibold border-none bg-transparent focus-visible:ring-0 ${image ? ON_PICTURE : ''}`} />
          ) : (
            <h3 className={`font-semibold text-sm leading-tight truncate ${image ? ON_PICTURE : ''}`}>{beat.title}</h3>
          )}
        </div>
        {/* Over the title rather than beside it, so a long title keeps the full
            width until the pointer is on the card. */}
        <div className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-md bg-card/90 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 has-data-[state=open]:opacity-100">
          <div
            draggable={true}
            onDragStart={(e) => {
              e.dataTransfer.setData("text/plain", beat.id);
              e.dataTransfer.effectAllowed = "move";
              actions.dragStart(e, beat.id);
            }}
            onDragEnd={actions.dragEnd}
            className="p-1 cursor-grab"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <GripHorizontal className="h-5 w-5 text-muted-foreground" />
          </div>

          <Popover open={colorPickerOpen} onOpenChange={(open) => actions.setColorPickerOpen(open ? beat.id : null)}>
            <PopoverTrigger asChild><Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={(e) => e.stopPropagation()} title="Card colour"><Palette className="h-4 w-4" /></Button></PopoverTrigger>
            <PopoverContent className="w-auto p-2" align="end">
              <div className="flex gap-1" role="group" aria-label="Card colour">
                {BEAT_COLORS.map((color) => (
                  <button key={color.id} type="button" aria-label={color.label} title={color.label} aria-pressed={shades.id === color.id}
                    className="grid h-8 w-8 place-items-center rounded-md outline-none ring-foreground/60 hover:ring-1 focus-visible:ring-2 aria-pressed:ring-2"
                    style={{ backgroundColor: `var(--beat-${color.id})` }} onClick={() => actions.changeColor(beat.id, color.value)}>
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: `var(--beat-${color.id}-ink)` }} />
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={(e) => e.stopPropagation()}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => actions.uploadImage(beat.id)}>
                <Upload className="h-4 w-4 mr-2" />
                {image ? 'Change Image' : 'Upload Image'}
              </DropdownMenuItem>
              {image && (
                <DropdownMenuItem onClick={() => actions.changeField(beat.id, "imageUrl" as keyof Beat, null)}>
                  <ImageOff className="h-4 w-4 mr-2" />
                  Remove Image
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => actions.deleteBeat(beat.id)} className="text-destructive focus:text-destructive focus:bg-destructive/10">
                <Trash2 className="h-4 w-4 mr-2" />
                Delete Beat
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {!image && (
        <div className="flex-1 overflow-auto" onDoubleClick={() => actions.editField(beat.id, "description")}>
          {editingField === "description" ? (
            <Textarea autoFocus onBlur={actions.blurField} value={beat.description} onChange={(e) => actions.changeField(beat.id, "description", e.target.value)} className="text-sm w-full h-full bg-transparent border-none outline-none resize-none p-0 focus-visible:ring-0" />
          ) : (
            <p className={cn("text-sm leading-snug whitespace-pre-wrap", beat.description ? "text-foreground/80" : "italic text-muted-foreground")}>
              {beat.description || "What happens here?"}
            </p>
          )}
        </div>
      )}
      <div className={cn("mt-2 flex items-center justify-between text-xs", image ? cn("relative z-10 mt-auto", ON_PICTURE) : "text-muted-foreground", tinted && "text-foreground/75")}>
        <BeatPages beat={beat} editingField={editingField} actions={actions} />
        {!tinted && !blank && !image && <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: shades.ink }} />}
      </div>
    </div>
  );
})
