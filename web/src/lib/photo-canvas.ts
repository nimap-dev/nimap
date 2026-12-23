/** Draws a photo the right way up, scaled down to fit within maxEdge. */
export async function drawPhoto(
  photo: Blob,
  maxEdge: number,
): Promise<{ canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }> {
  const bitmap = await createImageBitmap(photo)
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))

  const context = canvas.getContext('2d')
  if (!context) throw new Error('no canvas to read the photo with')

  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()

  return { canvas, context }
}
