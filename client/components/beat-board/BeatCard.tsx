import React from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { MoreHorizontal, Trash2, GripHorizontal, Upload, Palette } from "lucide-react"
import { getApiBaseUrl } from "@/lib/api"
import type { Beat } from "@/services/beat"
import { useBeatDragPosition, type DragPreviewStore } from "./dragPreview"

const PRESET_COLORS = [
  "#fef3c7", "#fed7aa", "#dbeafe", "#dcfce7", "#f3e8ff", "#fce7f3",
  "#f3f4f6", "#fee2e2", "#ecfdf5", "#fef7cd", "#e0f2fe", "#f1f5f9",
];

interface BeatCardProps {
  beat: Beat;
  editingField: { beatId: string; field: keyof Beat } | null;
  colorPickerOpen: string | null;
  draggedBeat: string | null;
  movingBeatId: string | null;
  dragPreview: DragPreviewStore;
  isResizing: string | null;
  onMouseDownOnBeat: (e: React.MouseEvent, beatId: string) => void;
  onDragStartOnBeat: (e: React.DragEvent, beatId: string) => void;
  onDragEndOnBeat: () => void;
  onResizeMouseDown: (e: React.MouseEvent, beatId: string) => void;
  handleFieldChange: (beatId: string, field: keyof Beat, value: Beat[keyof Beat]) => void;
  handleDoubleClick: (beatId: string, field: keyof Beat) => void;
  handleFieldBlur: () => void;
  setColorPickerOpen: (id: string | null) => void;
  handleChangeColor: (beatId: string, color: string) => void;
  handleDeleteBeat: (beatId: string) => void;
  handleUploadImage: (beatId: string) => void;
  children: React.ReactNode;
}

