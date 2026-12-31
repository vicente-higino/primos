import { execFile } from "node:child_process"
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto"
import { createReadStream, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { mkdir, readdir, rename, rm, statfs, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { brotliDecompress } from "node:zlib"
import { z } from "zod"
import { newer, updateCauses, type InstallStep, type UpdateActivity, type UpdateCause, type UpdateResult, type UpdateView } from "../src/updates.ts"
import { BackupError } from "./backups.ts"
import { db } from "./db.ts"
import { appDirectory, dataDirectory, programsDirectory, version } from "./paths.ts"
import { exclusive } from "./restore.ts"
import { downloadFile, downloadPieces, listName, missingPieces, Offline, piecesSize, readList, type Piece } from "./updateFiles.ts"

/*
 * Updates published as GitHub release files: latest.json, its signature latest.sig, the setup program and, for updates that
 * download only what changed, a list of files and the files themselves. Whatever goes wrong with those, the setup is next.
 * This process only downloads. The helper service (installer/PrimosService.cs) checks the signature again on its own
 * copy, installs with the system account and returns to the previous version if the new one does not answer.
 * Nothing about the restaurant is sent.
 *
 * How it ended is read from two files, since the server ends in the middle: the helper's own, beside the programs, and the
 * attempt noted here, for what goes wrong before the helper takes over.
 */
const source = process.env.PRIMOS_UPDATE_URL ?? "https://github.com/vicente-higino/primos/releases/latest/download/"
const service = process.env.PRIMOS_SERVICE ?? ""
const folder = join(dataDirectory, "updates")
const sizeLimit = 1_000_000_000

export class UpdateError extends Error {}
/** An update that ended here, before the helper changed anything. */
class Failure extends Error {
  readonly cause: UpdateCause
  constructor(cause: UpdateCause, message: string) { super(message); this.cause = cause }
}
function causeOf(error: unknown): UpdateCause {
  if (error instanceof Failure) return error.cause
  const code = (error as NodeJS.ErrnoException | null)?.code ?? ""
  return error instanceof Offline ? "internet" : code === "ENOSPC" ? "space" : ["EBUSY", "EPERM", "EACCES"].includes(code) ? "locked" : /^status \d/.test((error as Error)?.message) ? "published" : "other"
}

const releaseShape = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/), file: z.string().regex(/^\w+-Setup-[\d.]+\.exe$/),
  size: z.number().int().positive().max(sizeLimit), sha256: z.string().regex(/^[0-9a-f]{64}$/), notes: z.string().max(5000),
  changes: z.object({ index: z.string().regex(/^\w+-Files-[\d.]+\.idx$/), pack: z.string().regex(/^\w+-Files-[\d.]+\.bin$/), indexSha256: z.string().regex(/^[0-9a-f]{64}$/) }).optional(),
})
export type Release = z.infer<typeof releaseShape>
/** Versions up to 0.9.41 wrote only the first four. */
const resultShape = z.object({ from: z.string(), to: z.string(), at: z.string(), problem: z.string(),
  outcome: z.enum(["updated", "returned", "failed", "closed"]).optional(), cause: z.enum(["", ...updateCauses]).catch("other").optional(), kept: z.boolean().default(false) })
  .transform((result): UpdateResult => ({ ...result,
    outcome: result.outcome ?? (!result.problem ? "updated" : /voltou/.test(result.problem) ? "returned" : "failed"),
    cause: result.cause ?? (!result.problem ? "" : /voltou/.test(result.problem) ? "start" : "other") }))
const attemptShape = z.object({ at: z.string(), to: z.string(), from: z.string(), state: z.enum(["downloading", "waiting", "installing", "ended"]),
  cause: z.enum(["", ...updateCauses]).catch("other"), problem: z.string(), /** A version that already returned here. */ returned: z.string() })
type Attempt = z.infer<typeof attemptShape>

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
type Changes = { list: Buffer; pieces: Piece[]; size: number }
let found: { release: Release; manifest: Buffer; signature: string; changes?: Changes } | undefined
let checkedAt: number | undefined
let phase: UpdateView["phase"] = "idle"
let percent = 0
let activity: UpdateActivity | null = null
/** This server started before the helper that changed the version was done: the result is still to come. */
let settling = !!service
/** Set while the download waits for somebody to let Primos close. */
let letGo: (() => void) | undefined

