/** Crops and re-encodes a photo in this browser, in the widths the store serves. The original file never leaves the computer. */
export type Crop = { ratio: number; x: number; y: number; zoom: number }
const widths = [320, 640, 1280]
export async function openPhoto(file: File) {
  if (file.size > 40_000_000) throw new Error("Use uma foto de até 40 MB.")
  const image = await createImageBitmap(file).catch(() => { throw new Error("Este arquivo não é uma foto que o navegador abre. Use JPG, PNG ou WebP.") })
  if (image.width < 320 || image.height < 180 || image.width * image.height > 120_000_000) { image.close(); throw new Error("Use uma foto com pelo menos 320 × 180 pontos.") }
  return image
}
export function area(image: { width: number; height: number }, { ratio, x, y, zoom }: Crop) {
  const width = Math.min(image.width, image.height * ratio) / zoom, height = width / ratio
  return { width, height, left: (image.width - width) * x / 100, top: (image.height - height) * y / 100 }
}
export function draw(image: ImageBitmap, crop: Crop, width: number, canvas = document.createElement("canvas")) {
  const { left, top, width: w, height: h } = area(image, crop)
  canvas.width = width; canvas.height = Math.round(width / crop.ratio)
  const context = canvas.getContext("2d")!
  context.imageSmoothingQuality = "high"; context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, left, top, w, h, 0, 0, canvas.width, canvas.height)
  return canvas
}
const blob = (canvas: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>(done => canvas.toBlob(done, type, quality))
/** Each width once, never larger than the photo has detail for beyond the smallest. */
export async function encode(image: ImageBitmap, crop: Crop) {
  const real = area(image, crop).width, parts: Uint8Array<ArrayBuffer>[] = []
  for (const width of widths.filter((w, i) => i === 0 || w <= real * 1.35)) {
    const canvas = draw(image, crop, width)
    let file: Blob | null = null
    for (const quality of [.82, .7, .55]) {
      file = await blob(canvas, "image/webp", quality)
      // Safari writes PNG when it cannot write WebP.
      if (file?.type !== "image/webp") file = await blob(canvas, "image/jpeg", quality)
      if (file && file.size <= 850_000) break
    }
    if (!file || file.size > 850_000) throw new Error("A foto ficou grande demais. Use outra.")
    const bytes = new Uint8Array(await file.arrayBuffer()), head = new Uint8Array(4)
    new DataView(head.buffer).setUint32(0, bytes.length); parts.push(head, bytes)
  }
  return new Blob(parts)
}
