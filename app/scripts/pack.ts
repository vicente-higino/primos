// Lists every file of a built package in its files.txt and writes them, each compressed on its own, into one
// <base>.bin that an installed Primos reads in pieces. <base>.idx is the list, compressed. See server/updateFiles.ts.
import { createHash } from "node:crypto"
import { once } from "node:events"
import { createWriteStream, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { promisify } from "node:util"
import { brotliCompress, constants } from "node:zlib"
import { listName, writeList, type PackedFile } from "../server/updateFiles.ts"

const compress = promisify(brotliCompress)

/** The files of a built package that its list names. */
export function packageFiles(folder: string) {
  const names: string[] = []
  // By stat, not by directory entry: the test packages link to shared folders.
  const walk = (inside: string) => {
    for (const name of readdirSync(join(folder, inside))) {
      const path = inside ? inside + "/" + name : name
      if (statSync(join(folder, path)).isDirectory()) walk(path)
      // The setup leaves Primos.cmd out too.
      else if (path !== listName && path !== "Primos.cmd") names.push(path)
    }
  }
  walk("")
  return names
}

export async function packFiles(folder: string, base: string, quality = 9) {
  const names = packageFiles(folder)
  const packed = new Map<string, { offset: number; packed: number }>(), files: PackedFile[] = []
  const output = createWriteStream(base + ".bin")
  let end = 0
  for (let at = 0; at < names.length; at += 64) {
    const group = await Promise.all(names.slice(at, at + 64).map(async path => {
      const bytes = readFileSync(join(folder, path)), sha256 = createHash("sha256").update(bytes).digest("hex")
      const data = packed.has(sha256) ? null : await compress(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } })
      return { path, sha256, size: bytes.length, data }
    }))
    for (const { path, sha256, size, data } of group) {
      let place = packed.get(sha256)
      if (!place) {
        packed.set(sha256, place = { offset: end, packed: data!.length })
        end += data!.length
        if (!output.write(data!)) await once(output, "drain")
      }
      files.push({ path, sha256, size, ...place })
    }
  }
  output.end()
  await once(output, "finish")
  const list = writeList(files)
  writeFileSync(join(folder, listName), list)
  writeFileSync(base + ".idx", await compress(list))
}
