// Signs a built setup: writes latest.json and latest.sig beside it, ready to publish with the setup file. The -Files- pair
// that scripts/package.ts leaves beside the setup is signed with it, for updates that download only what changed.
// Usage: node scripts/release.ts <Primos-Setup-x.y.z.exe> [notes file]. RELEASE_KEY holds the private key (PEM),
// or data/release-key.pem is used.
import { createHash, sign } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { brotliDecompressSync } from "node:zlib"
import { openRelease, readReleaseKey } from "../server/releaseFile.ts"
import { appDirectory, dataDirectory } from "../server/paths.ts"

const [setup, notes] = process.argv.slice(2)
if (!setup) throw new Error("Informe o arquivo de instalação.")
const bytes = readFileSync(resolve(setup))
const sum = (data: Buffer) => createHash("sha256").update(data).digest("hex")
const base = basename(setup, ".exe").replace("-Setup-", "-Files-"), index = base + ".idx", pack = base + ".bin"
const [indexFile, packFile] = [index, pack].map(name => join(dirname(setup), name))
const release = {
  version: /-Setup-(\d+\.\d+\.\d+)\.exe$/.exec(setup)?.[1], file: basename(setup), size: bytes.length,
  sha256: sum(bytes), notes: notes ? readFileSync(notes, "utf8").trim() : "",
  // The sum is of the list as text. Last, because installed helpers take the first "file" and "sha256" they find.
  ...existsSync(indexFile) && existsSync(packFile) && { changes: { index, pack, indexSha256: sum(brotliDecompressSync(readFileSync(indexFile))) } },
}
const manifest = Buffer.from(JSON.stringify(release, null, 2))
const signature = sign("sha256", manifest, process.env.RELEASE_KEY ?? readFileSync(join(dataDirectory, "release-key.pem"), "utf8")).toString("base64")
// A wrong key must fail here, not on the restaurant PC.
const key = readReleaseKey(process.env.PRIMOS_RELEASE_KEY ?? join(appDirectory, "installer", "release-key.xml"))
if (!key) throw new Error("Falta installer/release-key.xml. Rode npm run release:key uma vez.")
openRelease(manifest, signature, key)
writeFileSync(join(dirname(setup), "latest.json"), manifest)
writeFileSync(join(dirname(setup), "latest.sig"), signature)
console.log("Versão assinada: " + release.version)
