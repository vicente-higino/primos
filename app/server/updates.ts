import { execFile } from "node:child_process"
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto"
import { createWriteStream, existsSync, readFileSync } from "node:fs"
import { mkdir, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { ReadableStream } from "node:stream/web"
import { promisify } from "node:util"
import { z } from "zod"
import { newer, type UpdateResult, type UpdateView } from "../src/updates.ts"
import { appDirectory, dataDirectory, version } from "./paths.ts"

/*
 * Updates published as GitHub release files: latest.json, its signature latest.sig and the setup program.
 * This process only downloads. The helper service (installer/PrimosService.cs) checks the signature again on its own
 * copy, installs with the system account and returns to the previous version if the new one does not answer.
 * Nothing about the restaurant is sent.
 */
const source = process.env.PRIMOS_UPDATE_URL ?? "https://github.com/vicente-higino/primos/releases/latest/download/"
const service = process.env.PRIMOS_SERVICE ?? ""
const folder = join(dataDirectory, "updates")
const sizeLimit = 1_000_000_000

export class UpdateError extends Error {}

const releaseShape = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/), file: z.string().regex(/^\w+-Setup-[\d.]+\.exe$/),
  size: z.number().int().positive().max(sizeLimit), sha256: z.string().regex(/^[0-9a-f]{64}$/), notes: z.string().max(5000),
})
export type Release = z.infer<typeof releaseShape>
const resultShape = z.object({ from: z.string(), to: z.string(), at: z.string(), problem: z.string() })

/** The public half of the release key. The package keeps it beside the app; without it there are no updates. */
export function readReleaseKey(file: string): KeyObject | null {
  if (!existsSync(file)) return null
  const xml = readFileSync(file, "utf8")
  const part = (name: string) => Buffer.from(new RegExp(`<${name}>([^<]+)</${name}>`).exec(xml)?.[1] ?? "", "base64").toString("base64url")
  return createPublicKey({ key: { kty: "RSA", n: part("Modulus"), e: part("Exponent") }, format: "jwk" })
}

export function openRelease(manifest: Buffer, signature: string, key: KeyObject): Release {
  if (!verify("sha256", manifest, key, Buffer.from(signature.trim(), "base64"))) throw new UpdateError("A versão publicada não tem uma assinatura válida.")
  return releaseShape.parse(JSON.parse(manifest.toString("utf8")))
}

const key = readReleaseKey(join(appDirectory, "..", "release-key.xml"))
let found: { release: Release; manifest: Buffer; signature: string } | undefined
let checkedAt: number | undefined
let phase: UpdateView["phase"] = "idle"
let percent = 0
let problem = ""

async function small(name: string) {
  const response = await fetch(source + name, { signal: AbortSignal.timeout(15_000), cache: "no-store" })
  if (!response.ok) throw new Error(name + " " + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length > 20_000) throw new Error(name + " is too large")
  return bytes
}

export async function checkUpdates() {
  if (!key) throw new UpdateError("Este Primos não recebe atualizações.")
  if (phase !== "idle") return
  try {
    const [manifest, signature] = await Promise.all([small("latest.json"), small("latest.sig")])
    found = { release: openRelease(manifest, signature.toString("utf8"), key), manifest, signature: signature.toString("utf8") }
    checkedAt = Date.now()
  } catch (error) {
    if (error instanceof UpdateError) throw error
    throw new UpdateError("Não foi possível procurar atualizações. Confira a internet.")
  }
}

function lastResult(): UpdateResult | null {
  // versions/<version>/app → the folder that stays the same across updates.
  try { return resultShape.parse(JSON.parse(readFileSync(join(appDirectory, "..", "..", "..", "update-result.json"), "utf8"))) }
  catch { return null }
}

export function updateView(local: boolean): UpdateView {
  const release = found?.release
  return {
    version, ready: local && !!service && !!key, phase, percent, problem, last: lastResult(),
    checkedAt: checkedAt ? new Date(checkedAt).toISOString() : null,
    available: release && newer(release.version, version) ? { version: release.version, notes: release.notes, size: release.size } : null,
  }
}

async function install({ release, manifest, signature }: NonNullable<typeof found>) {
  await rm(folder, { recursive: true, force: true })
  await mkdir(folder, { recursive: true })
  const response = await fetch(source + release.file, { signal: AbortSignal.timeout(60 * 60_000) })
  if (!response.ok || !response.body) throw new Error("setup " + response.status)
  const hash = createHash("sha256")
  let received = 0
  const target = join(folder, release.file)
  await pipeline(Readable.fromWeb(response.body as ReadableStream), new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length
      hash.update(chunk)
      percent = Math.min(100, Math.floor(received / release.size * 100))
      done(received > release.size ? new Error("setup is larger than announced") : null, chunk)
    },
  }), createWriteStream(target + ".part", { flush: true }))
  if (hash.digest("hex") !== release.sha256) throw new UpdateError("O arquivo baixado não confere. Tente novamente.")
  await rename(target + ".part", target)
  await writeFile(join(folder, "latest.json"), manifest)
  await writeFile(join(folder, "latest.sig"), signature)
  phase = "installing"
  // From here the helper stops this server, so a normal update never returns to this line's caller.
  await promisify(execFile)(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "sc.exe"), ["start", service + "Updater"], { windowsHide: true })
}

/** Starts the download and returns at once. The view reports its progress. */
export function startUpdate(wanted: string) {
  if (!service || !key) throw new UpdateError("Atualize pelo Primos instalado no Windows.")
  if (phase !== "idle") throw new UpdateError("Uma atualização já está em andamento.")
  if (!found || found.release.version !== wanted || !newer(wanted, version)) throw new UpdateError("Procure atualizações novamente.")
  phase = "downloading"
  percent = 0
  problem = ""
  const before = lastResult()?.at
  void install(found).then(async () => {
    // Still here means the helper refused or could not finish. It says why in its result.
    for (const limit = Date.now() + 15 * 60_000; Date.now() < limit && lastResult()?.at === before;) await new Promise(done => setTimeout(done, 1000).unref())
    problem = lastResult()?.at === before ? "A atualização não terminou." : lastResult()!.problem
  }).catch(async error => {
    console.error("Update failed:", error instanceof Error ? error.message : error)
    problem = error instanceof UpdateError ? error.message : phase === "installing" ? "Não foi possível iniciar a instalação." : "O download falhou. Confira a internet e tente novamente."
  }).finally(async () => {
    phase = "idle"
    await rm(folder, { recursive: true, force: true }).catch(() => {})
  })
}
