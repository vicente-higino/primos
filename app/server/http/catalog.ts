import { z } from "zod"
import { bulkChanges, maxProducts, maxSheetBytes, priceTargets, type PriceTarget } from "../../src/menuChanges.ts"
import { pinLimit, pinLines } from "../../src/shortcuts.ts"
import { units } from "../../src/stock.ts"
import { addressDetails, addressLimit } from "../../src/customers.ts"
import { publishAreas } from "../areas.ts"
import { findByPhone, findCustomers, saveCustomer } from "../customers.ts"
import { ordersChanged } from "../live.ts"
import { changeMenu, createIngredient, editIngredient, currentMenu, frequentProducts, mergeIngredient, publish, setIngredientHidden } from "../menu.ts"
import { proposeSheet, writeSheet } from "../menuSheet.ts"
import { changeShortcuts, menuShortcuts } from "../shortcuts.ts"
import { screenStations } from "../../src/stations.ts"
import { stationList } from "../stations.ts"
import { ingredientCatalog, ingredientEntries, setIngredientAvailability, setIngredientHighlight, stockMenu } from "../stock.ts"
import { kioskMenu } from "../terminals.ts"
import { key, point, source, station, version } from "./common.ts"
import { forbidden, InputError, operator, parse, readBounded, readJson, trusted, type Api, type RequestContext } from "./context.ts"

const parts = z.array(z.object({
  ingredientId: z.int().positive().optional(), name: z.string(), unit: z.enum(units), amount: z.number(), station: station.optional(),
  removable: z.boolean().optional(),
})).max(80)
const options = z.array(z.object({
  id: z.string().optional(), label: z.string(), price: z.number(), prices: z.partialRecord(source, z.number()).optional(), station: station.optional(), parts,
})).max(80)
const publication = z.object({
  version,
  product: z.object({
    id: z.string().optional(), name: z.string(), category: z.string(), station,
    availability: z.enum(["active", "soldOut", "archived"]), minutes: z.int().nullable(),
    base: z.number(), prices: z.partialRecord(source, z.number()), parts, packaging: parts.optional(),
    removable: z.array(z.string()).optional(), routes: z.array(station).optional(),
    extras: options.optional(), halfExtras: z.boolean().optional(), limit: z.int().optional(),
    optionPrices: z.record(z.string(), z.number()).optional(),
    extrasLinkId: z.string().optional(), extrasSamePrices: z.boolean().optional(),
    groupQuantities: z.array(z.object({
      linkId: z.string(), productId: z.string(), min: z.int().min(0).max(80), max: z.int().min(1).max(80),
      extraPrice: z.number().min(0).max(99999), defaultLabel: z.string().max(100).nullable().optional(),
    })).optional(),
    groupSizes: z.array(z.object({
      linkId: z.string(), productId: z.string(),
      options: z.array(z.object({ price: z.number(), prices: z.partialRecord(source, z.number()).optional(), amounts: z.array(z.number()).max(80) })).max(80),
    })).optional(),
    groups: z.array(z.object({
      label: z.string(), options, min: z.int().optional(), max: z.int().optional(), defaultLabel: z.string().optional(),
      linkId: z.string().optional(), samePrices: z.boolean().optional(), halves: z.boolean().optional(),
      extraPrice: z.number().min(0).max(99999).optional(),
    })).optional(),
    components: z.array(z.object({ productId: z.string(), quantity: z.int() })).optional(),
  }),
})
const ingredient = z.discriminatedUnion("action", [
  z.object({ action: z.literal("availability"), id: key, available: z.boolean() }),
  z.object({ action: z.literal("edit"), id: key, name: z.string().max(100), unit: z.enum(units), menuVersion: version }),
  z.object({ action: z.literal("create"), name: z.string().max(100), unit: z.enum(units) }),
  z.object({ action: z.literal("merge"), id: key, into: key, menuVersion: version }),
  z.object({ action: z.literal("hide"), id: key, hidden: z.boolean() }),
  z.object({ action: z.literal("highlight"), id: key, station, highlighted: z.boolean() }),
])
const customer = z.discriminatedUnion("action", [
  z.object({ action: z.literal("search"), query: z.string(), offset: version.optional() }),
  z.object({ action: z.literal("phone"), phone: z.string().max(24) }),
  z.object({ action: z.literal("save"), profile: z.object({
    id: key.optional(), version: version.optional(), name: z.string(), phone: z.string(), shared: z.boolean().optional(),
    addresses: z.array(z.object({ label: z.string(), address: z.string(), reference: z.string(), point: point.optional(),
      ...Object.fromEntries(addressDetails.map(name => [name, z.string().max(240).optional()])) as Record<typeof addressDetails[number], z.ZodOptional<z.ZodString>> })).max(addressLimit),
  }) }),
])
const plan = z.object({
  version, feeCents: version, minutes: z.int(),
  areas: z.array(z.object({
    id: z.string(), name: z.string(), active: z.boolean(), points: z.array(point),
    feeCents: version.nullable(), minutes: z.int().nullable(),
  })).max(100),
})