async function small(name: string, limit = 20_000) {
  const response = await fetch(source + name, { signal: AbortSignal.timeout(15_000), cache: "no-store" })
  if (!response.ok) throw new Error(name + " " + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length > limit) throw new Error(name + " is too large")
  return bytes
}

/** What this copy would have to download, or nothing when only the setup will do. */
async function findChanges({ changes, size, version: offered }: Release): Promise<Changes | undefined> {
  const installed = join(appDirectory, "..", listName)
  if (!changes || !newer(offered, version) || !existsSync(installed)) return
  try {
    const list = await promisify(brotliDecompress)(await small(changes.index, 10_000_000), { maxOutputLength: 50_000_000 })
    if (createHash("sha256").update(list).digest("hex") !== changes.indexSha256) throw new Error("the file list does not match")
    const pieces = missingPieces(readList(list.toString("utf8")), readList(readFileSync(installed, "utf8")))
    if (piecesSize(pieces) < size) return { list, pieces, size: piecesSize(pieces) }
  } catch (error) { console.error("Update by changed files is not available:", error instanceof Error ? error.message : error) }
}

export async function checkUpdates() {
  if (!key) throw new UpdateError("Este Primos não recebe atualizações.")
  if (phase !== "idle") return
  try {
    const [manifest, signature] = await Promise.all([small("latest.json"), small("latest.sig")])
    const release = openRelease(manifest, signature.toString("utf8"), key)
    found = { release, manifest, signature: signature.toString("utf8"), changes: await findChanges(release) }
    checkedAt = Date.now()
  } catch (error) {
    if (error instanceof UpdateError) throw error
    throw new UpdateError("Não foi possível procurar atualizações. Confira a internet.")
  }
}

const resultFile = join(programsDirectory, "update-result.json"), progressFile = join(programsDirectory, "update-progress.txt")
const attemptFile = join(dataDirectory, "update-attempt.json")

function helperResult(): UpdateResult | null {
  try { return resultShape.parse(JSON.parse(readFileSync(resultFile, "utf8"))) } catch { return null }
}
function lastAttempt(): Attempt | null {
  try { return attemptShape.parse(JSON.parse(readFileSync(attemptFile, "utf8"))) } catch { return null }
}
/** The helper counts in whole seconds. */
const second = (at: string) => Math.floor(Date.parse(at) / 1000)

function returnedVersion() {
  const helper = helperResult()
  return helper?.outcome === "returned" ? helper.to : lastAttempt()?.returned ?? ""
}

/** Survives a restart and a power cut, so the next start can tell what happened. */
function note(to: string, state: Attempt["state"], cause: Attempt["cause"] = "", problem = "") {
  const attempt: Attempt = { at: new Date().toISOString(), to, from: version, state, cause, problem, returned: returnedVersion() }
  try {
    writeFileSync(attemptFile + ".new", JSON.stringify(attempt), { flush: true })
    renameSync(attemptFile + ".new", attemptFile)
  } catch (error) { console.error("Update attempt not recorded:", error instanceof Error ? error.message : error) }
}

/** Whichever is newer. An attempt that nobody is working on and never ended was cut off. */
export function latestResult(helper: UpdateResult | null, attempt: Attempt | null, working: boolean): UpdateResult | null {
  if (!attempt || working || attempt.state === "waiting" || (helper && second(helper.at) >= second(attempt.at))) return helper
  const { at, to, from, state, cause, problem } = attempt
  return { at, to, from, outcome: "failed", kept: false, cause: state === "ended" ? cause : "interrupted", problem: state === "ended" ? problem : "Interrompida: " + state }
}

function installStep(): { step: InstallStep; percent: number } {
  const [step, share] = (() => { try { return readFileSync(progressFile, "utf8").split(" ") } catch { return [] } })()
  return step === "assembling" ? { step, percent: Number(share) || 0 } : { step: step === "switching" ? step : "checking", percent: 0 }
}

