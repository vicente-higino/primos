/** Decided by content. The name and the browser's type are never trusted, and nothing here can run. */
export function fileType(name: string, data: Buffer): string | null {
  const head = data.subarray(0, 12)
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf"
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg"
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png"
  if (head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp"
  const start = data.subarray(0, 400).toString("latin1").trimStart().toLowerCase()
  if (/\.(csv|ofx|txt)$/i.test(name) && !data.includes(0) && !start.startsWith("mz") && !start.startsWith("#!") && !/<(!doctype html|html|script|svg)/.test(start)) return "text/plain"
  return null
}
const extensions: Record<string, string> = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" }
/** Only a label. It never becomes a path. */
export function safeName(name: string, type: string) {
  const base = (name.split(/[\\/]/).at(-1) ?? "").replace(/[\p{Cc}\p{Cf}"<>|:*?]/gu, "").trim().slice(-100) || "documento"
  const end = extensions[type]
  return !end || base.toLowerCase().endsWith(end) || (end === ".jpg" && /\.jpeg$/i.test(base)) ? base : base.replace(/\.[^.]*$/, "") + end
}
