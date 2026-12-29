import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { changeMenu, currentMenu, publish } from "../server/menu.ts"
import { proposeSheet, writeSheet } from "../server/menuSheet.ts"
import { correctOrder, saveOrder } from "../server/orders.ts"
import { stationList } from "../server/stations.ts"
import type { MenuItem, Option } from "../src/catalog.ts"
import { channelItems } from "../src/channelPrices.ts"
import { parseCsv, toCsv } from "../src/csv.ts"
import type { OrderSource } from "../src/domain.ts"
import { joinFlavours, published, sizeValues } from "../src/flavours.ts"
import { draftTotal } from "../src/recipes.ts"
import { audit, isolated, setup, unlinked } from "./operations.ts"

// Options with a price of their own in a sales channel: publishing, linked sizes, orders, corrections and the spreadsheet.
// Fresh, migrated verify_ database, PRIMOS_TEST=1.

const names = ["Pizza Gigante 45cm", "Pizza Média 30cm"], linkId = "test-canais-01"
const byName = async (name: string) => (await currentMenu()).items.find(i => i.name === name)!
const load = () => Promise.all(names.map(byName))
const halves = (item: MenuItem) => item.groups.find(g => g.halves)!
const flavour = (item: MenuItem, label: string) => halves(item).options.find(o => o.label === label)!
const save = async (product: Record<string, unknown>) => publish({ version: (await currentMenu()).version, product }, "test")
const withOptions = (item: MenuItem, options: Option[]) => ({ ...item, groups: item.groups.map(g => g.halves ? { ...g, linkId, options } : g) })
const halfway = { "1ª metade": "Calabresa", "2ª metade": "Mussarela" }

const cents = (value: number) => Math.round(value * 100) / 100

async function order(source: OrderSource, item: MenuItem, changes: Record<string, string>, quantity = 1) {
  const { version, items } = await currentMenu(), now = new Date().toISOString(), lines = [{ id: randomUUID(), productId: item.id, name: item.name, quantity, changes, stations: [] }]
  return { id: randomUUID(), menuVersion: version, customer: "Teste", orderType: "Pickup" as const, createdAt: now, promisedAt: now, status: "new" as const, source,
    total: draftTotal(lines, channelItems(items, source)), lines }
}

