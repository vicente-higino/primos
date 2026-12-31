import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto"
import { createReadStream, createWriteStream, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { mkdir, open, readdir, rename, rm, stat, statfs } from "node:fs/promises"
import { isAbsolute, join, resolve } from "node:path"
import { Writable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { z } from "zod"
import { encryptedMark, hourlyKept, type OutsideHealth, type OutsideProblem, type OutsideView, type Rehearsal } from "../src/backups.ts"
import { BackupError, backupFolder, backupPath, labels, latestCurrent } from "./backups.ts"
import { dataDirectory } from "./paths.ts"
import { rehearse } from "./rehearsal.ts"
import { readSettingsKey } from "./settings.ts"

/*
 * Encrypted copies in a folder outside this computer: a USB drive, a network share or a synced folder.
 * File: magic, scrypt salt, IV, AES-256-GCM of (settings.key or zeros, then the dump), tag.
 * The settings key travels inside, so the file and its password are enough to recover on a new computer.
 * The destination stays in a local file: restoring a database must not change where copies go.
 */
const magic = Buffer.from(encryptedMark)
const headerSize = magic.length + 16 + 12
const kept = 30
const configFile = join(dataDirectory, "outside.json")
const configShape = z.object({
  folder: z.string(), id: z.string().regex(/^[0-9a-f]{8}$/), salt: z.string(), key: z.string(),
  sent: z.object({ name: z.string(), at: z.string() }).nullable(),
  // Kept across restarts. Files from before these existed have neither.
  failure: z.object({ at: z.string(), problem: z.enum(["missing", "denied", "space", "damaged", "failed"]) }).optional().catch(undefined),
  tested: z.string().optional().catch(undefined),
})
type Config = z.infer<typeof configShape>
let sending = false

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((done, fail) =>
  scrypt(password.normalize("NFC"), salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 }, (error, key) => error ? fail(error) : done(key)))

function config(): Config | null {
  if (!existsSync(configFile)) return null
  try { return configShape.parse(JSON.parse(readFileSync(configFile, "utf8"))) } catch { return null }
}
/** The file is there but cannot be read, as after a disk problem. Copies have stopped, which must show as a failure. */
const damaged = () => existsSync(configFile) && !config()

function saveConfig(value: Config) {
  writeFileSync(configFile + ".part", JSON.stringify(value), { mode: 0o600, flush: true })
  renameSync(configFile + ".part", configFile)
}

export async function encryptCopy(source: string, target: string, key: Buffer, salt: Buffer) {
  const iv = randomBytes(12)
  const header = Buffer.concat([magic, salt, iv])
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(header)
  const settingsKey = readSettingsKey() ?? Buffer.alloc(32)
  await pipeline(async function* () {
    yield header
    yield cipher.update(settingsKey)
    for await (const chunk of createReadStream(source)) yield cipher.update(chunk as Buffer)
    yield cipher.final()
    yield cipher.getAuthTag()
  }, createWriteStream(target, { mode: 0o600, flush: true }))
}

async function readHeader(file: string) {
  const handle = await open(file)
  try {
    const { size } = await handle.stat()
    const header = Buffer.alloc(headerSize), tag = Buffer.alloc(16)
    await handle.read(header, 0, headerSize, 0)
    if (size < headerSize + 32 + 16 || !header.subarray(0, magic.length).equals(magic)) return null
    await handle.read(tag, 0, 16, size - 16)
    return { size, header, tag, salt: header.subarray(magic.length, magic.length + 16), iv: header.subarray(magic.length + 16) }
  } finally { await handle.close() }
}

export const isEncrypted = async (file: string) => await readHeader(file) !== null

/** Writes the dump to target. Its content must not be used before this resolves: only then is the file known to be intact. */
export async function decryptCopy(source: string, target: Writable, secret: string | Buffer) {
  const found = await readHeader(source)
  if (!found) throw new BackupError("Este arquivo não é uma cópia completa do Primos.")
  const key = typeof secret === "string" ? await derive(secret, found.salt) : secret
  const decipher = createDecipheriv("aes-256-gcm", key, found.iv, { authTagLength: 16 }).setAAD(found.header).setAuthTag(found.tag)
  let settingsKey = Buffer.alloc(0)
  try {
    await pipeline(async function* () {
      for await (const chunk of createReadStream(source, { start: headerSize, end: found.size - 17 })) {
        let data = decipher.update(chunk as Buffer)
        if (settingsKey.length < 32) {
          const missing = 32 - settingsKey.length
          settingsKey = Buffer.concat([settingsKey, data.subarray(0, missing)])
          data = data.subarray(missing)
        }
        yield data
      }
      yield decipher.final()
    }, target)
  } catch (error) {
    // GCM cannot tell a wrong password from a changed file.
    if (error instanceof Error && /unable to authenticate/i.test(error.message)) throw new BackupError("Senha incorreta ou arquivo danificado.")
    throw error
  }
  return settingsKey.equals(Buffer.alloc(32)) ? null : settingsKey
}

async function sameDisk(folder: string) {
  try { return (await stat(folder)).dev === (await stat(dataDirectory)).dev } catch { return false }
}

export async function outsideView(): Promise<OutsideView | null> {
  const current = config()
  if (damaged()) return { sentAt: null, failed: true, sameDisk: false }
  return current && { sentAt: current.sent?.at ?? null, failed: !!current.failure, sameDisk: await sameDisk(current.folder) }
}

/** For the health screen: no folder name, and no disk access that a disconnected drive could hold up. */
export function outsideStatus(now: number): OutsideHealth | null {
  const current = config()
  if (damaged()) return { sentAt: null, failed: true, late: false, failedAt: null, problem: "damaged", testedAt: null }
  if (!current) return null
  const newest = latestCurrent()
  const waiting = !!newest && !sending && current.sent?.name !== newest.name
  return { sentAt: current.sent?.at ?? null, failed: !!current.failure, late: waiting && now - Date.parse(newest.createdAt) > 3600_000,
    failedAt: current.failure?.at ?? null, problem: current.failure?.problem ?? null, testedAt: current.tested ?? null }
}

export async function setOutside(input: string, password?: string) {
  const current = config()
  if (!password && !current) throw new BackupError("Escolha uma senha.")
  if (!isAbsolute(input) || !/^(?:[a-z]:[\\/]|\\\\)/i.test(input)) throw new BackupError("Informe o caminho completo, como E:\\Primos.")
  const folder = resolve(input)
  const probe = join(folder, ".primos-" + randomBytes(4).toString("hex"))
  try {
    await mkdir(folder, { recursive: true })
    await (await open(probe, "wx")).close()
    await rm(probe)
  } catch { throw new BackupError("O Primos não conseguiu gravar nesta pasta. Confira se ela está conectada e se o Primos tem permissão.") }
  const secret = password ? { salt: randomBytes(16) } : null
  saveConfig({
    folder, id: current?.id ?? randomBytes(4).toString("hex"), sent: null,
    salt: secret ? secret.salt.toString("hex") : current!.salt,
    key: secret ? (await derive(password!, secret.salt)).toString("hex") : current!.key,
  })
}

/** Stops sending. Copies already in the folder stay there. */
export function removeOutside() {
  rmSync(configFile, { force: true })
}

/** Keeps the newest files, and drops what a power cut left half written. Other computers may share the folder; only this one's files count. */
async function prune(folder: string, prefix: string) {
  const own = (await readdir(folder)).filter(name => name.startsWith(prefix))
  const stamp = (name: string) => /\d{8}-\d{6}/.exec(name.slice(prefix.length))?.[0] ?? ""
  const files = own.filter(name => name.endsWith(".primos")).sort((a, b) => stamp(b).localeCompare(stamp(a)))
  const hourly = (name: string) => name.endsWith(`-${labels.hourly}.primos`)
  const old = [...files.filter(hourly).slice(hourlyKept), ...files.filter(name => !hourly(name)).slice(kept)]
  const results = await Promise.allSettled([...old, ...own.filter(name => name.endsWith(".primos.part"))].map(name => rm(join(folder, name))))
  const stuck = results.find(result => result.status === "rejected")
  if (stuck) throw stuck.reason
}

const said: Record<OutsideProblem, string> = {
  missing: "A pasta de fora não foi encontrada. Conecte a unidade ou confira a rede e toque em Enviar agora.",
  denied: "O Primos não tem permissão para gravar na pasta de fora. Confira se a unidade não está protegida e se a pasta aceita gravação.",
  space: "Falta espaço na pasta de fora. Libere espaço ou use outra unidade e toque em Enviar agora.",
  damaged: "A cópia gravada na pasta de fora não conferiu e foi descartada. Tente de novo. Se repetir, troque a unidade.",
  failed: "Não foi possível gravar na pasta de fora. Confira a unidade e toque em Enviar agora.",
}
const safe = " A cópia neste computador está salva."

const freeOutside = (folder: string) => statfs(folder).then(({ bavail, blocks, bsize }) => bsize && blocks ? bavail * bsize : Infinity, () => Infinity)

/** What went wrong, for a person to act on. The folder is looked at again: a drive pulled out while writing gives other errors. */
async function whyFailed(error: unknown, folder: string): Promise<OutsideProblem> {
  if (!await stat(folder).then(found => found.isDirectory(), () => false)) return "missing"
  const { code = "" } = error as NodeJS.ErrnoException
  return code === "ENOSPC" ? "space" : ["EACCES", "EPERM", "EROFS"].includes(code) ? "denied" : error instanceof BackupError ? "damaged" : "failed"
}

/** Sends the newest copy of this database unless it is already there. The file is read back before it counts as sent. */
export async function sendOutside({ free = freeOutside, written }: { free?: (folder: string) => Promise<number>; /** For tests: after writing and before reading back. */ written?: (part: string) => void } = {}) {
  const current = config()
  const newest = latestCurrent()
  if (!current || !newest || sending || current.sent?.name === newest.name) return
  sending = true
  const prefix = `primos-${current.id}-`
  const target = join(current.folder, prefix + newest.name.replace(/\.dump$/, ".primos")), part = target + ".part"
  try {
    // A missing folder means a disconnected drive. Creating it could write to another disk under the same letter.
    const key = Buffer.from(current.key, "hex")
    // Asked first, so that a full drive is not filled further. Some network folders do not say.
    if (await free(current.folder) < newest.size + 1_000_000) throw Object.assign(new Error("No space outside"), { code: "ENOSPC" })
    await encryptCopy(backupPath(newest.name), part, key, Buffer.from(current.salt, "hex"))
    written?.(part)
    await decryptCopy(part, new Writable({ write(_chunk, _encoding, next) { next() } }), key)
    await rename(part, target)
    // The destination may have changed while this one was being written.
    const latest = config()
    if (latest?.folder === current.folder && latest.key === current.key)
      saveConfig({ ...latest, failure: undefined, sent: { name: newest.name, at: new Date().toISOString() } })
    // The copy arrived. An old one held open, as by the program that syncs the folder, waits for the next time.
    await prune(current.folder, prefix).catch(error => console.error("Outside copies not pruned:", (error as NodeJS.ErrnoException).code ?? ""))
  } catch (error) {
    const problem = await whyFailed(error, current.folder), latest = config()
    // The message of the system names the folder, so only its code is written.
    console.error("Outside copy failed:", problem, (error as NodeJS.ErrnoException).code ?? "")
    await rm(part, { force: true }).catch(() => {})
    if (latest?.folder === current.folder) try { saveConfig({ ...latest, failure: { at: new Date().toISOString(), problem } }) } catch { /* The disk is full here too, which Diagnóstico shows. */ }
    throw new BackupError(said[problem] + safe)
  } finally { sending = false }
}

/**
 * Opens the last file sent with the password a person remembers, as another computer would, and restores it in a rehearsal.
 * The key saved here is never used: it would prove nothing about the password. The plain copy exists only meanwhile.
 */
export async function testOutside(password: string): Promise<Rehearsal["result"]> {
  const current = config()
  if (!current?.sent) throw new BackupError("Nenhuma cópia foi enviada para a pasta de fora.")
  const source = join(current.folder, `primos-${current.id}-` + current.sent.name.replace(/\.dump$/, ".primos")), plain = join(backupFolder, "externa.aberta")
  try {
    if (!await stat(source).then(() => true, () => false)) throw new BackupError(await stat(current.folder).then(() => "A última cópia enviada não está mais na pasta de fora. Toque em Enviar agora depois de salvar uma nova.", () => said.missing))
    await decryptCopy(source, createWriteStream(plain, { mode: 0o600 }), password)
    const result = await rehearse(plain, true), latest = config()
    if (result === "passed" && latest?.sent?.name === current.sent.name) saveConfig({ ...latest, tested: new Date().toISOString() })
    return result
  } catch (error) {
    if (error instanceof BackupError) throw error
    console.error("Outside copy not tested:", (error as NodeJS.ErrnoException).code ?? "")
    throw new BackupError((error as NodeJS.ErrnoException).code === "ENOSPC" ? "Falta espaço neste computador para testar a cópia." : "Não foi possível ler a cópia na pasta de fora. Confira a unidade e tente de novo.")
  } finally { rmSync(plain, { force: true }) }
}

/** Decrypts an uploaded copy in place. Returns the settings key it carries. */
export async function unlockUpload(file: string, password: string) {
  const plain = file + ".aberta"
  try {
    const key = await decryptCopy(file, createWriteStream(plain, { mode: 0o600 }), password)
    renameSync(plain, file)
    return key
  } finally { rmSync(plain, { force: true }) }
}

