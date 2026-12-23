import encodeQR from "qr"

/** QR codes are made here, without any outside service. */
export type Label = { title: string; note: string; color: string }
const cells = (text: string) => encodeQR(text, "raw", { ecc: "medium", border: 4 })
const escape = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
export function qrSvg(text: string, { title, note, color }: Label) {
  const grid = cells(text), n = grid.length, path = grid.flatMap((row, y) => row.map((on, x) => on ? `M${x} ${y}h1v1h-1z` : "")).join(""), extra = (title ? 6 : 0) + (note ? 4 : 0)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n + extra}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="${path}"/>${title ? `<text x="${n / 2}" y="${n + 3}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="3.6" fill="${color}">${escape(title)}</text>` : ""}${note ? `<text x="${n / 2}" y="${n + extra - 1.5}" text-anchor="middle" font-family="Arial, sans-serif" font-size="2" fill="#000">${escape(note)}</text>` : ""}</svg>`
}
export async function qrPng(text: string, label: Label) {
  const svg = qrSvg(text, label), [, w, h] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)!.map(Number), scale = Math.ceil(1200 / w), image = new Image(), url = URL.createObjectURL(new Blob([svg.replace("<svg ", `<svg width="${w * scale}" height="${h * scale}" `)], { type: "image/svg+xml" }))
  try { image.src = url; await image.decode(); const canvas = document.createElement("canvas"); canvas.width = w * scale; canvas.height = h * scale; const c = canvas.getContext("2d")!; c.imageSmoothingEnabled = false; c.drawImage(image, 0, 0); return await new Promise<Blob>((done, fail) => canvas.toBlob(b => b ? done(b) : fail(new Error("PNG")), "image/png")) } finally { URL.revokeObjectURL(url) }
}
