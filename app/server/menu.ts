import { halfKeys, minimumCharge, usesHalves } from "../src/recipes.ts"
import { createHash, randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import type { Prisma } from "../generated/prisma/client.ts"
import { halfScale, type MenuItem, type Option, type Portion, type Product, type Group, type SeedProduct } from "../src/catalog.ts"
import { ingredientKey } from "../src/stock.ts"
import { allowsDefault, linkedRules } from "../src/groupRules.ts"
import { changedPrices, channels, inChannel, pricedAs } from "../src/channelPrices.ts"
import { carryOptions, type SizeValues } from "../src/flavours.ts"
import type { Station } from "../src/domain.ts"
import { applyChanges, describe, type MenuReview, type ProductChange, type ReviewProblem } from "../src/menuChanges.ts"
import type { StationInfo } from "../src/stations.ts"
import { adoptIds } from "./copyIds.ts"
import { db } from "./db.ts"
import { madeWith } from "./production.ts"

export class MenuConflict extends Error {}
export class MenuInvalid extends Error {}
/** An order line needs an ingredient marked Esgotado. */
export class Shortage extends MenuInvalid {}

function identify(product: SeedProduct, id: (option: Option, linkId?: string) => string = () => randomUUID()): MenuItem {
  return {
    ...product, id: randomUUID(), availability: "active", minutes: null, prices: product.prices ?? {},
    groups: product.groups.map(group => ({ ...group, options: group.options.map(o => ({ ...o, id: o.id ?? id(o, group.linkId) })) })),
    extras: product.extras.map(o => ({ ...o, id: o.id ?? id(o, product.extrasLinkId) })),
  }
}

/** Options of a linked list have the same id in every product, as publishing leaves them. */
export function identifyAll(products: SeedProduct[]) {
  const shared = new Map<string, string>()
  return products.map(product => identify(product, ({ label }, linkId) => {
    if (!linkId) return randomUUID()
    const key = linkId + " " + label, id = shared.get(key) ?? randomUUID()
    shared.set(key, id)
    return id
  }))
}

/** Tests may start from another menu. */
export async function ensureMenu(seed?: SeedProduct[]) {
  if (!await db.menuRevision.findUnique({ where: { version: 1 }, select: { version: true } })) {
    const { menuItems } = await import("../src/catalog.ts")
    await db.$transaction(async tx => {
      const items = await resolveIngredients(tx, identifyAll(seed ?? menuItems))
      await tx.menuRevision.createMany({ data: [{ version: 1, items }], skipDuplicates: true })
    })
  }
  await ensureIngredientCatalog()
  await ensurePizzaFlavours()
}

/**
 * Menus published before the halves group carried two identical groups per pizza, "1ª metade" and "2ª metade".
 * Join them once into one "Sabores" group, in one new revision. Order lines keep the same keys, so earlier orders
 * read as before. Products whose halves differ, are linked or already have a "Sabores" group are left alone.
 */
function joinHalves(item: MenuItem): MenuItem {
  const first = item.groups.findIndex(g => g.label === "1ª metade" && !g.halves)
  const second = item.groups.findIndex(g => g.label === "2ª metade" && !g.halves)
  if (first < 0 || second < 0 || item.groups.some(g => g.halves || g.label === "Sabores")) return item
  const a = item.groups[first], b = item.groups[second]
  const shape = (g: Group) => JSON.stringify([g.min ?? 1, g.max ?? 1, g.defaultLabel ?? null, g.options.map(({ id: _id, stockOut: _s, ...o }) => o)])
  if (a.linkId || b.linkId || (a.min ?? 1) !== 1 || (a.max ?? 1) !== 1 || shape(a) !== shape(b)) return item
  const joined: Group = { label: "Sabores", halves: true, min: 1, max: 1, options: a.options, ...(a.defaultLabel ? { defaultLabel: a.defaultLabel } : {}) }
  return { ...item, halfExtras: usesHalves(item), groups: item.groups.flatMap((g, i) => i === first ? [joined] : i === second ? [] : [g]) }
}

export async function ensurePizzaFlavours() {
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
    const { version, items } = await currentMenu(tx)
    const joined = items.map(joinHalves)
    if (joined.every((item, i) => item === items[i])) return
    await tx.menuRevision.create({ data: { version: version + 1, items: joined } })
  })
}

const lists = (item: Product) =>
  [item.parts, item.packaging ?? [], ...item.groups.map(g => g.options.map(o => o.parts)).flat(), ...item.extras.map(e => e.parts)]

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
  const select = { id: true, key: true, name: true, unit: true, archivedAt: true, mergedIntoId: true }
  const rows = await tx.ingredient.findMany({ select, where: { OR: [{ id: { in: ids } }, { key: { in: [...fresh.keys()] } }] } })
  // A merged name links to the ingredient that replaced it, so old names never come back as duplicates.
  for (let depth = 0; depth < 10; depth++) {
    const missing = rows.flatMap(r => r.mergedIntoId !== null && !rows.some(t => t.id === r.mergedIntoId) ? [r.mergedIntoId] : [])
    if (!missing.length) break
    rows.push(...await tx.ingredient.findMany({ select, where: { id: { in: missing } } }))
  }
  const shown = new Set<number>()
  function resolve(p: Portion): Portion {
    let row = p.ingredientId === undefined ? rows.find(r => r.key === ingredientKey(p.name, p.unit))
      : rows.find(r => r.id === p.ingredientId)
    for (let depth = 0; row?.mergedIntoId != null && depth < 10; depth++) row = rows.find(r => r.id === row!.mergedIntoId)
    check(row, "Ingrediente não encontrado. Atualize o cardápio e tente de novo.")
    // A hidden ingredient used again in a recipe returns to the list.
    if (row.archivedAt) shown.add(row.id)
    return { ...p, ingredientId: row.id, name: row.name, unit: row.unit as Portion["unit"] }
  }
  const resolved = items.map(item => mapPortions(item, resolve))
  if (shown.size) await tx.ingredient.updateMany({ where: { id: { in: [...shown] }, mergedIntoId: null }, data: { archivedAt: null } })
  return resolved
}

