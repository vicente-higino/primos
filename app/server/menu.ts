import { minimumCharge, usesHalves } from "../src/recipes.ts"
import { randomUUID } from "node:crypto"
import type { Prisma } from "../generated/prisma/client.ts"
import { halfScale, type MenuItem, type Option, type Portion, type Product, type Group } from "../src/catalog.ts"
import { ingredientKey } from "../src/stock.ts"
import { stations, type OrderSource, type Station } from "../src/domain.ts"
import { db } from "./db.ts"

export class MenuConflict extends Error {}
export class MenuInvalid extends Error {}
/** An order line needs an ingredient marked Esgotado. */
export class Shortage extends MenuInvalid {}

function identify(product: Product): MenuItem {
  const assign = (option: Option) => ({ ...option, id: randomUUID() })
  return {
    ...product, id: randomUUID(), availability: "active", minutes: null, prices: {},
    groups: product.groups.map(group => ({ ...group, options: group.options.map(assign) })),
    extras: product.extras.map(assign),
  }
}

export async function ensureMenu() {
  if (!await db.menuRevision.findUnique({ where: { version: 1 }, select: { version: true } })) {
    const { menuItems } = await import("../src/catalog.ts")
    await db.$transaction(async tx => {
      const items = await resolveIngredients(tx, menuItems.map(identify))
      await tx.menuRevision.createMany({ data: [{ version: 1, items }], skipDuplicates: true })
    })
  }
  await ensureIngredientCatalog()
}

const lists = (item: Product) =>
  [item.parts, ...item.groups.map(g => g.options.map(o => o.parts)).flat(), ...item.extras.map(e => e.parts)]

/**
 * Point every portion at a catalog ingredient. A known ID wins and its name and unit replace the
 * portion's. Otherwise the portion matches by name and unit, and a new name becomes an untracked
 * catalog row, which never reserves stock until a manager opens it in Estoque.
 * Callers hold the ServiceState row lock, like Estoque writers, so keys are created once.
 */
export async function resolveIngredients(tx: Prisma.TransactionClient, items: MenuItem[]) {
  const all = items.flatMap(lists).flat()
  const ids = [...new Set(all.flatMap(p => p.ingredientId ?? []))]
  const fresh = new Map<string, Portion>()
  for (const p of all) if (p.ingredientId === undefined) fresh.set(ingredientKey(p.name, p.unit), p)
  if (fresh.size) await tx.ingredient.createMany({ skipDuplicates: true, data: [...fresh].map(([key, p]) => ({
    key, name: p.name.trim(), unit: p.unit, onHand: 0, minimum: 0, unitCost: 0, tracked: false,
  })) })
  const rows = await tx.ingredient.findMany({ select: { id: true, key: true, name: true, unit: true },
    where: { OR: [{ id: { in: ids } }, { key: { in: [...fresh.keys()] } }] } })
  function resolve(p: Portion): Portion {
    const row = p.ingredientId === undefined ? rows.find(r => r.key === ingredientKey(p.name, p.unit))
      : rows.find(r => r.id === p.ingredientId)
    check(row, "Ingrediente não encontrado. Atualize o cardápio e tente de novo.")
    return { ...p, ingredientId: row.id, name: row.name, unit: row.unit as Portion["unit"] }
  }
  return items.map(item => mapPortions(item, resolve))
}

function mapPortions(item: MenuItem, change: (p: Portion) => Portion): MenuItem {
  const parts = item.parts.map(change)
  const option = (o: Option) => ({ ...o, parts: o.parts.map(change) })
  return { ...item, parts, groups: item.groups.map(g => ({ ...g, options: g.options.map(option) })),
    extras: item.extras.map(option),
    removable: item.removable.map(label => parts[item.parts.findIndex(p => p.name === label)]?.name ?? label) }
}

// Menus seeded before the catalog named each pizza topping per size, as "Calabresa · ½ Gigante 45cm".
const sizedHalf = /^(.+) · ½ (Gigante 45cm|Família 40cm|Média 30cm)$/
function mergeSizes(p: Portion): Portion {
  const match = sizedHalf.exec(p.name)
  if (!match) return p
  const amount = Math.round(p.amount * halfScale[match[2] as keyof typeof halfScale] * 1000) / 1000
  return { ...p, ingredientId: undefined, name: match[1], amount }
}

/**
 * Upgrade a menu published before the catalog, as one new revision: merge per-size pizza toppings
 * into one ingredient with the size in the amount, and stamp catalog IDs. Runs once; later starts find nothing to do.
 */
export async function ensureIngredientCatalog() {
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
    const { version, items } = await currentMenu(tx)
    const merged = items.map(item => mapPortions(item, mergeSizes))
    if (merged.every(item => lists(item).every(list => list.every(p => p.ingredientId !== undefined)))) return
    await tx.menuRevision.create({ data: { version: version + 1, items: await resolveIngredients(tx, merged) } })
  })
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
    const { ingredientId } = raw
    check(ingredientId === undefined || (typeof ingredientId === "number" && Number.isInteger(ingredientId) && ingredientId > 0),
      "Ingrediente inválido.")
    return { ...(ingredientId === undefined ? {} : { ingredientId }), name: text(raw.name), station: destination(raw.station ?? primary), amount, unit }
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

/** Rename an ingredient, or change its unit while Estoque does not track it, and republish recipes with the new name. */
export async function editIngredient(input: { id: number; name: string; unit: Portion["unit"]; menuVersion: number }, audit: { actor?: string; deviceId: string }) {
  return db.$transaction(async tx => {
    await tx.serviceState.update({ where: { id: 1 }, data: { lastNumber: { increment: 0 } } })
    const { version, items } = await currentMenu(tx)
    if (input.menuVersion !== version) throw new MenuConflict()
    const row = await tx.ingredient.findUnique({ where: { id: input.id } })
    check(row, "Ingrediente não encontrado.")
    const name = text(input.name)
    check(!row.tracked || input.unit === row.unit, "A unidade de um ingrediente do estoque não pode mudar.")
    const key = ingredientKey(name, input.unit)
    const clash = await tx.ingredient.findUnique({ where: { key } })
    check(!clash || clash.id === row.id, "Já existe um ingrediente com esse nome e unidade.")
    await tx.ingredient.update({ where: { id: row.id }, data: { name, unit: input.unit, key, version: { increment: 1 } } })
    await tx.managementEvent.create({ data: { actor: audit.actor ?? "", deviceId: audit.deviceId, action: "Ingrediente renomeado",
      target: row.name, detail: name + " · " + input.unit } })
    const updated = await resolveIngredients(tx, items)
    await tx.menuRevision.create({ data: { version: version + 1, deviceId: audit.deviceId, items: updated } })
    await tx.serviceState.update({ where: { id: 1 }, data: { stockVersion: { increment: 1 } } })
    return { version: version + 1 }
  })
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
    const next = (await resolveIngredients(tx, [updateProduct(product, previous)]))[0]
    // Names that differ only in case or accents resolve to the same catalog ingredient.
    for (const list of lists(next)) unique(list.map(p => String(p.ingredientId)))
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