const digest = z.string().regex(/^[0-9a-f]{64}$/)
const cents = (low: number) => z.number().min(low).max(99999).refine(value => Number(value.toFixed(2)) === value)
const targets = z.array(z.enum(Object.keys(priceTargets) as PriceTarget[])).min(1).max(4)
const bulk = z.strictObject({
  ids: z.array(z.string().max(64)).min(1).max(maxProducts),
  edit: z.strictObject({
    category: z.string().trim().min(1).max(100).optional(), station: station.optional(), availability: z.enum(["active", "soldOut"]).optional(),
    price: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("percent"), value: z.number().min(-100).max(1000), targets, source: source.optional() }),
      z.strictObject({ kind: z.literal("amount"), value: cents(-99999), targets, source: source.optional() }),
      z.strictObject({ kind: z.literal("fixed"), value: cents(0), source: source.optional() }),
      z.strictObject({ kind: z.literal("normal"), source, targets }),
    ]).optional(),
  }).refine(edit => Object.values(edit).some(value => value !== undefined)),
  digest: digest.optional(),
})
const sheetFile = z.strictObject({ format: z.enum(["csv", "xlsx"]), template: z.literal("1").optional() })
const sheetImport = z.strictObject({ digest: digest.optional() })

const shortcutName = z.string().transform(value => value.trim().replace(/\s+/g, " ")).pipe(z.string().min(2).max(40))
const shortcut = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("pin"), name: shortcutName, lines: z.array(z.strictObject({
    productId: z.string().max(64), name: z.string().max(200), quantity: z.int().min(1).max(99),
    changes: z.record(z.string().max(300), z.string().max(200)).refine(changes => Object.keys(changes).length <= 200),
    notes: z.string().trim().max(140).optional(),
  })).min(1).max(pinLines) }),
  z.strictObject({ action: z.literal("rename"), id: key, name: shortcutName }),
  z.strictObject({ action: z.literal("reorder"), ids: z.array(key).min(1).max(pinLimit) }),
  z.strictObject({ action: z.literal("remove"), id: key }),
])

function menuEditor(c: RequestContext) {
  operator(c, "menu.edit", true)
  if (!trusted(c)) throw new InputError("Use o painel geral no computador do servidor.", 403)
  return c.var.audit
}

