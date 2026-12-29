import { z } from "zod"
import { importParts, partNames, type ImportPart, type PartChanges, type PartsPreview } from "../src/backups.ts"
import { phoneKey, profileIssue, type Address } from "../src/customers.ts"
import { normalize } from "../src/search.ts"
import { packingStation } from "../src/stations.ts"
import { units } from "../src/stock.ts"
import type { Prisma } from "../generated/prisma/client.ts"
import { importAreas } from "./areas.ts"
import { BackupError, backupPath, createBackup, inspectBackup, labels } from "./backups.ts"
import { readCopy, type CopyData } from "./copyData.ts"
import { stored } from "./customers.ts"
import { db } from "./db.ts"
import { DeliveryError } from "./delivery.ts"
import { source, station } from "./http/common.ts"
import { ordersChanged } from "./live.ts"
import { ManagementError } from "./manager.ts"
import { importMenu, MenuInvalid } from "./menu.ts"
import { checkCompatible } from "./restore.ts"
import { bringStations, productStations } from "./stations.ts"

/*
 * Imports chosen parts of a copy and leaves everything else here as it is. Only parts that stand on their own are
 * offered. Stock balances belong to this computer's orders and purchases, printers to its devices, and accounts,
 * screens, print agents and keys must never arrive this way.
 */
type By = { actor: string; deviceId: string }
type Tx = Prisma.TransactionClient

// The shape only, dropping unknown fields. importMenu applies the same rules as publishing in Cardápio.
const id = z.string().regex(/^[\w-]{1,64}$/)
const portion = z.object({ name: z.string(), amount: z.number(), unit: z.enum(units), station, removable: z.boolean().optional() })
const option = z.object({ id, label: z.string(), price: z.number(), prices: z.partialRecord(source, z.number()).optional(), station: station.optional(), parts: z.array(portion).max(80) })
const menuShape = z.array(z.object({
  id, name: z.string(), category: z.string(), station, base: z.number(), availability: z.enum(["active", "soldOut", "archived"]),
  minutes: z.int().nullable(), prices: z.partialRecord(source, z.number()), parts: z.array(portion).max(80), packaging: z.array(portion).max(20).optional(),
  removable: z.array(z.string()).max(80), limit: z.int(), extras: z.array(option).max(80), halfExtras: z.boolean().optional(),
  extrasLinkId: z.string().optional(), routes: z.array(station).optional(),
  components: z.array(z.object({ productId: id, quantity: z.int() })).optional(),
  groups: z.array(z.object({ label: z.string(), options: z.array(option).max(80), min: z.int().optional(), max: z.int().optional(),
    defaultLabel: z.string().optional(), linkId: z.string().optional(), halves: z.boolean().optional(), extraPrice: z.number().optional() })).max(30),
})).max(2000)
const stationShape = z.object({ id: station, name: z.string().trim().min(2).max(30) })

const names = (list: string[]) => list.slice(0, 12).join(", ") + (list.length > 12 ? ` e mais ${list.length - 12}` : "")
const lines = (entries: [label: string, value: string | number][]) => entries.filter(([, value]) => value).map(([label, value]) => ({ label, value: String(value) }))

async function menu(tx: Tx, copy: CopyData, by: By): Promise<PartChanges> {
  const items = menuShape.safeParse(copy.menu)
  if (!items.success) throw new BackupError("O cardápio desta cópia não pôde ser lido.")
  let brought: Awaited<ReturnType<typeof bringStations>> | undefined
  const result = await importMenu(tx, items.data, async list => {
    const used = new Set([packingStation, ...list.flatMap(item => [...productStations(item)])])
    const needed = [...used].map(id => stationShape.safeParse(copy.stations.find(s => s.id === id)))
    if (needed.some(entry => !entry.success)) throw new BackupError("O cardápio desta cópia usa uma estação que não está nela.")
    brought = await bringStations(tx, needed.map(entry => entry.data!))
    return brought.ids
  }, by.deviceId)
  return { current: result.current, copy: result.copy, changed: result.changed, lines: lines([
    ["Produtos novos", result.added], ["Produtos alterados", result.altered], ["Só neste computador, serão arquivados", names(result.retired)],
    ["Ingredientes novos", result.ingredients], ["Estações criadas", names(brought!.created)], ["Estações reativadas", names(brought!.reactivated)],
    ["Itens do estoque que saem das receitas", names(result.unused)]]) }
}

