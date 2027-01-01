import { randomBytes } from "node:crypto"
import type { Prisma } from "../generated/prisma/client.ts"
import type { MenuItem } from "../src/catalog.ts"
import type { Station } from "../src/domain.ts"
import { normalize } from "../src/search.ts"
import { packingStation, screenStations, type ManagedStation, type StationCommand, type StationInfo } from "../src/stations.ts"
import { orderTypes } from "../src/printing.ts"
import { db } from "./db.ts"
import { ManagementError } from "./manager.ts"
import { currentMenu } from "./menu.ts"

type Tx = Prisma.TransactionClient
const sorted = { orderBy: [{ position: "asc" }, { id: "asc" }] } satisfies Prisma.StationFindManyArgs
const limit = 24

export async function stationList(tx: Tx | typeof db = db): Promise<StationInfo[]> {
  return (await tx.station.findMany(sorted)).map(({ id, name, archivedAt }) => ({ id, name, archived: archivedAt !== null }))
}

export async function stationNames(tx: Tx | typeof db = db): Promise<(id: Station) => string> {
  const names = new Map((await stationList(tx)).map(s => [s.id, s.name]))
  return id => names.get(id) ?? id
}

/** Slips only: nobody taps each station, and one Pronto, the handoff or the departure finishes the order. */
export async function paperKitchen(tx: Tx | typeof db = db) {
  return (await tx.serviceState.findUnique({ where: { id: 1 }, select: { paperKitchen: true } }))?.paperKitchen ?? false
}

/** Stations in use whose slips no printer would put on paper for some order. A virtual printer only simulates. */
export async function unprintedStations(tx: Tx | typeof db = db): Promise<string[]> {
  const printers = await tx.printer.findMany({ where: { enabled: true, triggers: { hasSome: ["kitchen", "order"] }, target: { not: "virtual" } }, select: { stations: true, triggers: true, orderTypes: true } })
  // The Pedido slip has everything to pack.
  const serves = (p: typeof printers[number], id: Station) => (p.triggers.includes("kitchen") && p.stations.includes(id)) || (id === packingStation && p.triggers.includes("order"))
  return (await stationList(tx)).filter(s => !s.archived && !orderTypes.every(type => printers.some(p => p.orderTypes.includes(type) && serves(p, s.id)))).map(s => s.name)
}

/** Stations that products, screens, printers and summaries may use. */
export async function activeStations(tx: Tx | typeof db = db) {
  return new Set((await stationList(tx)).filter(s => !s.archived).map(s => s.id))
}

/** Checks the stations chosen for a kitchen screen. Callers hold the ServiceState row lock, so none is archived meanwhile. */
export async function screenAssignment(tx: Tx, chosen: Station[]) {
  const active = await activeStations(tx)
  const [station, ...otherStations] = new Set(chosen)
  if (!station || !chosen.every(id => active.has(id))) return null
  return { station, otherStations }
}

export function productStations(item: MenuItem) {
  const options = [...item.groups.flatMap(g => g.options), ...item.extras]
  return new Set([item.station, ...item.routes ?? [], ...item.parts.map(p => p.station),
    ...options.flatMap(o => [...o.station ? [o.station] : [], ...o.parts.map(p => p.station)])])
}

export async function managedStations(tx: Tx | typeof db = db): Promise<ManagedStation[]> {
  const rows = await tx.station.findMany(sorted)
  const { items } = await currentMenu(tx)
  const uses = items.filter(item => item.availability !== "archived").map(item => ({ name: item.name, stations: productStations(item) }))
  const devices = await tx.device.findMany({ where: { station: { not: null } }, select: { name: true, station: true, otherStations: true }, orderBy: { name: "asc" } })
  const printers = await tx.printer.findMany({ where: { enabled: true }, select: { name: true, stations: true }, orderBy: { id: "asc" } })
  // A ready order can still be edited back into preparation, so it counts until it is handed over.
  const open = await tx.order.findMany({ where: { canceledAt: null, status: { not: "completed" } },
    select: { lines: { select: { stations: true } }, stationTasks: { where: { active: true }, select: { station: true } } } })
  const orders = open.map(o => new Set([...o.lines.flatMap(l => l.stations), ...o.stationTasks.map(t => t.station)]))
  return rows.map(({ id, name, version, archivedAt }) => ({ id, name, version, archived: archivedAt !== null,
    products: uses.filter(p => p.stations.has(id)).map(p => p.name),
    screens: devices.filter(d => screenStations(d).includes(id)).map(d => d.name),
    printers: printers.filter(p => p.stations.includes(id)).map(p => p.name),
    orders: orders.filter(o => o.has(id)).length }))
}

/** A printer that serves every station, or every one but Embalagem, keeps doing so when one is added. */
async function addToPrinters(tx: Tx, id: Station, active: Station[]) {
  const others = active.filter(s => s !== packingStation)
  for (const printer of await tx.printer.findMany()) {
    if (printer.stations.includes(id) || !others.every(s => printer.stations.includes(s))) continue
    await tx.printer.update({ where: { id: printer.id }, data: { stations: { push: id }, version: { increment: 1 } } })
  }
}

/**
 * Stations that products from another copy of Primos need. Each one becomes a station in use here with the same ID or
 * name, an archived one brought back, or a new one. Callers hold the ServiceState row lock.
 */