export function updateView(local: boolean): UpdateView {
  const release = found?.release, shown = phase === "idle" && settling ? "installing" : phase
  const installing = shown === "installing" ? installStep() : null
  return {
    version, ready: local && !!service && !!key, phase: shown, step: installing?.step ?? null, percent: installing?.percent ?? percent,
    activity: phase === "waiting" ? activity : null, last: latestResult(helperResult(), lastAttempt(), shown !== "idle"),
    checkedAt: checkedAt ? new Date(checkedAt).toISOString() : null,
    available: release && newer(release.version, version)
      ? { version: release.version, notes: release.notes, size: found?.changes?.size ?? release.size, returned: returnedVersion() === release.version } : null,
  }
}

/** Leaves only what this release can still use from an earlier try. */
async function keepOnly(names: string[]) {
  await mkdir(folder, { recursive: true })
  for (const name of await readdir(folder)) if (!names.includes(name)) await rm(join(folder, name), { recursive: true, force: true })
}

async function downloadChanges(release: Release, { list, pieces, size }: Changes) {
  await keepOnly(["files"])
  let received = 0
  await downloadPieces(source + release.changes!.pack, pieces, join(folder, "files"), bytes => { percent = Math.min(100, Math.floor((received += bytes) / size * 100)) })
  await writeFile(join(folder, listName), list, { flush: true })
}

async function downloadSetup(release: Release) {
  const target = join(folder, release.file), part = target + ".part"
  await keepOnly([release.file + ".part"])
  await downloadFile(source + release.file, part, release.size, received => { percent = Math.min(100, Math.floor(received / release.size * 100)) })
  const hash = createHash("sha256")
  await pipeline(createReadStream(part), hash)
  if (hash.digest("hex") !== release.sha256) throw new Failure("damaged", "O arquivo baixado não confere.")
  await rename(part, target)
}

const windowsTool = (args: string[]) => promisify(execFile)(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "sc.exe"), args, { windowsHide: true })
/** Windows answers with a number for each state, the same in every language. 1 is stopped. */
async function helperWorks() {
  if (!service) return false
  return windowsTool(["query", service + "Updater"]).then(({ stdout }) => { const state = /:\s+([1-7])\s\s/.exec(stdout)?.[1]; return !!state && state !== "1" }, () => false)
}

async function readActivity(): Promise<UpdateActivity> {
  const now = new Date()
  const [orders, machines, online] = await Promise.all([
    // Booked for later: nobody is working on it yet.
    db.order.count({ where: { canceledAt: null, status: { not: "completed" }, OR: [{ heldUntil: null }, { heldUntil: { lte: now } }] } }),
    db.machineCharge.count({ where: { state: { in: ["creating", "waiting", "check"] } } }),
    db.onlineOrder.count({ where: { state: "paying" } }),
  ])
  return { orders, charges: machines + online }
}

/** The download may end in the middle of the rush, long after somebody asked for it. Then a person says when. */
async function untilLetGo(to: string) {
  // Not known counts as something in progress: waiting for a tap interrupts nobody.
  activity = await readActivity().catch(() => null)
  if (activity && !activity.orders && !activity.charges) return
  phase = "waiting"
  note(to, "waiting")
  const timer = setInterval(() => void readActivity().then(now => { activity = now }, () => {}), 5000).unref()
  await new Promise<void>(done => { letGo = done })
  clearInterval(timer)
  letGo = undefined
}

/** A copy, a restore or a rehearsal in progress ends first, and none begins until the helper closes this server. */
async function alone<T>(work: () => Promise<T>) {
  for (const limit = Date.now() + 60 * 60_000; ; await new Promise(done => setTimeout(done, 2000)))
    try { return await exclusive(work) } catch (error) { if (!(error instanceof BackupError) || Date.now() > limit) throw error }
}

/** Hands the download to the helper. Returns only when it refused or could not finish, with what it reported. */
async function install({ release, manifest, signature }: NonNullable<typeof found>) {
  await untilLetGo(release.version)
  phase = "installing"
  return alone(async () => {
    const before = JSON.stringify(helperResult())
    await writeFile(join(folder, "latest.json"), manifest)
    await writeFile(join(folder, "latest.sig"), signature)
    note(release.version, "installing")
    // The helper stops this server, so a normal update never gets past the wait below.
    try { await windowsTool(["start", service + "Updater"]) }
    catch { throw await helperWorks() ? new Failure("busy", "O instalador já estava trabalhando.") : new Failure("setup", "Não foi possível iniciar a instalação.") }
    for (let idle = 0; idle < 5; idle = await helperWorks() ? 0 : idle + 1) {
      await new Promise(done => setTimeout(done, 1000).unref())
      const result = helperResult()
      if (JSON.stringify(result) !== before) return result!
    }
    throw new Failure("interrupted", "O instalador parou sem responder.")
  })
}