export function BeatCard({
  beat, editingField, colorPickerOpen, draggedBeat, movingBeatId, dragPreview, isResizing,
  onMouseDownOnBeat, onDragStartOnBeat, onDragEndOnBeat, onResizeMouseDown,
  handleFieldChange, handleDoubleClick, handleFieldBlur, setColorPickerOpen,
  handleChangeColor, handleDeleteBeat, handleUploadImage, children
}: BeatCardProps) {
  // Only the card being dragged re-renders as it moves.
  const preview = useBeatDragPosition(dragPreview, beat.id)
  const position = preview ?? beat.position

  return (
    <div
      key={beat.id}
      data-beat-card="true"
      onMouseDown={(e) => onMouseDownOnBeat(e, beat.id)}
      className={`absolute border rounded-lg p-4 shadow-md transition-shadow duration-100 hover:shadow-xl group flex flex-col ${movingBeatId === beat.id ? "cursor-grabbing" : "cursor-grab"} ${draggedBeat === beat.id ? "opacity-50" : ""}`}
      style={{
        left: position.x, top: position.y, width: beat.width, height: beat.height,
        backgroundColor: beat.color, borderColor: draggedBeat === beat.id || movingBeatId === beat.id ? "#14b8a6" : "#d1d5db",
        zIndex: draggedBeat === beat.id || movingBeatId === beat.id || isResizing === beat.id ? 10 : 2,
      }}
    >
      {children}
      <div
        className="resize-handle absolute -bottom-1 -right-1 w-3 h-3 bg-gray-600 border border-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity cursor-nwse-resize hover:bg-gray-800"
        onMouseDown={(e) => onResizeMouseDown(e, beat.id)}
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
              handleFieldChange(beat.id, "imageUrl" as keyof Beat, null);
            }}
            className="absolute top-2 right-2 bg-destructive text-white p-1.5 rounded opacity-0 group-hover:opacity-100 transition-opacity z-10"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )}
      <div className={`flex items-start justify-between mb-2 ${beat.imageUrl ? 'relative z-10' : ''}`}>
        <div className="flex-1 min-w-0" onDoubleClick={() => handleDoubleClick(beat.id, "title")}>
          {editingField?.beatId === beat.id && editingField?.field === "title" ? (
            <Input autoFocus onBlur={handleFieldBlur} value={beat.title} onChange={(e) => handleFieldChange(beat.id, "title", e.target.value)} className={`h-auto p-0 text-sm font-semibold border-none bg-transparent focus-visible:ring-0 ${beat.imageUrl ? 'text-white' : 'text-gray-900 dark:text-gray-900'}`} />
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
              onDragStartOnBeat(e, beat.id);
            }}
            onDragEnd={onDragEndOnBeat}
            className="p-1 cursor-grab opacity-0 group-hover:opacity-100"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <GripHorizontal className="h-5 w-5 text-gray-500" />
          </div>

          <Popover open={colorPickerOpen === beat.id} onOpenChange={(open) => setColorPickerOpen(open ? beat.id : null)}>
            <PopoverTrigger asChild><Button variant="ghost" size="sm" className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100" onClick={(e) => e.stopPropagation()} title="Card colour"><Palette className="h-4 w-4" /></Button></PopoverTrigger>
            <PopoverContent className="w-64 p-3" align="end"><div className="grid grid-cols-6 gap-2 mt-2">{PRESET_COLORS.map((color) => (<button key={color} className="w-8 h-8 rounded border-2 hover:border-gray-400" style={{ backgroundColor: color, borderColor: beat.color === color ? "#14b8a6" : "#e5e7eb" }} onClick={() => handleChangeColor(beat.id, color)} />))}</div></PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100" onClick={(e) => e.stopPropagation()}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => handleUploadImage(beat.id)}>
                <Upload className="h-4 w-4 mr-2" />
                {beat.imageUrl ? 'Change Image' : 'Upload Image'}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleDeleteBeat(beat.id)} className="text-destructive focus:text-destructive focus:bg-destructive/10">
                <Trash2 className="h-4 w-4 mr-2" />
                Delete Beat
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {!beat.imageUrl && (
        <div className="flex-1 overflow-auto" onDoubleClick={() => handleDoubleClick(beat.id, "description")}>
          {editingField?.beatId === beat.id && editingField?.field === "description" ? (
            <Textarea autoFocus onBlur={handleFieldBlur} value={beat.description} onChange={(e) => handleFieldChange(beat.id, "description", e.target.value)} className="text-sm w-full h-full bg-transparent border-none outline-none resize-none p-0 focus-visible:ring-0 text-gray-900 dark:text-gray-900" />
          ) : (
            <p className="text-sm text-gray-700 dark:text-gray-900 leading-relaxed whitespace-pre-wrap">{beat.description}</p>
          )}
        </div>
      )}
      <div className={`mt-2 pt-2 border-t ${beat.imageUrl ? 'border-white/30 relative z-10' : 'border-gray-200 dark:border-gray-300'}`}>
        <div className="flex items-center gap-2">
          <span className={`text-xs ${beat.imageUrl ? 'text-white/70' : 'text-gray-400 dark:text-gray-600'}`}>Pg.</span>
          <div className="flex-1" onDoubleClick={() => handleDoubleClick(beat.id, "startPage")}>
            {editingField?.beatId === beat.id && editingField?.field === "startPage" ? (
              <Input
                autoFocus
                onBlur={handleFieldBlur}
                type="number"
                value={beat.startPage || ''}
                onChange={(e) => handleFieldChange(beat.id, "startPage", e.target.value ? parseInt(e.target.value) : null)}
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
          <div className="flex-1" onDoubleClick={() => handleDoubleClick(beat.id, "endPage")}>
            {editingField?.beatId === beat.id && editingField?.field === "endPage" ? (
              <Input
                autoFocus
                onBlur={handleFieldBlur}
                type="number"
                value={beat.endPage || ''}
                onChange={(e) => handleFieldChange(beat.id, "endPage", e.target.value ? parseInt(e.target.value) : null)}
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
}
