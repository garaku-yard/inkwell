/** Photos are shown at 64px at most; this keeps them sharp on dense screens. */
const SIZE = 256

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** The centred square to cut from a picture, and the size to draw it at.
 *  Small pictures aren't enlarged. */
export function squareCrop(width: number, height: number) {
  const side = Math.min(width, height)
  return { x: (width - side) / 2, y: (height - side) / 2, side, size: Math.min(side, SIZE) }
}

/** Turns a chosen picture into a small square data URL. The photo is stored on
 *  the workspace row itself, so a camera original would travel with every list. */
export async function squarePhoto(file: File): Promise<string> {
  const image = new Image()
  image.src = await readAsDataUrl(file)
  await image.decode()
  const { x, y, side, size } = squareCrop(image.naturalWidth || SIZE, image.naturalHeight || SIZE)
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const context = canvas.getContext("2d")
  if (!context) throw new Error("This device can't prepare the photo.")
  context.drawImage(image, x, y, side, side, 0, 0, size, size)
  // Falls back to PNG by itself where WebP can't be written.
  return canvas.toDataURL("image/webp", 0.9)
}