export async function bringStations(tx: Tx, needed: { id: Station; name: string }[]) {
  const ids = new Map<Station, Station>()
  const created: string[] = [], reactivated: string[] = []
  for (const { id, name } of needed) {
    const rows = await tx.station.findMany(sorted)
    const active = rows.filter(s => !s.archivedAt)
    const same = (s: { name: string }) => normalize(s.name) === normalize(name)
    const row = active.find(s => s.id === id) ?? active.find(same) ?? rows.find(s => s.id === id) ?? rows.find(same)
    ids.set(id, row?.id ?? id)
    if (row && !row.archivedAt) continue
    const position = Math.max(0, ...rows.filter(s => s.id !== packingStation).map(s => s.position)) + 1
    if (row) await tx.station.update({ where: { id: row.id }, data: { archivedAt: null, position, version: { increment: 1 } } })
    else {
      if (rows.length >= limit) throw new ManagementError(`Limite de ${limit} estações, contando as arquivadas.`)
      await tx.station.create({ data: { id, name, position } })
    }
    await addToPrinters(tx, row?.id ?? id, active.map(s => s.id))
    if (row) reactivated.push(row.name)
    else created.push(name)
  }
  return { ids, created, reactivated }
}

export async function changeStations(command: StationCommand, audit: { actor: string; deviceId: string }) {
  return db.$transaction(async tx => {
    // The same row locked by new orders, menu publication and screen setup. Usage cannot change under this check.
    await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
    const rows = await tx.station.findMany(sorted)
    const active = rows.filter(s => !s.archivedAt)
    const record = (action: string, target: string, detail = "") =>
      tx.managementEvent.create({ data: { ...audit, action, target, detail } })
    const free = (name: string, id?: Station) => {
      if (rows.some(s => s.id !== id && normalize(s.name) === normalize(name)))
        throw new ManagementError("Já existe uma estação com este nome" + (rows.some(s => s.archivedAt && normalize(s.name) === normalize(name)) ? ", arquivada." : "."))
    }
    if (command.action === "paper") {
      if (await paperKitchen(tx) === command.paper) return {}
      await tx.serviceState.update({ where: { id: 1 }, data: { paperKitchen: command.paper } })
      await record("Acompanhamento da cozinha", command.paper ? "Só comandas" : "Telas")
      return {}
    }
    const last = Math.max(0, ...rows.filter(s => s.id !== packingStation).map(s => s.position))

    if (command.action === "create") {
      if (rows.length >= limit) throw new ManagementError(`Limite de ${limit} estações, contando as arquivadas.`)
      free(command.name)
      const id = "st-" + randomBytes(6).toString("hex")
      await tx.station.create({ data: { id, name: command.name, position: last + 1 } })
      await addToPrinters(tx, id, active.map(s => s.id))
      await record("Estação criada", command.name)
      return { id }
    }
    if (command.action === "reorder") {
      const movable = active.filter(s => s.id !== packingStation).map(s => s.id)
      if (command.ids.length !== movable.length || new Set(command.ids).size !== movable.length || !movable.every(id => command.ids.includes(id)))
        throw new ManagementError("As estações mudaram. Confira a lista.")
      // Archived stations go after the ones in use.
      const order = [...command.ids, ...rows.filter(s => s.archivedAt).map(s => s.id)]
      for (const [index, id] of order.entries()) await tx.station.update({ where: { id }, data: { position: index + 1 } })
      await record("Ordem das estações", command.ids.map(id => rows.find(s => s.id === id)!.name).join(", "))
      return { id: command.ids[0] }
    }
    const row = rows.find(s => s.id === command.id)
    if (!row || row.version !== command.version) throw new ManagementError("As estações mudaram. Confira a lista.")
    if (command.action === "rename") {
      free(command.name, row.id)
      await tx.station.update({ where: { id: row.id }, data: { name: command.name, version: { increment: 1 } } })
      await record("Estação renomeada", row.name, command.name)
      return { id: row.id }
    }
    if (row.id === packingStation) throw new ManagementError("Esta estação reúne os pedidos e não pode ser arquivada.")
    if (!!row.archivedAt === command.archived) return { id: row.id }
    if (command.archived) {
      const { products, screens, orders } = (await managedStations(tx)).find(s => s.id === row.id)!
      if (products.length || screens.length || orders) throw new ManagementError("Estação em uso por produtos, telas ou pedidos abertos.")
      if (active.length <= 2) throw new ManagementError("Mantenha pelo menos uma estação de preparo.")
      for (const printer of await tx.printer.findMany({ where: { stations: { has: row.id } } }))
        await tx.printer.update({ where: { id: printer.id }, data: { stations: printer.stations.filter(s => s !== row.id), version: { increment: 1 } } })
      for (const { id, highlightStations } of await tx.ingredient.findMany({ where: { highlightStations: { has: row.id } }, select: { id: true, highlightStations: true } }))
        await tx.ingredient.update({ where: { id }, data: { highlightStations: highlightStations.filter(s => s !== row.id), version: { increment: 1 } } })
      await tx.serviceState.update({ where: { id: 1 }, data: { stockVersion: { increment: 1 } } })
    } else await addToPrinters(tx, row.id, active.map(s => s.id))
    await tx.station.update({ where: { id: row.id }, data: { archivedAt: command.archived ? new Date() : null,
      position: last + 1, version: { increment: 1 } } })
    await record(command.archived ? "Estação arquivada" : "Estação reativada", row.name)
    return { id: row.id }
  })
}
