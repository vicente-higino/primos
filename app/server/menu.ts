import { minimumCharge, usesHalves } from "../src/recipes.ts"
import { randomUUID } from "node:crypto"
import type { Prisma } from "../generated/prisma/client.ts"
import type { MenuItem, Option, Portion, Product, Group } from "../src/catalog.ts"
import { stations, type OrderSource, type Station } from "../src/domain.ts"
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

function bounded(value: unknown, low: number, high: number) {
  check(typeof value === "number" && Number.isInteger(value) && value >= low && value <= high,
    `Informe uma quantidade entre ${low} e ${high}.`)
  return value
}

function destination(value: unknown): Station {
  const station = stations.find(s => s === value)
  check(station, "Estação inválida.")
  return station
}

function list(value: unknown, max: number): unknown[] {
  check(Array.isArray(value) && value.length <= max, "Lista inválida ou muito grande.")
  return value
}

function unique(values: string[]) {
  check(new Set(values.map(v => v.toLowerCase())).size === values.length, "Há nomes ou itens repetidos.")
}

function recipe(input: unknown, primary: Station) {
  const parts = list(input, 80).map((raw): Portion => {
    check(record(raw), "Ingrediente inválido.")
    const { unit, amount } = raw
    check(unit === "porção" || unit === "un" || unit === "g" || unit === "ml", "Unidade inválida.")
    check(typeof amount === "number" && amount > 0 && amount <= 100000 && Number(amount.toFixed(3)) === amount, "Quantidade inválida.")
    return { name: text(raw.name), station: destination(raw.station ?? primary), amount, unit }
  })
  unique(parts.map(part => part.name))
  return parts
}

function updateProduct(input: Record<string, unknown>, previous?: MenuItem): MenuItem {
  const name = text(input.name)
  const category = text(input.category)
  const station = destination(input.station)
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
  const parts = recipe(input.parts, station)
  const removable = list(input.removable ?? [], 80).map(text)
  check(removable.every(label => parts.some(p => p.name === label)), "Retirada sem ingrediente correspondente.")
  const ids = new Set([...item.extras, ...item.groups.flatMap(g => g.options)].map(o => o.id))
  function options(value: unknown): Option[] {
    const parsed = list(value, 80).map(raw => {
      check(record(raw), "Opção inválida.")
      const id = raw.id ?? randomUUID()
      check(typeof id === "string" && (raw.id === undefined || ids.delete(id)), "Identificador de opção inválido.")
      const override = record(input.optionPrices) ? input.optionPrices[id] : undefined
      return { id, label: text(raw.label), price: price(override ?? raw.price),
        ...(raw.station !== undefined ? { station: destination(raw.station) } : {}),
        parts: recipe(raw.parts, station) }
    })
    unique(parsed.map(o => o.label))
    return parsed
  }
  const groups = list(input.groups ?? item.groups, 30).map((raw): Group => {
    check(record(raw), "Grupo inválido.")
    const label = text(raw.label)
    check(!/^[+#@-]/.test(label) && !(label in Object.prototype), "Nome de grupo reservado.")
    const choices = options(raw.options)
    check(choices.length, "Inclua pelo menos uma opção em cada grupo.")
    const max = bounded(raw.max ?? 1, 1, choices.length)
    const min = bounded(raw.min ?? 1, 0, max)
    const defaultLabel = raw.defaultLabel === undefined ? undefined : text(raw.defaultLabel)
    check(!defaultLabel || (max === 1 && choices.some(o => o.label === defaultLabel)), "Opção padrão inválida.")
    return { label, options: choices, min, max, ...(defaultLabel ? { defaultLabel } : {}) }
  })
  unique(groups.map(group => group.label))
  const extras = options(input.extras ?? item.extras)
  const halfExtras = input.halfExtras === undefined ? usesHalves(item) : input.halfExtras
  check(typeof halfExtras === "boolean", "Formato de adicionais inválido.")
  const limit = extras.length ? bounded(input.limit ?? item.limit, 1, 30) : 0
  const routes = list(input.routes ?? [], stations.length).map(destination)
  unique(routes)
  const components = list(input.components ?? [], 20).map(raw => {
    check(record(raw), "Componente inválido.")
    return { productId: text(raw.productId), quantity: bounded(raw.quantity, 1, 50) }
  })
  unique(components.map(c => c.productId))
  check(parts.length || groups.length || components.length, "Inclua uma receita, grupo ou componente.")
  const base = price(input.base)
  const minimum = groups.reduce((sum,g) => sum + minimumCharge(g), 0)
  check([base, ...Object.values(prices)].every(value => value + minimum > 0), "O preço final deve ser positivo em todos os canais.")
  return { ...item, name, category, station, availability, minutes, base, prices, parts, removable, groups, extras, components, routes, limit, halfExtras }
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
    for (const parent of updated) {
      for (const component of parent.components ?? []) {
        const child = updated.find(i => i.id === component.productId)
        check(child && child !== parent && !child.components?.length, "Use produtos individuais como componentes do combo.")
      }
    }
    await tx.menuRevision.create({ data: { version: version + 1, deviceId, items: updated } })
    return { version: version + 1, items: updated }
  })
}
