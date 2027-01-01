import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { connectionSettings, settingField, settingGroups, settingNames, type SettingChanges, type SettingName, type SettingsView } from "../src/settings.ts"
import type { Prisma } from "../generated/prisma/client.ts"
import { db } from "./db.ts"
import { dataDirectory } from "./paths.ts"

/*
 * Integration settings live in PostgreSQL, encrypted with a key file that stays on this computer.
 * Database dumps therefore carry no usable credentials. Restoring one elsewhere needs the key file
 * or the values entered again.
 */
const keyFile = join(dataDirectory, "settings.key")

function readKey() {
  const key = readFileSync(keyFile)
  if (key.length !== 32) throw new Error("settings.key is damaged. Restore it, or delete it and enter the settings again.")
  return key
}

function createKey() {
  mkdirSync(dirname(keyFile), { recursive: true })
  try { writeFileSync(keyFile, randomBytes(32), { flag: "wx", mode: 0o600, flush: true }) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error }
  return readKey()
}

export const readSettingsKey = () => existsSync(keyFile) ? readKey() : null

// The name is authenticated too, so a value copied to another setting does not decrypt.
function seal(name: string, text: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", createKey(), iv).setAAD(Buffer.from(name))
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")
}

function open(name: string, sealed: string, key: () => Buffer = readKey) {
  try {
    const bytes = Buffer.from(sealed, "base64")
    const decipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12), { authTagLength: 16 })
      .setAAD(Buffer.from(name)).setAuthTag(bytes.subarray(12, 28))
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8")
  } catch {
    return undefined
  }
}

/** For a secret kept outside the settings. `about` says what it belongs to, and it opens for nothing else. */
export const sealSecret = (about: string, text: string) => seal("secret:" + about, text)
export const openSecret = (about: string, sealed: string) => open("secret:" + about, sealed)

/** Values restored from another computer were sealed with its key. Seals them again with this computer's own. */
export async function adoptSettings(tx: Prisma.TransactionClient, key: Buffer) {
  for (const { name, value } of await tx.setting.findMany()) {
    const text = value === null ? undefined : open(name, value, () => key)
    if (text !== undefined) await tx.setting.update({ where: { name }, data: { value: seal(name as SettingName, text) } })
  }
}

/**
 * After a restore: this computer's own values win over the copy's, which only fill what is missing here. The connection
 * settings are never filled in, or a copy opened on a second computer would move the domain to it.
 */
export async function keepSettings(tx: Prisma.TransactionClient, own: { name: string; value: string | null; updatedAt: Date }[]) {
  await tx.setting.deleteMany({ where: { name: { in: [...connectionSettings] } } })
  const usable = own.filter(({ name, value }) => connectionSettings.includes(name as SettingName) || (value !== null && open(name, value) !== undefined))
  await tx.setting.deleteMany({ where: { name: { in: usable.map(row => row.name) } } })
  await tx.setting.createMany({ data: usable })
  // Emptied or unreadable here: keep the row only when the copy has none.
  await tx.setting.createMany({ data: own, skipDuplicates: true })
}

const target = (name: SettingName) =>
  settingGroups.find(group => group.fields.includes(name))!.title + " · " + settingField(name).label

/*
 * Installations from before this screen kept the Google settings in app/.env. Copy them once.
 * After that the saved row decides, even when it was emptied. Test databases never import.
 */
async function importEnvironment() {
  if (process.env.PRIMOS_TEST === "1") return
  for (const name of ["GOOGLE_MAPS_API_KEY", "GOOGLE_GEOCODER_DAILY_LIMIT"] as const) {
    const value = process.env[name]?.trim()
    if (!value || !settingField(name).pattern.test(value)) continue
    await db.$transaction(async tx => {
      const added = await tx.setting.createMany({ data: [{ name, value: seal(name, value) }], skipDuplicates: true })
      if (added.count) await tx.managementEvent.create({ data: {
        actor: "Servidor", action: "Configuração importada", target: target(name), detail: "app/.env" } })
    })
  }
}
let imported: Promise<void> | undefined
async function rows() {
  imported ??= importEnvironment().catch(error => { imported = undefined; throw error })
  await imported
  return db.setting.findMany()
}

/**
 * Saved values by name. Read on use, so a change applies without a restart. An unreadable value
 * comes back empty instead of missing, so its feature stops rather than using the default.
 */
export async function settingValues(): Promise<Partial<Record<SettingName, string>>> {
  return Object.fromEntries((await rows()).flatMap(({ name, value }) =>
    value === null ? [] : [[name, open(name, value) ?? ""]]))
}

/** Saved, but this computer cannot read it, as with a damaged settings.key. Not the same as switched off. */
export async function unreadable(name: SettingName) {
  const row = (await rows()).find(each => each.name === name)
  return !!row && row.value !== null && open(name, row.value) === undefined
}

// The package's launcher sets the data folder.
const installed = !!process.env.PRIMOS_HOME
export const availableSettings = (demo: boolean) => settingGroups.filter(group => (demo || !group.demo) && (installed || !group.installed)).flatMap(group => group.fields)

/** What Gestão shows. Secrets are reported as saved or not, never returned. */
export async function settingStates(demo: boolean): Promise<SettingsView["fields"]> {
  const saved = new Map((await rows()).map(row => [row.name, row]))
  return Object.fromEntries(availableSettings(demo).map(name => {
    const row = saved.get(name)
    if (!row || row.value === null) return [name, { state: "empty" }]
    const value = open(name, row.value)
    const updatedAt = row.updatedAt.toISOString()
    if (value === undefined) return [name, { state: "unreadable", updatedAt }]
    return [name, { state: "saved", updatedAt, ...(settingField(name).secret ? {} : { value }) }]
  }))
}

export async function saveSettings(changes: SettingChanges, by: { actor: string; deviceId?: string }) {
  await rows()
  await db.$transaction(async tx => {
    for (const name of settingNames) {
      const text = changes[name]
      if (text === undefined) continue
      const value = text === null ? null : seal(name, text)
      await tx.setting.upsert({ where: { name }, create: { name, value }, update: { value } })
      // Never record the value itself.
      await tx.managementEvent.create({ data: { ...by, target: target(name), detail: "",
        action: value === null ? "Configuração removida" : "Configuração salva" } })
    }
  })
}
