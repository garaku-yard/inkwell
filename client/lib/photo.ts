/** Photos are shown at 64px at most; this keeps them sharp on dense screens. */
const PHOTO_SIZE = 256
/** The longest side of a picture on a beat card. */
const PICTURE_SIZE = 1024

export function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

async function loadImage(file: Blob) {
  const image = new Image()
  image.src = await readAsDataUrl(file)
  await image.decode()
  // An SVG may have no size of its own.
  return { image, width: image.naturalWidth || PHOTO_SIZE, height: image.naturalHeight || PHOTO_SIZE }
}

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext("2d")
  if (!context) throw new Error("This device can't prepare the picture.")
  return { canvas, context }
}

/** The centred square to cut from a picture, and the size to draw it at.
 *  Small pictures aren't enlarged. */
export function squareCrop(width: number, height: number) {
  const side = Math.min(width, height)
  return { x: (width - side) / 2, y: (height - side) / 2, side, size: Math.min(side, PHOTO_SIZE) }
}

/** The size that fits a whole picture on a beat. Small ones aren't enlarged. */
export function fitPicture(width: number, height: number) {
  const scale = Math.min(1, PICTURE_SIZE / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** Turns a chosen picture into a small square data URL. The photo is stored on
 *  the workspace row itself, so a camera original would travel with every list. */
export async function squarePhoto(file: File): Promise<string> {
  const { image, width, height } = await loadImage(file)
  const { x, y, side, size } = squareCrop(width, height)
  const { canvas, context } = canvasOf(size, size)
  context.drawImage(image, x, y, side, side, 0, 0, size, size)
  // Falls back to PNG by itself where WebP can't be written.
  return canvas.toDataURL("image/webp", 0.9)
}

/** Shrinks a picture to a JPEG that is light enough to keep on a beat. */
export async function shrinkPicture(file: File): Promise<Blob> {
  const loaded = await loadImage(file)
  const { width, height } = fitPicture(loaded.width, loaded.height)
  const { canvas, context } = canvasOf(width, height)
  // JPEG has no transparency; without this, see-through parts come out black.
  context.fillStyle = "white"
  context.fillRect(0, 0, width, height)
  context.drawImage(loaded.image, 0, 0, width, height)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture couldn't be saved."))), "image/jpeg", 0.8)
  })
}
