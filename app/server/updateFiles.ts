import { createHash } from "node:crypto"
import { mkdir, open, readFile, readdir, rm, writeFile } from "node:fs/promises"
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

/** Without a byte for this long, the connection is given up and asked again. */
const stall = 60_000
/** Between one try and the next. A drop of some seconds must not cost the whole setup, which is many times larger. */
const pauses = process.env.PRIMOS_TEST === "1" ? [50, 50, 50] : [2_000, 5_000, 15_000, 30_000, 60_000]

/** No connection, or one that ended. Whatever arrived is good, and trying again later goes on from there. */
export class Offline extends Error {}

/** Asks for bytes from start on and hands over what arrives. Repeats only what a new try can solve. */
export async function receive(url: string, range: { start: number; end?: number } | null, signal: AbortSignal, take: (chunk: Uint8Array, whole: boolean) => void | Promise<void>) {
  const quiet = new AbortController()
  let timer = setTimeout(() => quiet.abort(), stall)
  try {
    const headers: Record<string, string> = range ? { range: `bytes=${range.start}-${range.end ?? ""}` } : {}
    const response = await fetch(url, { headers, signal: AbortSignal.any([signal, quiet.signal]) }).catch(error => { throw new Offline(String(error)) })
    if (response.status >= 500 || response.status === 429 || response.status === 408) throw new Offline("status " + response.status)
    if (!response.ok || !response.body) throw new Error("status " + response.status)
    const reader = response.body.getReader()
    for (;;) {
      const { done, value } = await reader.read().catch(error => { throw new Offline(String(error)) })
      if (done) return
      clearTimeout(timer)
      timer = setTimeout(() => quiet.abort(), stall)
      await take(value, response.status !== 206)
    }
  } finally { clearTimeout(timer) }
}

/** Repeats while the connection fails. The count starts over whenever something new arrived. */
export async function persist(work: () => Promise<void>, arrived: () => number, signal?: AbortSignal) {
  for (let tries = 0, seen = arrived(); ;) {
    try { return await work() } catch (error) {
      if (!(error instanceof Offline) || signal?.aborted) throw error
      if (arrived() > seen) { tries = 0; seen = arrived() }
      if (tries === pauses.length) throw error
      await new Promise(done => setTimeout(done, pauses[tries++]))
    }
  }
}

const matches = async (file: string, sha256: string) =>
  readFile(file).then(content => createHash("sha256").update(content).digest("hex") === sha256, () => false)

/**
 * Saves each file under its SHA-256. Files already there from an earlier try are kept. Fails on the first piece that is
 * not exactly what the list says.
 */
export async function downloadPieces(url: string, pieces: Piece[], folder: string, progress: (bytes: number) => void) {
  await mkdir(folder, { recursive: true })
  const wanted = new Set(pieces.flatMap(piece => piece.files.map(file => file.sha256)))
  for (const name of await readdir(folder)) if (!wanted.has(name)) await rm(join(folder, name), { recursive: true, force: true })
  const failed = new AbortController(), waiting = pieces.values()
  const work = async () => {
    for (const piece of waiting) {
      failed.signal.throwIfAborted()
      const length = piece.end - piece.start
      if ((await Promise.all(piece.files.map(file => matches(join(folder, file.sha256), file.sha256)))).every(Boolean)) { progress(length); continue }
      const chunks: Uint8Array[] = []
      let received = 0
      // A new try asks only for the rest.
      await persist(async () => {
        if (received === length) return
        // An empty range cannot be asked for. Only empty files have one, and Brotli gives even those a byte.
        await receive(url, { start: piece.start + received, end: piece.end - 1 }, failed.signal, (chunk, whole) => {
          if (whole) throw new Error("pieces are not offered")
          received += chunk.length
          if (received > length) throw new Error("piece is larger than asked")
          chunks.push(chunk)
          progress(chunk.length)
        })
        if (received < length) throw new Offline("piece is incomplete")
      }, () => received, failed.signal)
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

/** The whole setup, going on from what an earlier try left. The caller checks its sum. */
export async function downloadFile(url: string, target: string, size: number, progress: (received: number) => void) {
  // Not opened for appending: Windows does not let such a file be shortened.
  const file = await open(target, "r+").catch(() => open(target, "w+"))
  try {
    let received = (await file.stat()).size
    const restart = async () => { await file.truncate(0); received = 0 }
    if (received > size) await restart()
    progress(received)
    await persist(async () => {
      if (received === size) return
      let first = true
      await receive(url, received ? { start: received } : null, new AbortController().signal, async (chunk, whole) => {
        // A server without pieces sends everything again.
        if (first && whole && received) await restart()
        first = false
        if (received + chunk.length > size) { await restart(); throw new Error("setup is larger than announced") }
        await file.write(chunk, 0, chunk.length, received)
        received += chunk.length
        progress(received)
      })
      if (received < size) throw new Offline("setup is incomplete")
    }, () => received)
    await file.sync()
  } finally { await file.close() }
}
