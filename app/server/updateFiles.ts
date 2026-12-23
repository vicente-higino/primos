import { createHash } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { promisify } from "node:util"
import { brotliDecompress } from "node:zlib"

/*
 * An update that downloads only what changed. Every package carries files.txt, the list of its files with their SHA-256.
 * The published list says where each file lies, compressed, inside one large .bin, so the missing ones are read in pieces.
 * The helper service builds the new version from these and the installed one, and checks every file against the signed list.
 */
export const listName = "files.txt"
export type PackedFile = { path: string; sha256: string; size: number; offset: number; packed: number }
/** Neighbouring files read with one request. */
export type Piece = { start: number; end: number; files: PackedFile[] }

/** One file per line, simple enough for installer/PrimosService.cs to read too. */
export const writeList = (files: PackedFile[]) => files.map(file => `${file.sha256} ${file.size} ${file.offset} ${file.packed} ${file.path}\n`).join("")

export function readList(text: string): PackedFile[] {
  return text.split("\n").filter(Boolean).map(line => {
    const match = /^([0-9a-f]{64}) (\d+) (\d+) (\d+) (.+)$/.exec(line)
    if (!match) throw new Error("Unreadable file list")
    return { sha256: match[1], size: Number(match[2]), offset: Number(match[3]), packed: Number(match[4]), path: match[5] }
  })
}

/** Reading a little too much costs less than another request. */
const gap = 256 * 1024, pieceLimit = 16 * 1024 * 1024

export function missingPieces(offered: PackedFile[], installed: PackedFile[]): Piece[] {
  const seen = new Set(installed.map(file => file.sha256)), pieces: Piece[] = []
  for (const file of offered.toSorted((a, b) => a.offset - b.offset)) {
    if (seen.has(file.sha256)) continue
    seen.add(file.sha256)
    const last = pieces.at(-1), end = file.offset + file.packed
    if (last && file.offset - last.end <= gap && end - last.start <= pieceLimit) { last.end = end; last.files.push(file) }
    else pieces.push({ start: file.offset, end, files: [file] })
  }
  return pieces
}

export const piecesSize = (pieces: Piece[]) => pieces.reduce((sum, piece) => sum + piece.end - piece.start, 0)

/** Saves each file under its SHA-256. Fails on the first piece that is not exactly what the list says. */
export async function downloadPieces(url: string, pieces: Piece[], folder: string, progress: (bytes: number) => void) {
  await mkdir(folder, { recursive: true })
  const failed = new AbortController(), waiting = pieces.values()
  const work = async () => {
    for (const piece of waiting) {
      // An empty range cannot be asked for. Only empty files have one, and Brotli gives even those a byte.
      const response = await fetch(url, { headers: { range: `bytes=${piece.start}-${piece.end - 1}` }, signal: AbortSignal.any([failed.signal, AbortSignal.timeout(15 * 60_000)]) })
      if (response.status !== 206 || !response.body) throw new Error("piece " + response.status)
      const chunks: Uint8Array[] = []
      let received = 0
      for await (const chunk of response.body) {
        received += chunk.length
        if (received > piece.end - piece.start) throw new Error("piece is larger than asked")
        chunks.push(chunk)
        progress(chunk.length)
      }
      const bytes = Buffer.concat(chunks)
      for (const file of piece.files) {
        const start = file.offset - piece.start
        const content = await promisify(brotliDecompress)(bytes.subarray(start, start + file.packed), { maxOutputLength: Math.max(1, file.size) })
        if (createHash("sha256").update(content).digest("hex") !== file.sha256) throw new Error("file does not match: " + file.path)
        await writeFile(join(folder, file.sha256), content)
      }
    }
  }
  try { await Promise.all([work(), work(), work(), work()]) } catch (error) { failed.abort(); throw error }
}
