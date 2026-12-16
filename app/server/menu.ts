import { randomUUID } from "node:crypto"
import type { Prisma } from "../generated/prisma/client.ts"
import type { MenuItem, Option, Portion, Product } from "../src/catalog.ts"
import { stations, type OrderSource } from "../src/domain.ts"
import { db } from "./db.ts"

export class MenuConflict extends Error {}
export class MenuInvalid extends Error {}

function identify(product: Product): MenuItem {
  const assign = (option: Option) => ({ ...option, id: randomUUID() })
  return {
    ...product, id: randomUUID(), availability: "active", minutes: null, prices: {},
    groups: product.groups.map(group => ({ ...group, options: group.options.map(assign) })),
    extras: product.extras.map(assign),
  }
}

export async function ensureMenu() {
  if (await db.menuRevision.findUnique({ where: { version: 1 }, select: { version: true } })) return
  const { menuItems } = await import("../src/catalog.ts")
  await db.menuRevision.createMany({ data: [{ version: 1, items: menuItems.map(identify) }], skipDuplicates: true })
}

export async function currentMenu(tx: Prisma.TransactionClient = db) {
  const revision = await tx.menuRevision.findFirstOrThrow({
    orderBy: { version: "desc" }, select: { version: true, items: true },
  })
  // Only the seed and the validated single-product publisher write these snapshots.
  return { version: revision.version, items: revision.items as MenuItem[] }
}

function check(valid: unknown, message: string): asserts valid {
  if (!valid) throw new MenuInvalid(message)
}
function record(input: unknown): input is Record<string, unknown> {
  return !!input && typeof input === "object" && !Array.isArray(input)
}
function text(input: unknown) {
  check(typeof input === "string" && input.trim() && input.length <= 100, "Confira os nomes do produto, categoria e ingredientes.")
  return input.trim()
}
function price(value: unknown) {
  check(typeof value === "number" && value >= 0 && value <= 99999 && Number(value.toFixed(2)) === value, "Preço inválido.")
  return value
}

function updateProduct(input: Record<string, unknown>, previous?: MenuItem): MenuItem {
  const name = text(input.name)
  const category = text(input.category)
  const station = stations.find(s => s === input.station)
  check(station, "Estação inválida.")
  const availability = input.availability
  check(availability === "active" || availability === "soldOut" || availability === "archived", "Disponibilidade inválida.")
  const minutes = input.minutes
  check(minutes === null || (typeof minutes === "number" && Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440), "Tempo de preparo inválido.")
  const prices: MenuItem["prices"] = {}
  const sources: OrderSource[] = ["Counter", "Kiosk", "WhatsApp", "iFood", "Phone"]
  check(record(input.prices), "Preços por canal inválidos.")
  for (const source of sources) {
    if (input.prices[source] !== undefined) prices[source] = price(input.prices[source])
  }
  const item = previous ?? identify({ name, category, station, base: 0, groups: [], parts: [], removable: [], limit: 0, extras: [] })
  check(!item.groups.some(g => g.options.some(o => o.parts.some(p => p.station !== item.station && p.station === station))),
    "Escolha uma estação diferente da usada pelos adicionais.")
  check(Array.isArray(input.parts) && input.parts.length <= 80, "Receita inválida.")
  const removable: string[] = []
  const parts = input.parts.map((raw: unknown): Portion => {
    check(record(raw), "Ingrediente inválido.")
    const label = text(raw.name)
    const { unit, amount } = raw
    check(unit === "porção" || unit === "un" || unit === "g" || unit === "ml", "Unidade inválida.")
    check(typeof amount === "number" && amount > 0 && amount <= 100000 && Number(amount.toFixed(3)) === amount, "Quantidade inválida.")
    if (Array.isArray(input.removable) && input.removable.includes(label)) removable.push(label)
    return { name: label, station, amount, unit }
  })
  check(new Set(parts.map(p => p.name.toLowerCase())).size === parts.length, "Ingrediente repetido.")
  check(parts.length || item.groups.length, "Inclua pelo menos um ingrediente.")
  // Preserve option identities and secondary routes, such as drinks bundled with pizza.
  const optionPrices = input.optionPrices
  check(record(optionPrices), "Preços de opções inválidos.")
  const adjust = (option: Option): Option => {
    const value = optionPrices[option.id!]
    return { ...option, price: value === undefined ? option.price : price(value),
      parts: option.parts.map(p => p.station === item.station ? { ...p, station } : p) }
  }
  const groups = item.groups.map(g => ({ ...g, options: g.options.map(adjust) }))
  const extras = item.extras.map(adjust)
  const base = price(input.base)
  const minimum = groups.reduce((sum,g) => sum + Math.min(...g.options.map(o => o.price)), 0)
  check([base, ...Object.values(prices)].every(value => value + minimum > 0), "O preço final deve ser positivo em todos os canais.")
  return { ...item, name, category, station, availability, minutes, base, prices, parts, removable, groups, extras }
}

export async function publish(input: unknown, deviceId: string) {
  if (!record(input) || !record(input.product)) throw new MenuInvalid("Produto inválido.")
  const product = input.product
  return db.$transaction(async tx => {
    // Serialize publication with the same counter row locked by order creation.
    await tx.serviceState.update({ where: { id: 1 }, data: { lastNumber: { increment: 0 } } })
    const { version, items } = await currentMenu(tx)
    if (input.version !== version) throw new MenuConflict()
    const previous = items.find(item => item.id === product.id)
    check(product.id === undefined || previous, "Produto não encontrado.")
    const next = updateProduct(product, previous)
    check(!items.some(item => item !== previous && item.name.toLowerCase() === next.name.toLowerCase()), "Nome de produto já utilizado.")
    const updated = previous ? items.map(item => item === previous ? next : item) : [...items, next]
    await tx.menuRevision.create({ data: { version: version + 1, deviceId, items: updated } })
    return { version: version + 1, items: updated }
  })
}
