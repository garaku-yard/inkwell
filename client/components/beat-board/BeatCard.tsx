import React, { memo } from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { MoreHorizontal, Trash2, GripHorizontal, Upload, Palette } from "lucide-react"
import { getApiBaseUrl } from "@/lib/api"
import type { Beat } from "@/services/beat"
import { useBeatDragPreview, type DragPreviewStore } from "./dragPreview"
import type { ConnectionSide } from "./useBeatConnections"

const PRESET_COLORS = [
  "#fef3c7", "#fed7aa", "#dbeafe", "#dcfce7", "#f3e8ff", "#fce7f3",
  "#f3f4f6", "#fee2e2", "#ecfdf5", "#fef7cd", "#e0f2fe", "#f1f5f9",
];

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

/** Memoized: a change to one card must not re-render the others. Pass only
 *  values that are about this card, plus the unchanging `actions`. */
export const BeatCard = memo(function BeatCard({
  beat, editingField, colorPickerOpen, isDragged, isMoving, isResizing, dragPreview, actions,
}: BeatCardProps) {
  // Only the card being moved or resized re-renders as the pointer moves.
  const preview = useBeatDragPreview(dragPreview, beat.id)
  const { x, y } = preview ?? beat.position
  const { width, height } = preview ?? beat

  return (
    <div
      data-beat-card="true"
      onMouseDown={(e) => actions.mouseDown(e, beat.id)}
      className={`absolute border rounded-lg p-4 shadow-md transition-shadow duration-100 hover:shadow-xl group flex flex-col ${isMoving ? "cursor-grabbing" : "cursor-grab"} ${isDragged ? "opacity-50" : ""}`}
      style={{
        left: x, top: y, width, height,
        backgroundColor: beat.color, borderColor: isDragged || isMoving ? "#14b8a6" : "#d1d5db",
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
        className="resize-handle absolute -bottom-1 -right-1 w-3 h-3 bg-gray-600 border border-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity cursor-nwse-resize hover:bg-gray-800"
        onMouseDown={(e) => actions.resizeMouseDown(e, beat.id)}
      />
      {beat.imageUrl && (
        <div className="absolute inset-0 rounded-lg overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={/^https?:\/\//.test(beat.imageUrl) ? beat.imageUrl : `${getApiBaseUrl()}${beat.imageUrl}`}
            alt={beat.title}
            draggable={false}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
          <button
            onClick={(e) => {
              e.stopPropagation();
              actions.changeField(beat.id, "imageUrl" as keyof Beat, null);
            }}
            className="absolute top-2 right-2 bg-destructive text-white p-1.5 rounded opacity-0 group-hover:opacity-100 transition-opacity z-10"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )}
      <div className={`flex items-start justify-between mb-2 ${beat.imageUrl ? 'relative z-10' : ''}`}>
        <div className="flex-1 min-w-0" onDoubleClick={() => actions.editField(beat.id, "title")}>
          {editingField === "title" ? (
            <Input autoFocus onBlur={actions.blurField} value={beat.title} onChange={(e) => actions.changeField(beat.id, "title", e.target.value)} className={`h-auto p-0 text-sm font-semibold border-none bg-transparent focus-visible:ring-0 ${beat.imageUrl ? 'text-white' : 'text-gray-900 dark:text-gray-900'}`} />
          ) : (
            <h3 className={`font-semibold text-sm leading-tight truncate ${beat.imageUrl ? 'text-white drop-shadow-lg' : 'text-gray-900 dark:text-gray-900'}`}>{beat.title}</h3>
          )}
        </div>
        <div className="flex items-center gap-1">
          <div
            draggable={true}
            onDragStart={(e) => {
              e.dataTransfer.setData("text/plain", beat.id);
              e.dataTransfer.effectAllowed = "move";
              actions.dragStart(e, beat.id);
            }}
            onDragEnd={actions.dragEnd}
            className="p-1 cursor-grab opacity-0 group-hover:opacity-100"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <GripHorizontal className="h-5 w-5 text-gray-500" />
          </div>

          <Popover open={colorPickerOpen} onOpenChange={(open) => actions.setColorPickerOpen(open ? beat.id : null)}>
            <PopoverTrigger asChild><Button variant="ghost" size="sm" className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100" onClick={(e) => e.stopPropagation()} title="Card colour"><Palette className="h-4 w-4" /></Button></PopoverTrigger>
            <PopoverContent className="w-64 p-3" align="end"><div className="grid grid-cols-6 gap-2 mt-2">{PRESET_COLORS.map((color) => (<button key={color} className="w-8 h-8 rounded border-2 hover:border-gray-400" style={{ backgroundColor: color, borderColor: beat.color === color ? "#14b8a6" : "#e5e7eb" }} onClick={() => actions.changeColor(beat.id, color)} />))}</div></PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100" onClick={(e) => e.stopPropagation()}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => actions.uploadImage(beat.id)}>
                <Upload className="h-4 w-4 mr-2" />
                {beat.imageUrl ? 'Change Image' : 'Upload Image'}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => actions.deleteBeat(beat.id)} className="text-destructive focus:text-destructive focus:bg-destructive/10">
                <Trash2 className="h-4 w-4 mr-2" />
                Delete Beat
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {!beat.imageUrl && (
        <div className="flex-1 overflow-auto" onDoubleClick={() => actions.editField(beat.id, "description")}>
          {editingField === "description" ? (
            <Textarea autoFocus onBlur={actions.blurField} value={beat.description} onChange={(e) => actions.changeField(beat.id, "description", e.target.value)} className="text-sm w-full h-full bg-transparent border-none outline-none resize-none p-0 focus-visible:ring-0 text-gray-900 dark:text-gray-900" />
          ) : (
            <p className="text-sm text-gray-700 dark:text-gray-900 leading-relaxed whitespace-pre-wrap">{beat.description}</p>
          )}
        </div>
      )}
      <div className={`mt-2 pt-2 border-t ${beat.imageUrl ? 'border-white/30 relative z-10' : 'border-gray-200 dark:border-gray-300'}`}>
        <div className="flex items-center gap-2">
          <span className={`text-xs ${beat.imageUrl ? 'text-white/70' : 'text-gray-400 dark:text-gray-600'}`}>Pg.</span>
          <div className="flex-1" onDoubleClick={() => actions.editField(beat.id, "startPage")}>
            {editingField === "startPage" ? (
              <Input
                autoFocus
                onBlur={actions.blurField}
                type="number"
                value={beat.startPage || ''}
                onChange={(e) => actions.changeField(beat.id, "startPage", e.target.value ? parseInt(e.target.value) : null)}
                className={`h-auto p-0 text-xs border-none bg-transparent focus-visible:ring-0 ${beat.imageUrl ? 'text-white' : 'text-gray-900 dark:text-gray-900'}`}
                placeholder="1"
              />
            ) : (
              <p className={`text-xs ${beat.imageUrl ? 'text-white/90 drop-shadow' : 'text-gray-500 dark:text-gray-900'}`}>
                {beat.startPage || "-"}
              </p>
            )}
          </div>
          <span className={`text-xs ${beat.imageUrl ? 'text-white/70' : 'text-gray-400 dark:text-gray-600'}`}>-</span>
          <div className="flex-1" onDoubleClick={() => actions.editField(beat.id, "endPage")}>
            {editingField === "endPage" ? (
              <Input
                autoFocus
                onBlur={actions.blurField}
                type="number"
                value={beat.endPage || ''}
                onChange={(e) => actions.changeField(beat.id, "endPage", e.target.value ? parseInt(e.target.value) : null)}
                className={`h-auto p-0 text-xs border-none bg-transparent focus-visible:ring-0 ${beat.imageUrl ? 'text-white' : ''}`}
                placeholder="1"
              />
            ) : (
              <p className={`text-xs ${beat.imageUrl ? 'text-white/90 drop-shadow' : 'text-gray-500'}`}>
                {beat.endPage || "-"}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
})
