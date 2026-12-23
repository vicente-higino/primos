import { randomUUID } from "node:crypto"
import { db } from "../db.ts"
import { check, draftOf, publishedConfig, readState, record, type By } from "./state.ts"
import type { Picture, StoreConfig } from "../../src/store/config.ts"

/*
 * Photos of the store. The manager's browser crops and re-encodes them in fixed widths. The server trusts none of that: it
 * reads the real type and size from the bytes, removes metadata and refuses anything else. Like the financial documents, they
 * live in PostgreSQL, whose files are under dataDirectory: every copy and restore has them and there is no path to abuse.
 */
export const widths = [320, 640, 1280] as const
export const fileLimit = 900_000, totalLimit = 300_000_000
type Parsed = { type: "image/webp" | "image/jpeg"; width: number; height: number; data: Buffer }

/** WebP: keeps the picture and drops EXIF, XMP and colour profiles. */
function webp(data: Buffer): Parsed | null {
  if (data.length < 30 || data.toString("latin1", 0, 4) !== "RIFF" || data.toString("latin1", 8, 12) !== "WEBP" || data.readUInt32LE(4) + 8 > data.length) return null
  const kept: Buffer[] = []
  let width = 0, height = 0, picture = 0
  for (let at = 12; at + 8 <= data.length;) {
    const name = data.toString("latin1", at, at + 4), size = data.readUInt32LE(at + 4), body = at + 8, end = body + size + (size & 1)
    if (body + size > data.length) return null
    if (name === "VP8X" && size >= 10) {
      // An animation is not a photo.
      if (data[body] & 0x02) return null
      width = data.readUIntLE(body + 4, 3) + 1; height = data.readUIntLE(body + 7, 3) + 1
      const chunk = Buffer.from(data.subarray(at, end)); chunk[8] &= 0x10; kept.push(chunk)
    } else if (name === "VP8 " && size >= 10) {
      if (data[body + 3] !== 0x9d || data[body + 4] !== 0x01 || data[body + 5] !== 0x2a) return null
      width = data.readUInt16LE(body + 6) & 0x3fff; height = data.readUInt16LE(body + 8) & 0x3fff; picture++; kept.push(data.subarray(at, end))
    } else if (name === "VP8L" && size >= 5) {
      if (data[body] !== 0x2f) return null
      const bits = data.readUInt32LE(body + 1); width = (bits & 0x3fff) + 1; height = ((bits >> 14) & 0x3fff) + 1; picture++; kept.push(data.subarray(at, end))
    } else if (name === "ALPH") kept.push(data.subarray(at, end))
    else if (!["EXIF", "XMP ", "ICCP"].includes(name)) return null
    at = end
  }
  if (picture !== 1) return null
  const content = Buffer.concat(kept), head = Buffer.alloc(12)
  head.write("RIFF", 0, "latin1"); head.writeUInt32LE(content.length + 4, 4); head.write("WEBP", 8, "latin1")
  return { type: "image/webp", width, height, data: Buffer.concat([head, content]) }
}
/** JPEG, for browsers that cannot write WebP: drops every application segment and comment. */
function jpeg(data: Buffer): Parsed | null {
  if (data.length < 20 || data[0] !== 0xff || data[1] !== 0xd8 || data[data.length - 2] !== 0xff || data[data.length - 1] !== 0xd9) return null
  const kept = [data.subarray(0, 2)]
  let width = 0, height = 0
  for (let at = 2; at + 4 <= data.length;) {
    if (data[at] !== 0xff) return null
    const marker = data[at + 1], size = data.readUInt16BE(at + 2), end = at + 2 + size
    if (size < 2 || end > data.length) return null
    if (marker >= 0xc0 && marker <= 0xc2) { height = data.readUInt16BE(at + 5); width = data.readUInt16BE(at + 7) }
    // From the scan on there is only picture data.
    if (marker === 0xda) { kept.push(data.subarray(at)); return width && height ? { type: "image/jpeg", width, height, data: Buffer.concat(kept) } : null }
    if (!((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)) kept.push(data.subarray(at, end))
    at = end
  }
  return null
}
export const readImage = (data: Buffer) => webp(data) ?? jpeg(data)

export async function addImage(who: By, name: string, files: Buffer[]) {
  check(files.length > 0 && files.length <= widths.length, "Envie a foto de novo.")
  const parsed = files.map(file => { check(file.length <= fileLimit, "A foto ficou grande demais. Use outra."); const image = readImage(file); check(image, "Use uma foto JPG, PNG ou WebP."); return image })
  const largest = parsed.reduce((a, b) => b.width > a.width ? b : a), ratio = largest.width / largest.height
  for (const p of parsed) check((widths as readonly number[]).includes(p.width) && p.height >= 40 && p.height <= 2_000 && Math.abs(p.width / p.height - ratio) < 0.05, "Envie a foto de novo.")
  check(new Set(parsed.map(p => p.width)).size === parsed.length, "Envie a foto de novo.")
  const size = parsed.reduce((sum, p) => sum + p.data.length, 0), id = randomUUID()
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "StoreState" WHERE id = 1 FOR UPDATE`
    const used = (await tx.storeImage.aggregate({ _sum: { size: true } }))._sum.size ?? 0
    check(used + size <= totalLimit, "O espaço para fotos acabou. Apague fotos arquivadas.")
    await tx.storeImage.create({ data: { id, name: name.replace(/[\p{Cc}\p{Cf}<>"]/gu, "").trim().slice(0, 80) || "Foto", width: largest.width, height: largest.height, size, actor: who.actor,
      files: { create: parsed.map(p => ({ width: p.width, type: p.type, data: new Uint8Array(p.data) })) } } })
    await record(tx, who, "Foto da loja enviada", name.slice(0, 80))
  }, { timeout: 30_000 })
  return id
}
export async function imageList() {
  const rows = await db.storeImage.findMany({ orderBy: { createdAt: "desc" }, include: { files: { select: { width: true } } } }), state = await readState(), used = new Set([...picturesOf(await draftOf(state)), ...picturesOf((await publishedConfig(state))?.config)])
  return { images: rows.map(r => ({ id: r.id, name: r.name, width: r.width, height: r.height, size: r.size, archived: !!r.archivedAt, used: used.has(r.id), createdAt: r.createdAt.toISOString() })), used: rows.reduce((sum, r) => sum + r.size, 0), limit: totalLimit }
}
/** Every photo a configuration shows. Only these leave the restaurant. */
export function picturesOf(config: StoreConfig | null | undefined) {
  if (!config) return []
  const all: (Picture | null | undefined)[] = [config.logo, config.cover, ...config.banners.map(b => b.picture), ...config.categories.map(c => c.picture), ...Object.values(config.products).flatMap(p => p.pictures ?? [])]
  return all.flatMap(p => p ? [p.id] : [])
}
export async function archiveImage(who: By, id: string, archived: boolean) {
  const { images } = await imageList(), image = images.find(i => i.id === id)
  check(image, "Foto não encontrada.")
  check(!archived || !image.used, "Esta foto está em uso na loja ou no rascunho. Retire antes de arquivar.")
  await db.$transaction(async tx => { await tx.storeImage.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } }); await record(tx, who, archived ? "Foto arquivada" : "Foto restaurada", image.name) })
}
/** Frees the space. Older published versions that used it show no photo if they are brought back. */
export async function deleteImage(who: By, id: string) {
  await db.$transaction(async tx => { const { count } = await tx.storeImage.deleteMany({ where: { id, archivedAt: { not: null } } }); check(count, "Arquive a foto antes de apagar."); await record(tx, who, "Foto apagada", id) })
}
/** The smallest file at least as wide as asked. */
export async function imageFile(id: string, width: number) {
  const files = await db.storeImageFile.findMany({ where: { imageId: id }, orderBy: { width: "asc" }, select: { width: true } }), chosen = files.find(f => f.width >= width) ?? files.at(-1)
  return chosen ? db.storeImageFile.findUnique({ where: { imageId_width: { imageId: id, width: chosen.width } } }) : null
}