export function registerCatalog(app: Api) {
  app.get("/api/menu", async c => {
    const { device, access } = c.var
    const kiosk = device.terminal === "Kiosk"
    if (!kiosk && !access?.["orders.view"] && !access?.["orders.create"]) forbidden()
    const menu = await stockMenu()
    if (kiosk) return c.json({ version: menu.version, stockVersion: menu.stockVersion, items: kioskMenu(menu.items), canEdit: false })
    const canEdit = !device.terminal && !!access?.["menu.edit"] && trusted(c)
    return c.json({ ...menu, canEdit, ...(canEdit ? { ingredients: await ingredientCatalog() } : {}) })
  })
  // Products and combinations for the first screen of Novo pedido.
  app.get("/api/menu/frequent", async c => {
    const { access } = operator(c, "orders.create")
    const [products, shortcuts] = await Promise.all([frequentProducts(), menuShortcuts()])
    return c.json({ products, shortcuts, canPin: access["menu.edit"] && !c.var.device.terminal })
  })
  // Pins add no product and no price, so any general screen may change them, not only the server's.
  app.post("/api/menu/shortcuts", async c => {
    const { actor, deviceId } = operator(c, "menu.edit", true)
    const shortcuts = await changeShortcuts(parse(shortcut, await readJson(c), "Confira a combinação."), { actor, deviceId })
    return c.json({ shortcuts, canPin: true })
  })
  app.post("/api/menu", async c => {
    const { deviceId } = operator(c, "menu.edit", true)
    if (!trusted(c))
      return c.json({ error: "Use o painel geral no computador do servidor." }, 403)
    const body = parse(publication, await readJson(c), "Produto inválido.")
    const menu = await publish(body, deviceId)
    ordersChanged()
    return c.json({ ...menu, canEdit: true })
  })
  // Without a digest these two only review. Sending back the digest of a review publishes exactly that.
  app.post("/api/menu/bulk", async c => {
    const audit = menuEditor(c)
    const { ids, edit, digest } = parse(bulk, await readJson(c), "Confira as alterações.")
    const review = await changeMenu(audit, async ({ items }) => {
      if (ids.some(id => !items.some(item => item.id === id))) throw new InputError("Um dos produtos não existe mais.", 409)
      return { changes: bulkChanges(items, ids, edit), action: "Cardápio alterado em lote" }
    }, digest)
    if (digest) ordersChanged()
    return c.json(review)
  })
  app.get("/api/menu/sheet", async c => {
    menuEditor(c)
    const { format, template } = parse(sheetFile, c.req.query())
    const [menu, stations] = await Promise.all([currentMenu(), stationList()])
    const file = await writeSheet({ ...menu, stations }, format, template === "1")
    return c.body(new Uint8Array(file), 200, { "content-type": format === "csv" ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
  })
  app.post("/api/menu/sheet", async c => {
    const audit = menuEditor(c)
    const { digest } = parse(sheetImport, c.req.query())
    const bytes = await readBounded(c.req.raw.body, maxSheetBytes, "O arquivo passa de 2 MB.")
    const review = await changeMenu(audit, menu => proposeSheet(bytes, menu), digest)
    if (digest) ordersChanged()
    return c.json(review)
  })
  // Kitchen roles and assigned KDS screens may mark ingredients Esgotado; editing stays with Cardápio.
  app.get("/api/ingredients", async c => {
    const { device, access } = c.var
    if (!device.station && !access?.["ingredients.availability"] && !access?.["menu.edit"]) forbidden()
    return c.json(await ingredientEntries())
  })
  app.post("/api/ingredients", async c => {
    const { device, access, audit } = c.var
    const body = parse(ingredient, await readJson(c), "Ingrediente inválido.")
    if (body.action === "highlight") {
      // A KDS screen picks only its own stations' summary; kitchen roles and Cardápio may pick any station.
      if (device.station ? !screenStations(device).includes(body.station) : !access?.["ingredients.availability"] && !access?.["menu.edit"]) forbidden()
      await setIngredientHighlight(body.id, body.station, body.highlighted, audit)
    } else if (body.action === "availability") {
      if (!device.station && !access?.["ingredients.availability"]) forbidden()
      await setIngredientAvailability(body.id, body.available, audit)
    } else {
      operator(c, "menu.edit", true)
      if (!trusted(c)) return c.json({ error: "Use o painel geral no computador do servidor." }, 403)
      if (body.action === "edit") await editIngredient(body, audit)
      else if (body.action === "create") await createIngredient(body, audit)
      else if (body.action === "merge") await mergeIngredient(body, audit)
      else await setIngredientHidden(body.id, body.hidden, audit)
    }
    ordersChanged()
    return c.json(await ingredientEntries())
  })
  app.post("/api/customers", async c => {
    // Cashier and Delivery terminals look up and save customers too; the access middleware keeps the Totem out.
    const { actor } = operator(c, "orders.create")
    const body = parse(customer, await readJson(c), "Cadastro inválido.")
    if (body.action === "search") return c.json(await findCustomers(body.query, body.offset ?? 0))
    if (body.action === "phone") return c.json(await findByPhone(body.phone))
    const saved = await saveCustomer(body.profile, actor)
    ordersChanged()
    return c.json(saved)
  })
  app.post("/api/areas", async c => {
    const { actor, deviceId } = operator(c, "delivery.areas", true)
    await publishAreas(parse(plan, await readJson(c)), { actor, deviceId })
    ordersChanged()
    return c.json({ ok: true })
  })
}