type Audit = { actor?: string; deviceId: string }
const audited = (tx: Prisma.TransactionClient, audit: Audit, action: string, target: string, detail = "") =>
  tx.managementEvent.create({ data: { actor: audit.actor ?? "", deviceId: audit.deviceId, action, target, detail } })
// Same row as publishing and Estoque writers; screens reload the menu when the stock version moves.
const lockService = (tx: Prisma.TransactionClient) => tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
const bump = (tx: Prisma.TransactionClient) => tx.serviceState.update({ where: { id: 1 }, data: { stockVersion: { increment: 1 } } })
const usesIngredient = (items: MenuItem[], id: number) => items.some(item => lists(item).some(list => list.some(p => p.ingredientId === id)))

/** Add an ingredient by name and unit. A hidden one with the same name and unit is shown again instead. */
export async function createIngredient(input: { name: string; unit: Portion["unit"] }, audit: Audit) {
  return db.$transaction(async tx => {
    await lockService(tx)
    const name = text(input.name)
    const key = ingredientKey(name, input.unit)
    const existing = await tx.ingredient.findUnique({ where: { key }, include: { mergedInto: { select: { name: true } } } })
    check(!existing?.mergedInto, "Esse nome foi juntado com " + existing?.mergedInto?.name + ". Use esse ingrediente.")
    check(!existing || existing.archivedAt, "Já existe um ingrediente com esse nome e unidade.")
    if (existing) await tx.ingredient.update({ where: { id: existing.id }, data: { archivedAt: null, version: { increment: 1 } } })
    else await tx.ingredient.create({ data: { key, name, unit: input.unit, onHand: 0, minimum: 0, unitCost: 0, tracked: false } })
    await audited(tx, audit, existing ? "Ingrediente reexibido" : "Ingrediente criado", name, input.unit)
    await bump(tx)
  })
}

/** Hide an ingredient no published recipe uses, or show it again. */
export async function setIngredientHidden(id: number, hidden: boolean, audit: Audit) {
  return db.$transaction(async tx => {
    await lockService(tx)
    const row = await tx.ingredient.findUnique({ where: { id } })
    check(row && row.mergedIntoId === null, "Ingrediente não encontrado.")
    if (!!row.archivedAt === hidden) return
    check(!hidden || !usesIngredient((await currentMenu(tx)).items, id), "Retire o ingrediente das receitas antes de ocultar.")
    check(!hidden || !await tx.recipePart.count({ where: { ingredientId: id } }), "Retire o ingrediente das receitas de produção antes de ocultar.")
    await tx.ingredient.update({ where: { id }, data: { archivedAt: hidden ? new Date() : null, version: { increment: 1 } } })
    await audited(tx, audit, hidden ? "Ingrediente oculto" : "Ingrediente reexibido", row.name)
    await bump(tx)
  })
}

/**
 * Merge one ingredient into another with the same unit. Recipes move to the target, adding amounts where
 * a list used both, and the source is hidden and remembered as merged. Its Estoque balance must be zero.
 */