async function customers(tx: Tx, copy: CopyData, by: By): Promise<PartChanges> {
  const saved = new Set((await tx.customer.findMany({ select: { phone: true } })).map(row => row.phone))
  const valid = copy.customers.flatMap(({ name, phone, addresses }) => {
    const profile = { name, phone, addresses: addresses as Address[] }
    return profileIssue(profile) ? [] : [{ name: name.trim(), phone: phoneKey(phone), searchName: normalize(name), actor: by.actor, addresses: profile.addresses.map(stored) }]
  })
  // As in the CSV import, a phone that already has a profile here is left as it is.
  const { count } = await tx.customer.createMany({ skipDuplicates: true, data: valid.filter(profile => !saved.has(profile.phone)) })
  return { current: saved.size, copy: copy.customers.length, changed: count > 0, lines: lines([
    ["Clientes novos", count], ["Já cadastrados, sem alteração", valid.length - count], ["Com dados inválidos, fora da importação", copy.customers.length - valid.length]]) }
}

async function areas(tx: Tx, copy: CopyData, by: By): Promise<PartChanges> {
  if (!copy.plan) return { current: 0, copy: 0, changed: false, lines: [] }
  const result = await importAreas(tx, copy.plan, by)
  return { current: result.current, copy: result.copy, changed: result.changed, lines: lines([
    ["Áreas novas", names(result.added)], ["Áreas alteradas", names(result.altered)], ["Taxa ou prazo padrão", result.defaults ? "Alterado" : ""], ["Só neste computador, serão desativadas", names(result.retired)]]) }
}

const parts: Record<ImportPart, (tx: Tx, copy: CopyData, by: By) => Promise<PartChanges>> = { menu, customers, areas }
const known = (error: unknown): error is Error => [BackupError, MenuInvalid, DeliveryError, ManagementError].some(kind => error instanceof kind)
const limits = { maxWait: 10_000, timeout: 60_000 }

async function open(name: string, demo: boolean) {
  const file = backupPath(name)
  const inspected = await inspectBackup(file)
  checkCompatible(inspected, demo)
  return readCopy(file, inspected)
}

class Rehearsed extends Error {}

/** Runs each part and takes it back, so the review shows exactly what importing would do. */
export async function previewParts(name: string, demo: boolean, by: By): Promise<PartsPreview> {
  const copy = await open(name, demo)
  const preview = {} as PartsPreview
  for (const part of partNames) {
    let changes: PartChanges | undefined
    try {
      await db.$transaction(async tx => {
        changes = await parts[part](tx, copy, by)
        throw new Rehearsed()
      }, limits)
    } catch (error) {
      if (!(error instanceof Rehearsed) && !known(error)) throw error
      preview[part] = changes ?? { current: 0, copy: 0, changed: false, lines: [], problem: (error as Error).message }
    }
  }
  return preview
}

/** Saves the current data, then imports the chosen parts in one transaction: all of them or none. */
export async function importFrom(name: string, chosen: ImportPart[], by: By, demo: boolean) {
  const copy = await open(name, demo)
  const safety = await createBackup(labels.safety)
  try {
    await db.$transaction(async tx => {
      for (const part of partNames) {
        if (!chosen.includes(part)) continue
        const { lines } = await parts[part](tx, copy, by)
        await tx.managementEvent.create({ data: { ...by, action: importParts[part].label + ": importação de cópia", target: name,
          detail: [...lines.map(({ label, value }) => label + ": " + value), "Cópia anterior: " + safety.name].join(" · ") } })
      }
    }, limits)
  } catch (error) {
    if (known(error)) throw error
    console.error("Import not applied:", error instanceof Error ? error.message : error)
    throw new BackupError("Não foi possível importar. Nada foi alterado.")
  }
  ordersChanged()
}