test("options cost what their channel says", { skip: !isolated }, async t => {
  await setup(unlinked)
  const first = await currentMenu(), start = await load(), base = start[1].base
  const drink = Object.fromEntries(start[1].groups.filter(g => !g.halves && (g.min ?? 1) > 0 && !g.defaultLabel && (g.max ?? 1) === 1).map(g => [g.label, g.options[0].label]))
  const old = await saveOrder(await order("WhatsApp", start[1], { ...drink, ...halfway }), audit, false)

  await t.test("sizes are joined with their own prices by channel, and a link keeps them apart", async () => {
    const lists = joinFlavours(start.map(item => ({ item, group: halves(item) })), new Map()).map(published)
    lists[0].find(o => o.label === "Calabresa")!.prices = { iFood: 40 }
    lists[1].find(o => o.label === "Calabresa")!.prices = { iFood: 25, WhatsApp: 22 }
    await save({ ...withOptions(start[0], lists[0]), groupSizes: [{ productId: start[1].id, linkId, options: sizeValues(lists[1]) }] })
    let [big, medium] = await load()
    assert.deepEqual([flavour(big, "Calabresa").prices, flavour(medium, "Calabresa").prices], [{ iFood: 40 }, { iFood: 25, WhatsApp: 22 }])
    assert.ok(!("prices" in flavour(medium, "Atum")), "nothing is stored for the others")
    // A rename from one size reaches both and leaves every price.
    await save(withOptions(big, halves(big).options.map(o => o.label === "Atum" ? { ...o, label: "Atum especial", prices: { Phone: 50 } } : o)))
    ;[big, medium] = await load()
    assert.deepEqual([flavour(big, "Atum especial").prices, flavour(medium, "Atum especial").prices], [{ Phone: 50 }, undefined])
    assert.deepEqual(flavour(medium, "Calabresa").prices, { iFood: 25, WhatsApp: 22 })
    // An empty list clears them, and a wrong price or a total of zero is refused.
    await save(withOptions(big, halves(big).options.map(o => o.label === "Atum especial" ? { ...o, prices: {} } : o)))
    assert.ok(!("prices" in flavour((await load())[0], "Atum especial")))
    const before = await currentMenu()
    for (const prices of [{ iFood: -1 }, { iFood: 1.234 }, { iFood: "3" }, []])
      await assert.rejects(save(withOptions(medium, halves(medium).options.map(o => ({ ...o, prices })))), /inválido/)
    await assert.rejects(save({ ...withOptions(medium, halves(medium).options.map(o => ({ ...o, prices: { iFood: 0 } }))), base: 0 }), /positivo em todos os canais/)
    assert.deepEqual(await currentMenu(), before)
  })

  await t.test("linked add-ons keep theirs, unless one product's prices apply to all", async () => {
    const a = await byName("X-duplo"), b = await byName("X-egg"), bacon = (item: MenuItem) => item.extras.find(o => o.label === "Bacon")!
    const extras = a.extras.map(o => o.label === "Bacon" ? { ...o, prices: { iFood: 8 } } : o)
    await save({ ...a, extras, extrasLinkId: "test-adicionais-01" })
    await save({ ...b, extras: extras.map(o => o.label === "Bacon" ? { ...o, prices: { iFood: 9 } } : o), extrasLinkId: "test-adicionais-01" })
    assert.deepEqual([bacon(await byName("X-duplo")).prices, bacon(await byName("X-egg")).prices], [{ iFood: 8 }, { iFood: 9 }])
    await save({ ...await byName("X-duplo"), extrasSamePrices: true })
    assert.deepEqual(bacon(await byName("X-egg")).prices, { iFood: 8 })
  })

  await t.test("the server prices a half by the order's channel, whatever the screen sent", async () => {
    const medium = await byName(names[1]), changes = { ...drink, ...halfway }
    const extra = await saveOrder(await order("Counter", medium, changes), audit, false)
    for (const [source, half] of [["Counter", 18], ["Phone", 18], ["WhatsApp", 22]] as const) {
      const input = await order(source, medium, changes), made = await saveOrder(input, audit, false)
      assert.equal(input.total, made.total)
      assert.equal(Math.round((made.total - extra.total) * 100), Math.round((half - 18) * 100), source)
    }
    assert.ok(base >= 0)
  })

  await t.test("a correction keeps agreed units and prices the rest in the order's channel", async () => {
    const medium = await byName(names[1]), changes = { ...drink, ...halfway }
    const read = async () => db.order.findUniqueOrThrow({ where: { id: old.id }, include: { lines: true } })
    const edit = async (quantity: number, total: number) => {
      const { revision } = await read(), input = { ...await order("WhatsApp", medium, changes, quantity), id: old.id, total: cents(total) }
      await correctOrder({ orderId: old.id, action: "edit", revision, paymentId: null, status: "new", deliveryVersion: null, reason: "Teste" }, audit, true, input)
      return (await read()).total.toNumber()
    }
    assert.equal((await read()).total.toNumber(), old.total, "a new menu never changes a saved order")
    const now = old.total + 22 - 18
    await assert.rejects(edit(2, old.total * 2), /Confira o novo valor/, "the normal price is not accepted")
    assert.equal(await edit(2, old.total + now), cents(old.total + now), "one at the old price, one at the WhatsApp price")
    assert.equal(await edit(1, now), cents(now), "fewer units are priced again")
    // The version it was accepted under still reads as it was.
    const saved = await db.menuRevision.findUniqueOrThrow({ where: { version: first.version } })
    assert.deepEqual(saved.items, JSON.parse(JSON.stringify(first.items)))
  })

  await t.test("the spreadsheet writes, changes and erases them", async () => {
    const send = (bytes: Buffer, digest?: string) => changeMenu(audit, menu => proposeSheet(bytes, menu), digest)
    const exported = async (format: "csv" | "xlsx" = "csv") => writeSheet({ ...await currentMenu(), stations: await stationList() }, format, false)
    for (const format of ["csv", "xlsx"] as const) assert.deepEqual((await send(await exported(format))).products, [], "an untouched " + format)
    const [header, ...rows] = parseCsv((await exported()).toString()), table = rows.map(row => Object.fromEntries(header.cells.map((name, i) => [name, row.cells[i] ?? ""])))
    const medium = await byName(names[1]), calabresa = flavour(medium, "Calabresa"), atum = flavour(medium, "Atum especial")
    const row = (id: string) => table.find(r => r.Código === id && r["Código do produto"] === medium.id)!
    assert.deepEqual([row(calabresa.id!)["Preço da opção iFood"], row(calabresa.id!)["Preço da opção WhatsApp"], row(calabresa.id!)["Preço da opção Totem"]], ["25", "22", ""])
    const file = (list: Record<string, string>[], columns = header.cells as string[]) => Buffer.from(toCsv([columns, ...list.map(r => columns.map(name => r[name] ?? ""))]))
    const cells = (id: string, more: Record<string, string>) => ({ Tipo: "Opção", Código: id, "Código do produto": medium.id, ...more })
    const bytes = file([cells(calabresa.id!, { "Preço da opção iFood": "26,50", "Preço da opção WhatsApp": "remover" }), cells(atum.id!, { "Preço da opção": "23", "Preço da opção iFood": "21,75" }),
      { Tipo: "Adicional", "Código do produto": medium.id, Opção: "Adicional por canal", "Preço da opção": "3", "Preço da opção Totem": "4" }])
    const review = await send(bytes)
    assert.deepEqual(review.problems, [])
    const shown = review.products.find(p => p.id === medium.id)!.changes.map(c => [c.label, c.from?.replace(/\s/g, " "), c.to.replace(/\s/g, " ")])
    assert.deepEqual(shown.filter(([label]) => label!.startsWith("Sabores · Calabresa")), [["Sabores · Calabresa · WhatsApp", "R$ 22,00", "Preço normal"], ["Sabores · Calabresa · iFood", "R$ 25,00", "R$ 26,50"]])
    assert.deepEqual(shown.filter(([label]) => label!.startsWith("Adicional · Adicional por canal")), [["Adicional · Adicional por canal", undefined, "R$ 3,00"], ["Adicional · Adicional por canal · Totem", undefined, "R$ 4,00"]])
    await send(bytes, review.digest)
    const after = await byName(names[1])
    assert.deepEqual([flavour(after, "Calabresa").prices, flavour(after, "Atum especial").price, flavour(after, "Atum especial").prices], [{ iFood: 26.5 }, 23, { iFood: 21.75 }])
    assert.deepEqual(after.extras.find(o => o.label === "Adicional por canal")!.prices, { Kiosk: 4 })
    assert.deepEqual(flavour(await byName(names[0]), "Calabresa").prices, { iFood: 40 }, "the other size keeps its own")
    // A file made before these columns existed changes none of them, and an older export never undoes a later price.
    assert.deepEqual((await send(file([cells(calabresa.id!, { Opção: "Calabresa" })], (header.cells as string[]).filter(name => !/^Preço da opção ./.test(name))))).products, [])
    const stale = await send(file([{ ...row(calabresa.id!), "Preço da opção iFood": "30" }]))
    assert.match(stale.problems[0].message, /Preço da opção iFood mudou no Cardápio depois da exportação/)
    assert.match((await send(file([cells(calabresa.id!, { "Preço da opção iFood": "caro" })]))).problems[0].message, /25,00 ou remover/)
    assert.match((await send(file([{ Tipo: "Produto", Código: medium.id, "Código do produto": medium.id, "Preço da opção iFood": "3" }]))).problems[0].message, /deixe vazio: Preço da opção iFood/)
  })
  await db.$disconnect()
})