export async function mergeIngredient(input: { id: number; into: number; menuVersion: number }, audit: Audit) {
  return db.$transaction(async tx => {
    await lockService(tx)
    const { version, items } = await currentMenu(tx)
    if (input.menuVersion !== version) throw new MenuConflict()
    const [source, target] = await Promise.all([input.id, input.into].map(id => tx.ingredient.findUnique({ where: { id } })))
    check(source && target && source.id !== target.id && source.mergedIntoId === null && target.mergedIntoId === null, "Escolha dois ingredientes diferentes.")
    check(source.unit === target.unit, "Só é possível juntar ingredientes com a mesma unidade.")
    check(source.onHand.isZero() && source.reserved.isZero() && !await tx.stockReservation.count({ where: { ingredientId: source.id } }),
      "Zere o saldo e as reservas de " + source.name + " no Estoque antes de juntar.")
    check(!source.recipeYield, "Retire a receita de produção de " + source.name + " antes de juntar.")
    const usedIn = await tx.recipePart.findMany({ where: { ingredientId: source.id } })
    check(!usedIn.length || target.tracked, "Cadastre " + target.name + " no Estoque antes de juntar.")
    for (const part of usedIn)
      check(!await madeWith(tx, [target.id], part.madeId), target.name + " é feito com uma receita que usa " + source.name + ". Ajuste a receita antes de juntar.")
    for (const { madeId, quantity, position } of usedIn) {
      await tx.recipePart.delete({ where: { madeId_ingredientId: { madeId, ingredientId: source.id } } })
      await tx.recipePart.upsert({ where: { madeId_ingredientId: { madeId, ingredientId: target.id } },
        create: { madeId, ingredientId: target.id, quantity, position }, update: { quantity: { increment: quantity } } })
    }
    const move = (parts: Portion[]) => parts.reduce<Portion[]>((list, part) => {
      const p = part.ingredientId === source.id ? { ...part, ingredientId: target.id } : part
      const same = p.ingredientId === target.id ? list.find(q => q.ingredientId === target.id) : undefined
      if (same) same.amount = Math.min(100000, Math.round((same.amount + p.amount) * 1000) / 1000)
      else list.push({ ...p })
      return list
    }, [])
    const moved = items.map(item => ({ ...item, parts: move(item.parts), ...(item.packaging ? { packaging: move(item.packaging) } : {}),
      groups: item.groups.map(g => ({ ...g, options: g.options.map(o => ({ ...o, parts: move(o.parts) })) })),
      extras: item.extras.map(o => ({ ...o, parts: move(o.parts) })) }))
    const resolved = (await resolveIngredients(tx, moved)).map(item => ({ ...item,
      removable: [...new Set(item.removable.map(label => label === source.name ? target.name : label))].filter(label => item.parts.some(p => p.name === label)) }))
    await tx.ingredient.update({ where: { id: source.id }, data: { archivedAt: new Date(), mergedIntoId: target.id, version: { increment: 1 } } })
    // The kept ingredient stays in every station summary either one was in.
    const highlightStations = [...new Set([...target.highlightStations, ...source.highlightStations])]
    if (highlightStations.length > target.highlightStations.length)
      await tx.ingredient.update({ where: { id: target.id }, data: { highlightStations, version: { increment: 1 } } })
    if (usesIngredient(items, source.id)) await tx.menuRevision.create({ data: { version: version + 1, deviceId: audit.deviceId, items: resolved } })
    await audited(tx, audit, "Ingredientes juntados", source.name, "→ " + target.name)
    await bump(tx)
  })
}