/**
 * The download shares the disk with the database, which stops when nothing is left. Downloaded files are kept twice for a
 * moment, and the database is copied before the change and once more to go back. Looked at before Primos closes.
 */
async function roomFor(bytes: number) {
  const disk = await statfs(dataDirectory).catch(() => null)
  const [data] = await db.$queryRaw<{ size: number }[]>`SELECT pg_database_size(current_database())::float8 AS size`.catch(() => [{ size: 0 }])
  const missing = disk ? bytes * 3 + data.size * 2 + 2 * 1024 ** 3 - disk.bavail * disk.bsize : 0
  if (missing > 0) throw new Failure("space", `Falta espaço no disco para atualizar. Libere pelo menos ${Math.ceil(missing / 1024 ** 3)} GB.`)
}

async function update(offered: NonNullable<typeof found>) {
  const { release, changes } = offered
  await roomFor(changes?.size ?? release.size)
  if (changes) {
    const ready = await downloadChanges(release, changes).then(() => true, error => {
      // The whole setup would need even more of what is missing.
      if (["internet", "space"].includes(causeOf(error))) throw error
      console.error("Downloading only the changes failed:", error instanceof Error ? error.message : error)
      return false
    })
    if (ready) {
      const refused = await install(offered)
      console.error("Installing only the changes failed:", refused.problem)
      // An installed file that was changed, for example, leaves the setup. The rest would fail again.
      if (refused.outcome !== "failed" || !["damaged", "locked", "other"].includes(refused.cause)) return
    }
    phase = "downloading"
    percent = 0
    note(release.version, "downloading")
  }
  await roomFor(release.size)
  await downloadSetup(release)
  await install(offered)
}

/** Starts the download and returns at once. The view reports its progress. again: a version that already returned here. */
export async function startUpdate(wanted: string, again = false) {
  if (!service || !key) throw new UpdateError("Atualize pelo Primos instalado no Windows.")
  if (await helperWorks() || settling || phase !== "idle") throw new UpdateError("Uma atualização já está em andamento.")
  if (!found || found.release.version !== wanted || !newer(wanted, version)) throw new UpdateError("Procure atualizações novamente.")
  if (!again && returnedVersion() === wanted) throw new UpdateError(`A versão ${wanted} já voltou uma vez neste computador. Confirme para tentar de novo.`)
  phase = "downloading"
  percent = 0
  note(wanted, "downloading")
  let keep = false
  void update(found).catch(error => {
    const cause = causeOf(error)
    console.error("Update failed:", error instanceof Error ? error.message : error)
    keep = cause === "internet"
    note(wanted, "ended", cause, cause === "internet" ? "O download falhou." : error instanceof Failure ? error.message : "A atualização falhou. " + (error instanceof Error ? error.message : ""))
  }).finally(async () => {
    // Before a new try is allowed, or this could remove what that one downloads.
    await dropDownload(keep).catch(() => {})
    phase = "idle"
  })
}

/** Somebody saw what is in progress and chose to go on. */
export function installNow() {
  if (!letGo) throw new UpdateError("A atualização não está esperando.")
  letGo()
}

/** Without the signed description the helper installs nothing, so a partial download may stay for the next try. */
async function dropDownload(partial: boolean) {
  if (!partial) return rm(folder, { recursive: true, force: true })
  for (const name of ["latest.json", "latest.sig", listName]) await rm(join(folder, name), { force: true })
}

/** An update ends with this server closed, so whoever starts next removes what it downloaded. */
export async function clearDownload() {
  // Nobody starts another one until the old files are gone, or this would remove the new ones.
  try {
    while (await helperWorks()) await new Promise(done => setTimeout(done, 1000).unref())
    await dropOld()
  } finally { settling = false }
}

async function dropOld() {
  if (phase !== "idle" || !existsSync(folder)) return
  const attempt = lastAttempt(), last = latestResult(helperResult(), attempt, false)
  await dropDownload(attempt?.from === version && (attempt.state === "waiting" || last?.cause === "internet" || last?.cause === "interrupted"))
}
