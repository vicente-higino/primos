import { z } from "zod"
import { units } from "../../src/stock.ts"
import { publishAreas } from "../areas.ts"
import { findByPhone, findCustomers, saveCustomer } from "../customers.ts"
import { ordersChanged } from "../live.ts"
import { createIngredient, editIngredient, frequentProducts, mergeIngredient, publish, setIngredientHidden } from "../menu.ts"
import { ingredientCatalog, ingredientEntries, setIngredientAvailability, setIngredientHighlight, stockMenu } from "../stock.ts"
import { kioskMenu } from "../terminals.ts"
import { key, point, source, station, version } from "./common.ts"
import { forbidden, loopbackHosts, operator, parse, peer, readJson, type Api } from "./context.ts"

const parts = z.array(z.object({
  ingredientId: z.int().positive().optional(), name: z.string(), unit: z.enum(units), amount: z.number(), station: station.optional(),
  removable: z.boolean().optional(),
})).max(80)
const options = z.array(z.object({
  id: z.string().optional(), label: z.string(), price: z.number(), station: station.optional(), parts,
})).max(80)
const publication = z.object({
  version,
  product: z.object({
    id: z.string().optional(), name: z.string(), category: z.string(), station,
    availability: z.enum(["active", "soldOut", "archived"]), minutes: z.int().nullable(),
    base: z.number(), prices: z.partialRecord(source, z.number()), parts,
    removable: z.array(z.string()).optional(), routes: z.array(station).optional(),
    extras: options.optional(), halfExtras: z.boolean().optional(), limit: z.int().optional(),
    optionPrices: z.record(z.string(), z.number()).optional(),
    extrasLinkId: z.string().optional(), extrasSamePrices: z.boolean().optional(),
    groupQuantities: z.array(z.object({
      linkId: z.string(), productId: z.string(), min: z.int().min(0).max(80), max: z.int().min(1).max(80),
      extraPrice: z.number().min(0).max(99999), defaultLabel: z.string().max(100).nullable().optional(),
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
    id: key.optional(), version: version.optional(), name: z.string(), phone: z.string(),
    addresses: z.array(z.object({ label: z.string(), address: z.string(), reference: z.string(), point: point.optional() })).max(12),
  }) }),
])
const plan = z.object({
  version, feeCents: version, minutes: z.int(),
  areas: z.array(z.object({
    id: z.string(), name: z.string(), active: z.boolean(), points: z.array(point),
    feeCents: version.nullable(), minutes: z.int().nullable(),
  })).max(100),
})

export function registerCatalog(app: Api) {
  app.get("/api/menu", async c => {
    const { device, access } = c.var
    const kiosk = device.terminal === "Kiosk"
    if (!kiosk && !access?.["orders.view"] && !access?.["orders.create"]) forbidden()
    const menu = await stockMenu()
    if (kiosk) return c.json({ version: menu.version, stockVersion: menu.stockVersion, items: kioskMenu(menu.items), canEdit: false })
    const canEdit = !device.terminal && !!access?.["menu.edit"] && loopbackHosts.has(peer(c))
    return c.json({ ...menu, canEdit, ...(canEdit ? { ingredients: await ingredientCatalog() } : {}) })
  })
  // Product ids only, for the first screen of Novo pedido.
  app.get("/api/menu/frequent", async c => {
    operator(c, "orders.create")
    return c.json({ products: await frequentProducts() })
  })
  app.post("/api/menu", async c => {
    const { deviceId } = operator(c, "menu.edit", true)
    if (!loopbackHosts.has(peer(c)))
      return c.json({ error: "Use o painel geral no computador do servidor." }, 403)
    const body = parse(publication, await readJson(c), "Produto inválido.")
    const menu = await publish(body, deviceId)
    ordersChanged()
    return c.json({ ...menu, canEdit: true })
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
      // A KDS screen picks only its own station's summary; kitchen roles and Cardápio may pick any station.
      if (device.station ? device.station !== body.station : !access?.["ingredients.availability"] && !access?.["menu.edit"]) forbidden()
      await setIngredientHighlight(body.id, body.station, body.highlighted, audit)
    } else if (body.action === "availability") {
      if (!device.station && !access?.["ingredients.availability"]) forbidden()
      await setIngredientAvailability(body.id, body.available, audit)
    } else {
      operator(c, "menu.edit", true)
      if (!loopbackHosts.has(peer(c))) return c.json({ error: "Use o painel geral no computador do servidor." }, 403)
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