function mapPortions(item: MenuItem, change: (p: Portion) => Portion): MenuItem {
  const parts = item.parts.map(change)
  const option = (o: Option) => ({ ...o, parts: o.parts.map(change) })
  return { ...item, parts, ...(item.packaging ? { packaging: item.packaging.map(change) } : {}), groups: item.groups.map(g => ({ ...g, options: g.options.map(option) })),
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

/** Ids of the products found in most orders of the last 30 days, most frequent first. Canceled orders do not count. */
export async function frequentProducts(count = 8, now = new Date()) {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT l."productId" AS id FROM "OrderLine" l JOIN "Order" o ON o.id = l."orderId"
    WHERE l."productId" IS NOT NULL AND o."canceledAt" IS NULL AND o."createdAt" >= ${new Date(now.getTime() - 30 * 86_400_000)}
    GROUP BY l."productId" ORDER BY count(DISTINCT o.id) DESC, l."productId" LIMIT ${count}`
  return rows.map(row => row.id)
}

export async function currentMenu(tx: Prisma.TransactionClient = db) {
  const revision = await tx.menuRevision.findFirstOrThrow({
    orderBy: { version: "desc" }, select: { version: true, items: true },
  })
  // Only the seed and the validated single-product publisher write these snapshots.
  return { version: revision.version, items: revision.items as MenuItem[] }
}

function positive(item: Pick<MenuItem, "base" | "prices" | "groups">) {
  const least = ({ base, groups }: Pick<MenuItem, "base" | "groups">) => base + groups.reduce((sum, g) => sum + minimumCharge(g), 0)
  const product: MenuItem = { id: "", name: "", category: "", station: "", availability: "active", minutes: null, parts: [], extras: [], limit: 0, removable: [], ...item }
  return least(item) > 0 && channels.every(source => least(inChannel(product, source)) > 0)
}

/**
 * Carries the published product's linked groups to every other product in the same link, or to the unlinked group
 * whose options it took. Options and recipes follow the source. Each product keeps its quantity rules and prices,
 * except for links in `samePrices`, where the source's prices and quantity rules apply to all. A halves group is shared
 * by sizes of a pizza, so each product also keeps its ingredient quantities. New ingredients come in proportion to
 * what the menu had (`before`), and new flavours need `sizes`, with every price and quantity of this product.
 */
function relink(item: MenuItem, source: MenuItem, before: MenuItem | undefined, sync: Set<string>, edit?: QuantityEdit, sizes?: SizeEdit): MenuItem {
  let changed = false
  const groups = item.groups.map(group => {
    const origin = source.groups.find(g => g.linkId && (g.linkId === group.linkId || (sizes?.linkId === g.linkId && !!group.halves)
      || (group.linkId === undefined && g.options.some(o => group.options.some(m => m.id === o.id)))))
    if (!origin) return group
    const { linkId, label, halves } = origin
    const target = edit && edit.linkId === linkId
      ? { ...group, ...edit, options: "defaultLabel" in edit ? origin.options : group.options }
      : group
    const same = sync.has(linkId!)
    const { min, max, extraPrice, defaultLabel } = same ? origin : linkedRules(origin, target)
    check(extraPrice !== undefined || (max ?? 1) <= origin.options.length,
      `O grupo ${label} de ${item.name} precisa de pelo menos ${max} opções distintas.`)
    function options() {
      if (same) return origin!.options
      if (!halves) return origin!.options.map(o => pricedAs(o, group.options.find(m => m.id === o.id) ?? o))
      if (sizes?.linkId === linkId) return origin!.options.map((o, i) => ({ ...pricedAs(o, sizes!.options[i]),
        parts: o.parts.map((p, j) => ({ ...p, amount: sizes!.options[i].amounts[j] })) }))
      const added = origin!.options.find(o => !group.options.some(m => m.id === o.id))
      check(!added, `Informe o preço de ${added?.label} em cada tamanho: abra o grupo ${label} em Grupos.`)
      return carryOptions(origin!.options, before?.groups.find(g => g.linkId === linkId || g.halves)?.options ?? [], group.options)
    }
    const next: Group = { label, min, max, ...(extraPrice !== undefined ? { extraPrice } : {}),
      ...(defaultLabel ? { defaultLabel } : {}), ...(halves ? { halves } : {}), linkId,
      options: options() }
    changed ||= JSON.stringify(next) !== JSON.stringify(group)
    return next
  })
  if (!changed) return item
  check(new Set(groups.map(g => g.label.toLowerCase())).size === groups.length, `${item.name} já tem outro grupo com esse nome.`)
  check(positive({ ...item, groups }), `O preço final de ${item.name} deixaria de ser positivo.`)
  return { ...item, groups }
}

/**
 * Carries the published product's linked add-ons to every other product in the link, or to the unlinked product whose
 * add-ons it took. Names, ingredients, stations, limit and half pricing follow the source. Each product keeps its prices
 * and its quantity of each ingredient it already had on that add-on, unless `sync`, where the source's apply to all.
 */
function relinkExtras(item: MenuItem, source: MenuItem, sync: boolean): MenuItem {
  const linkId = source.extrasLinkId
  if (!linkId || item === source) return item
  const member = item.extrasLinkId === linkId
    || (item.extrasLinkId === undefined && item.extras.some(o => source.extras.some(s => s.id && s.id === o.id)))
  if (!member) return item
  const same = (a: Portion, b: Portion) => a.ingredientId !== undefined ? a.ingredientId === b.ingredientId : a.name === b.name
  const extras = source.extras.map(o => {
    const mine = item.extras.find(m => m.id === o.id)
    return { ...pricedAs(o, sync || !mine ? o : mine),
      parts: sync ? o.parts : o.parts.map(p => { const own = mine?.parts.find(q => same(q, p)); return own ? { ...p, amount: own.amount } : p }) }
  })
  const next = { ...item, extras, limit: source.limit, halfExtras: source.halfExtras, extrasLinkId: linkId }
  return JSON.stringify(next) === JSON.stringify(item) ? item : next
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

/** Prices of the channels that differ from the normal one. */
function channelPrices(input: unknown): MenuItem["prices"] {
  check(record(input), "Preços por canal inválidos.")
  const prices: MenuItem["prices"] = {}
  for (const source of channels) if (input[source] !== undefined) prices[source] = price(input[source])
  return prices
}
/** Left out of the option when there is none, as in every menu published before they existed. */
const optionPrices = (input: unknown) => {
  const prices = input === undefined ? undefined : changedPrices(undefined, channelPrices(input))
  return prices ? { prices } : {}
}

function bounded(value: unknown, low: number, high: number) {
  check(typeof value === "number" && Number.isInteger(value) && value >= low && value <= high,
    `Informe uma quantidade entre ${low} e ${high}.`)
  return value
}

function destination(value: unknown, allowed: Set<Station>): Station {
  check(typeof value === "string" && allowed.has(value), "Estação arquivada ou inexistente. Escolha outra.")
  return value
}

function list(value: unknown, max: number): unknown[] {
  check(Array.isArray(value) && value.length <= max, "Lista inválida ou muito grande.")
  return value
}

function unique(values: string[]) {
  check(new Set(values.map(v => v.toLowerCase())).size === values.length, "Há nomes ou itens repetidos.")
}

function quantity(amount: unknown) {
  check(typeof amount === "number" && amount > 0 && amount <= 100000 && Number(amount.toFixed(3)) === amount, "Quantidade inválida.")
  return amount
}

/** `removals`: option and add-on recipes may mark parts removable; base recipes use the product's list instead. */
function recipe(input: unknown, primary: Station, allowed: Set<Station>, removals = false) {
  const parts = list(input, 80).map((raw): Portion => {
    check(record(raw), "Ingrediente inválido.")
    const { unit } = raw
    const amount = quantity(raw.amount)
    check(unit === "porção" || unit === "un" || unit === "g" || unit === "ml", "Unidade inválida.")
    const { ingredientId } = raw
    check(ingredientId === undefined || (typeof ingredientId === "number" && Number.isInteger(ingredientId) && ingredientId > 0),
      "Ingrediente inválido.")
    check(raw.removable === undefined || typeof raw.removable === "boolean", "Ingrediente inválido.")
    return { ...(ingredientId === undefined ? {} : { ingredientId }), name: text(raw.name), station: destination(raw.station ?? primary, allowed), amount, unit,
      ...(removals && raw.removable === true ? { removable: true } : {}) }
  })
  unique(parts.map(part => part.name))
  return parts
}

/** Option IDs a linked group may reuse: those of the same link in other products, or of an unlinked group it is linking. */
function lendable(others: MenuItem[], linkId: string) {
  const ids = new Set<string>()
  for (const group of others.flatMap(item => item.groups)) {
    if (group.linkId === undefined || group.linkId === linkId) for (const o of group.options) if (o.id) ids.add(o.id)
  }
  return ids
}

/** Add-on IDs a linked product may reuse: those of the same link, or of an unlinked product it is linking. */
function lendableExtras(others: MenuItem[], linkId: string) {
  return new Set(others.filter(item => item.extrasLinkId === undefined || item.extrasLinkId === linkId)
    .flatMap(item => item.extras.flatMap(o => o.id ? [o.id] : [])))
}

function updateProduct(input: Record<string, unknown>, previous: MenuItem | undefined, others: MenuItem[], allowed: Set<Station>): MenuItem {
  const name = text(input.name)
  const category = text(input.category)
  const station = destination(input.station, allowed)
  const availability = input.availability
  check(availability === "active" || availability === "soldOut" || availability === "archived", "Disponibilidade inválida.")
  const minutes = input.minutes
  check(minutes === null || (typeof minutes === "number" && Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440), "Tempo de preparo inválido.")
  const prices = channelPrices(input.prices)
  const item = previous ?? identify({ name, category, station, base: 0, groups: [], parts: [], removable: [], limit: 0, extras: [] })
  const parts = recipe(input.parts, station, allowed)
  const removable = list(input.removable ?? [], 80).map(text)
  check(removable.every(label => parts.some(p => p.name === label)), "Retirada sem ingrediente correspondente.")
  const ids = new Set([...item.extras, ...item.groups.flatMap(g => g.options)].map(o => o.id))
  // Each option ID appears once per product: one of its own, or one lent by the link its group joins.
  const seen = new Set<string>()
  function options(value: unknown, lent?: Set<string>): Option[] {
    const parsed = list(value, 80).map(raw => {
      check(record(raw), "Opção inválida.")
      const id = raw.id ?? randomUUID()
      check(typeof id === "string" && !seen.has(id) && (raw.id === undefined || ids.delete(id) || !!lent?.has(id)), "Identificador de opção inválido.")
      seen.add(id)
      const override = record(input.optionPrices) ? input.optionPrices[id] : undefined
      return { id, label: text(raw.label), price: price(override ?? raw.price), ...optionPrices(raw.prices),
        ...(raw.station !== undefined ? { station: destination(raw.station, allowed) } : {}),
        parts: recipe(raw.parts, station, allowed, true) }
    })
    unique(parsed.map(o => o.label))
    return parsed
  }
  const groups = list(input.groups ?? item.groups, 30).map((raw): Group => {
    check(record(raw), "Grupo inválido.")
    const label = text(raw.label)
    check(!/^[+#@-]/.test(label) && !(label in Object.prototype), "Nome de grupo reservado.")
    const linkId = raw.linkId
    check(linkId === undefined || (typeof linkId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(linkId)), "Vínculo de grupo inválido.")
    const choices = options(raw.options, linkId ? lendable(others, linkId) : undefined)
    check(choices.length, "Inclua pelo menos uma opção em cada grupo.")
    check(raw.halves === undefined || typeof raw.halves === "boolean", "Grupo inválido.")
    const halves = raw.halves === true
    // A halves group is chosen once per half, always one flavour each.
    check(!halves || raw.extraPrice === undefined, "Meio a meio não permite repetição por quantidade.")
    const extraPrice = raw.extraPrice === undefined ? undefined : price(raw.extraPrice)
    const max = halves ? 1 : bounded(raw.max ?? 1, 1, extraPrice === undefined ? choices.length : 80)
    const min = halves ? 1 : bounded(raw.min ?? 1, 0, max)
    const defaultLabel = raw.defaultLabel === undefined ? undefined : text(raw.defaultLabel)
    check(!defaultLabel || (allowsDefault({ min, max, extraPrice }) && choices.some(o => o.label === defaultLabel)), "Opção padrão inválida.")
    return { label, options: choices, min, max, ...(extraPrice !== undefined ? { extraPrice } : {}),
      ...(defaultLabel ? { defaultLabel } : {}), ...(linkId ? { linkId } : {}), ...(halves ? { halves } : {}) }
  })
  // Halves are stored on order lines under these keys, so they cannot also name another group.
  check(groups.filter(g => g.halves).length <= 1, "Use um só grupo meio a meio por produto.")
  check(!groups.some(g => g.halves) || !groups.some(g => halfKeys.includes(g.label as typeof halfKeys[number])),
    "Com um grupo meio a meio, os nomes 1ª metade e 2ª metade ficam reservados.")
  unique(groups.map(group => group.label))
  unique(groups.flatMap(group => group.linkId ? [group.linkId] : []))
  // Without new add-ons the link stays as it was; sending add-ons without a link unlinks them.
  const extrasLink = input.extras === undefined && input.extrasLinkId === undefined ? item.extrasLinkId : input.extrasLinkId
  check(extrasLink === undefined || (typeof extrasLink === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(extrasLink)), "Vínculo de adicionais inválido.")
  const extras = options(input.extras ?? item.extras, extrasLink ? lendableExtras(others, extrasLink) : undefined)
  const extrasLinkId = extras.length ? extrasLink : undefined
  const halfExtras = input.halfExtras === undefined ? usesHalves(item) : input.halfExtras
  check(typeof halfExtras === "boolean", "Formato de adicionais inválido.")
  const limit = extras.length ? bounded(input.limit ?? item.limit, 1, 30) : 0
  // It leaves with the product, so it has no station of its own.
  const packaging = recipe(list(input.packaging ?? item.packaging ?? [], 20).map(raw => record(raw) ? { ...raw, station } : raw), station, allowed)
  const cooked = new Set([parts, ...[...extras, ...groups.flatMap(g => g.options)].map(o => o.parts)].flat().map(p => ingredientKey(p.name, p.unit)))
  const twice = packaging.find(p => cooked.has(ingredientKey(p.name, p.unit)))
  check(!twice, (twice?.name ?? "") + " está na receita e na embalagem. Tire da receita, senão sai do estoque duas vezes.")
  const routes = list(input.routes ?? [], allowed.size).map(value => destination(value, allowed))
  unique(routes)
  const components = list(input.components ?? [], 20).map(raw => {
    check(record(raw), "Componente inválido.")
    return { productId: text(raw.productId), quantity: bounded(raw.quantity, 1, 50) }
  })
  unique(components.map(c => c.productId))
  check(parts.length || groups.length || components.length, "Inclua uma receita, grupo ou componente.")
  const base = price(input.base)
  check(positive({ base, prices, groups }), "O preço final deve ser positivo em todos os canais.")
  // Only combos carry components; an empty list is left out so "is a combo" checks read true only for combos.
  return { ...item, name, category, station, availability, minutes, base, prices, parts, removable, groups, extras,
    packaging: packaging.length ? packaging : undefined,
    components: components.length ? components : undefined, routes, limit, halfExtras, extrasLinkId }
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

/** Links whose prices and quantity rules the publishing product applies to every product in the link. The flag is not stored. */
function samePrices(groups: unknown) {
  return new Set(Array.isArray(groups) ? groups.flatMap(g => record(g) && g.samePrices === true && typeof g.linkId === "string" ? [g.linkId] : []) : [])
}

type QuantityEdit = { linkId: string; min: number; max: number; extraPrice: number; defaultLabel?: string }

/** The group editor can set serving sizes for siblings in the same revision. These instructions never enter the snapshot. */
function quantityEdits(raw: unknown, source: MenuItem, items: MenuItem[]) {
  const edits = new Map<string, QuantityEdit>()
  for (const entry of list(raw ?? [], items.length)) {
    check(record(entry), "Quantidade de grupo inválida.")
    const { linkId, productId } = entry
    const target = items.find(i => i.id === productId)
    const group = source.groups.find(g => g.linkId === linkId && !g.halves)
    check(typeof linkId === "string" && target && target.id !== source.id && !edits.has(target.id) && group
      && target.groups.some(g => g.linkId === linkId && !g.halves), "Confira os produtos vinculados ao grupo.")
    const max = bounded(entry.max, 1, 80)
    const edit: QuantityEdit = { linkId, max, min: bounded(entry.min, 0, max), extraPrice: price(entry.extraPrice) }
    if (entry.defaultLabel !== undefined) {
      const label = entry.defaultLabel === null ? undefined : text(entry.defaultLabel)
      check(!label || (allowsDefault(edit) && group.options.some(o => o.label === label)), "Opção padrão inválida.")
      edit.defaultLabel = label
    }
    edits.set(target.id, edit)
  }
  return edits
}

type SizeEdit = { linkId: string; options: SizeValues[] }

/**
 * Prices and quantities of the other sizes in a shared halves group, by position in the published group. A size whose
 * halves group is not in the link yet joins it, whatever its options were.
 */
function sizeEdits(raw: unknown, source: MenuItem, items: MenuItem[]) {
  const edits = new Map<string, SizeEdit>()
  for (const entry of list(raw ?? [], items.length)) {
    check(record(entry), "Tamanho inválido.")
    const { linkId, productId } = entry
    const target = items.find(i => i.id === productId)
    const group = source.groups.find(g => g.linkId === linkId && g.halves)
    check(typeof linkId === "string" && target && target.id !== source.id && !edits.has(target.id) && group
      && target.groups.some(g => g.halves), "Confira os produtos que compartilham os sabores.")
    const options = list(entry.options, 80).map((value, i): SizeValues => {
      check(record(value), "Tamanho inválido.")
      const amounts = list(value.amounts, 80).map(quantity)
      check(amounts.length === group.options[i]?.parts.length, "Confira os sabores de " + target.name + ".")
      return { price: price(value.price), ...optionPrices(value.prices), amounts }
    })
    check(options.length === group.options.length, "Confira os sabores de " + target.name + ".")
    edits.set(target.id, { linkId, options })
  }
  return edits
}

/** Combos point at individual products of the same menu. */
function checkCombos(items: MenuItem[]) {
  for (const parent of items) {
    for (const component of parent.components ?? []) {
      const child = items.find(i => i.id === component.productId)
      check(child && child !== parent && !child.components?.length, "Use produtos individuais como componentes do combo.")
    }
  }
}

/** Option IDs from another copy that become the ones used here for the same option of the same product. */
function adoptOptions(pairs: [incoming: MenuItem, here: MenuItem][], incoming: MenuItem[], here: MenuItem[]) {
  const idsOf = (items: MenuItem[]) => new Set(items.flatMap(item => [...item.groups.flatMap(g => g.options), ...item.extras]).map(o => o.id))
  const known = idsOf(here), arriving = idsOf(incoming)
  const ids = new Map<string | undefined, string>()
  const taken = new Set<string>()
  const pair = (from: Option[], to: Option[] = []) => {
    for (const option of from) {
      const same = to.find(o => o.label.toLowerCase() === option.label.toLowerCase())?.id
      // Each ID moves once, and never onto one the copy already uses for another option.
      if (!same || known.has(option.id) || ids.has(option.id) || arriving.has(same) || taken.has(same)) continue
      ids.set(option.id, same)
      taken.add(same)
    }
  }
  for (const [item, match] of pairs) {
    for (const group of item.groups) pair(group.options, match.groups.find(g => g.label.toLowerCase() === group.label.toLowerCase())?.options)
    pair(item.extras, match.extras)
  }
  return (option: Option): Option => ({ ...option, id: ids.get(option.id) ?? option.id })
}

/** Two names in the copy can be one ingredient here, after a merge. Their amounts add up, as when merging. */
const joinPortions = (parts: Portion[]) => parts.reduce<Portion[]>((list, part) => {
  const same = list.find(p => p.ingredientId === part.ingredientId)
  if (same) same.amount = Math.min(100000, Math.round((same.amount + part.amount) * 1000) / 1000)
  else list.push({ ...part })
  return list
}, [])

/**
 * Publishes the menu of another copy of Primos as one new revision. Products and options with the same name keep the
 * IDs they have here. Products only this computer has stay, archived. Ingredients match by name and unit, so tracked
 * ones keep their balance; new ones start untracked. The caller checks the shape of `copy` and brings its stations.
 */
export async function importMenu(tx: Prisma.TransactionClient, copy: MenuItem[],
  stationsOf: (items: MenuItem[]) => Promise<Map<Station, Station>>, deviceId: string) {
  await lockService(tx)
  const { version, items: here } = await currentMenu(tx)
  const sold = (list: MenuItem[]) => list.filter(item => item.availability !== "archived")
  const components = new Set(sold(copy).flatMap(item => item.components ?? []).map(c => c.productId))
  const incoming = copy.filter(item => item.availability !== "archived" || components.has(item.id))
    .map(item => joinHalves(mapPortions(item, part => ({ ...mergeSizes(part), ingredientId: undefined }))))
  check(sold(incoming).length, "Esta cópia não tem produtos.")
  unique(incoming.map(item => item.name))
  unique(incoming.map(item => item.id))

  const stations = await stationsOf(incoming)
  const at = (id: Station) => stations.get(id) ?? id
  const ids = adoptIds(incoming, here, item => item.name.toLowerCase())
  const product = (id: string) => {
    const own = ids.get(id)
    check(own, "Combo com produto que não está na cópia.")
    return own
  }
  const matches = new Map(here.map(item => [item.id, item]))
  const adopted = adoptOptions(incoming.flatMap((item): [MenuItem, MenuItem][] => {
    const match = matches.get(product(item.id))
    return match ? [[item, match]] : []
  }), incoming, here)
  const option = (o: Option): Option => ({ ...adopted(o), ...(o.station ? { station: at(o.station) } : {}) })
  const moved = incoming.map(item => mapPortions({ ...item, id: product(item.id), station: at(item.station),
    ...(item.routes ? { routes: [...new Set(item.routes.map(at))] } : {}),
    ...(item.components ? { components: item.components.map(c => ({ ...c, productId: product(c.productId) })) } : {}),
    groups: item.groups.map(g => ({ ...g, options: g.options.map(option) })), extras: item.extras.map(option),
  }, part => ({ ...part, station: at(part.station) })))

  const before = await tx.ingredient.count()
  const linked = (await resolveIngredients(tx, moved)).map(item => {
    const joined = (o: Option) => ({ ...o, parts: joinPortions(o.parts) })
    const parts = joinPortions(item.parts)
    return { ...item, parts, ...(item.packaging ? { packaging: joinPortions(item.packaging) } : {}), groups: item.groups.map(g => ({ ...g, options: g.options.map(joined) })), extras: item.extras.map(joined),
      removable: [...new Set(item.removable)].filter(label => parts.some(p => p.name === label)) }
  })
  const allowed = new Set((await tx.station.findMany({ where: { archivedAt: null }, select: { id: true } })).map(s => s.id))
  const imported = linked.map(item => {
    try { return updateProduct(item, item, linked.filter(other => other !== item), allowed) } catch (error) {
      throw error instanceof MenuInvalid ? new MenuInvalid(item.name + ": " + error.message) : error
    }
  })
  const own = new Set(imported.map(item => item.id))
  const absent = here.filter(item => !own.has(item.id))
  // Stored as JSON, which drops undefined fields.
  const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value))
  const items = plain<MenuItem[]>([...imported, ...absent.map((item): MenuItem => ({ ...item, availability: "archived" }))])
  checkCombos(items)

  const changed = !isDeepStrictEqual(items, here)
  if (changed) {
    await tx.menuRevision.create({ data: { version: version + 1, deviceId, items } })
    await bump(tx)
  }
  // Older revisions leave out optional fields, so both sides are compared as publishing writes them.
  const altered = (item: MenuItem) => {
    const match = matches.get(item.id)
    if (!match) return false
    try { return !isDeepStrictEqual(plain(item), plain(updateProduct(match, match, here.filter(other => other !== match), allowed))) } catch { return true }
  }
  const tracked = await tx.ingredient.findMany({ where: { tracked: true, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } })
  return { current: sold(here).length, copy: sold(imported).length, changed, ingredients: await tx.ingredient.count() - before,
    added: imported.filter(item => !matches.has(item.id)).length, altered: imported.filter(altered).length, retired: sold(absent).map(item => item.name),
    /** Tracked in Estoque and no longer used by any recipe, for example because the copy measures them in another unit. */
    unused: tracked.filter(({ id }) => usesIngredient(sold(here), id) && !usesIngredient(sold(items), id)).map(row => row.name) }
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
    const allowed = new Set((await tx.station.findMany({ where: { archivedAt: null }, select: { id: true } })).map(s => s.id))
    check(product.id === undefined || previous, "Produto não encontrado.")
    const next = (await resolveIngredients(tx, [updateProduct(product, previous, items.filter(item => item !== previous), allowed)]))[0]
    // Names that differ only in case or accents resolve to the same catalog ingredient.
    for (const list of lists(next)) unique(list.map(p => String(p.ingredientId)))
    check(!items.some(item => item !== previous && item.name.toLowerCase() === next.name.toLowerCase()), "Nome de produto já utilizado.")
    const sync = samePrices(product.groups)
    const quantities = quantityEdits(product.groupQuantities, next, items)
    const sizes = sizeEdits(product.groupSizes, next, items)
    const updated = (previous ? items.map(item => item === previous ? next : item) : [...items, next])
      .map(item => item === next ? item : relinkExtras(relink(item, next, previous, sync, quantities.get(item.id), sizes.get(item.id)), next, product.extrasSamePrices === true))
    checkCombos(updated)
    await tx.menuRevision.create({ data: { version: version + 1, deviceId, items: updated } })
    return { version: version + 1, items: updated }
  })
}

export type MenuContext = { version: number; items: MenuItem[]; stations: StationInfo[]
  /** The menu as it was published in an earlier version. */
  published: (version: number) => Promise<MenuItem[] | undefined> }
export type MenuProposal = { changes: ProductChange[]; problems?: ReviewProblem[]; sheet?: MenuReview["sheet"]
  /** Recorded in the audit when applied. */
  action: string }

/**
 * Reviews changes to many products, or publishes them all as one revision when `digest` names a review of the same
 * changes to the same version. Nothing is written while reviewing, and any problem keeps everything as it is.
 */
export async function changeMenu(audit: Audit, propose: (menu: MenuContext) => Promise<MenuProposal>, digest?: string): Promise<MenuReview> {
  return db.$transaction(async tx => {
    if (digest) await lockService(tx)
    const { version, items } = await currentMenu(tx)
    const rows = await tx.station.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }] })
    const stations = rows.map(({ id, name, archivedAt }) => ({ id, name, archived: archivedAt !== null }))
    const { changes, problems: found = [], sheet, action } = await propose({ version, items, stations, published: async wanted => {
      const revision = await tx.menuRevision.findUnique({ where: { version: wanted }, select: { items: true } })
      return revision?.items as MenuItem[] | undefined
    } })
    const applied = applyChanges(items, changes, randomUUID)
    const problems = [...found, ...applied.problems]
    const before = new Map(items.map(item => [item.id, item]))
    const allowed = new Set(stations.filter(s => !s.archived).map(s => s.id))
    const asked = new Map(changes.flatMap(change => change.id === undefined ? [] : [[change.id, change]]))
    const added = changes.filter(change => change.id === undefined)
    const next = applied.items.map((item, i) => {
      if (item === before.get(item.id)) return item
      try { return updateProduct(item, item, applied.items.filter(other => other !== item), allowed) } catch (error) {
        if (!(error instanceof MenuInvalid)) throw error
        const line = (before.has(item.id) ? asked.get(item.id) : added[i - items.length])?.lines?.[0]
        problems.push({ ...(line ? { line } : {}), product: item.name, message: error.message })
        return item
      }
    })
    const touched = next.filter(item => item !== before.get(item.id))
    const nameOf = (id: Station) => stations.find(s => s.id === id)?.name ?? id
    const products = touched.map(item => ({ id: item.id, name: before.get(item.id)?.name ?? item.name, added: !before.has(item.id),
      linked: before.has(item.id) && !asked.has(item.id), changes: describe(before.get(item.id), item, nameOf) }))
    const review: MenuReview = { version, products, problems, ...(sheet ? { sheet } : {}),
      digest: createHash("sha256").update(JSON.stringify([version, changes, products.map(p => [p.added, p.changes])])).digest("hex") }
    if (!digest) return review
    if (digest !== review.digest) throw new MenuConflict()
    check(!problems.length, "Corrija os problemas antes de publicar.")
    check(touched.length, "Nada para alterar.")
    const resolved = await resolveIngredients(tx, touched)
    for (const list of resolved.flatMap(lists)) unique(list.map(p => String(p.ingredientId)))
    const saved = new Map(resolved.map(item => [item.id, item]))
    const published = next.map(item => saved.get(item.id) ?? item)
    checkCombos(published)
    await tx.menuRevision.create({ data: { version: version + 1, deviceId: audit.deviceId, items: published } })
    const count = products.filter(p => p.added).length
    await audited(tx, audit, action, "Versão " + (version + 1), `${touched.length - count} alterados, ${count} novos`)
    await bump(tx)
    return { ...review, version: version + 1 }
  })
}
