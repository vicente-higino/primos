import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { currentMenu, publish } from "../server/menu.ts"
import { correctOrder, saveOrder } from "../server/orders.ts"
import { setIngredientAvailability, stockMenu } from "../server/stock.ts"
import type { MenuItem } from "../src/catalog.ts"
import { initialChoices, previewLine, type Choices } from "../src/recipes.ts"
import { addShortcut, readyShortcut, type MenuShortcuts, type Shortcut, type ShortcutLine } from "../src/shortcuts.ts"
import { audit, enroll, isolated, manager, setup } from "./operations.ts"

test("combinations: pins, suggestions, tickets, slips, stock and prices", { skip: !isolated }, async t => {
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => undefined })
  try {
    const secret = await setup()
    const device = await enroll()
    const session = async (headers: Record<string, string>) => ({ ...headers, "x-staff-session":
      (await (await app.request("/api/session", { method: "POST", headers, body: JSON.stringify({ login: manager.login, secret }) })).json()).token as string })
    const staff = await session(device)
    const read = async (headers = staff) => (await (await app.request("/api/menu/frequent", { headers })).json()) as MenuShortcuts
    const send = (body: object, headers = staff) => app.request("/api/menu/shortcuts", { method: "POST", headers, body: JSON.stringify(body) })
    const refused = async (body: object, status: number, text?: RegExp) => {
      const response = await send(body)
      const { error } = await response.json()
      assert.equal(response.status, status, error)
      if (text) assert.match(error, text)
    }
    const named = (items: MenuItem[], name: string) => items.find(item => item.name === name)!
    const start = (await currentMenu()).items
    const burger = named(start, "X-duplo"), fries = named(start, "Batata pequena 145g"), can = named(start, "Lata")
    const line = (item: MenuItem, changes: Choices = {}, notes?: string): ShortcutLine =>
      ({ productId: item.id, name: item.name, quantity: 1, changes: { ...initialChoices(item, start), ...changes }, ...(notes ? { notes } : {}) })
    const flavour = can.groups[0].options.find(o => /coca/i.test(o.label))!.label
    const meal = [line(burger, { "-Cebola": "remove", "+Bacon": "1" }, "Bem passado"), line(fries), line(can, { [can.groups[0].label]: flavour })]

    /** What Novo pedido would send after one tap on the card. */
    async function order(shortcut: Shortcut, times = 1) {
      const menu = { ...await stockMenu(), canEdit: false }
      const ready = readyShortcut(shortcut, "Counter", menu)
      let lines: ReturnType<typeof addShortcut>["lines"] = []
      for (let i = 0; i < times; i++) lines = addShortcut(lines, ready, randomUUID).lines
      const now = new Date().toISOString()
      const input = { id: randomUUID(), menuVersion: menu.version, customer: "Teste", orderType: "Pickup" as const, createdAt: now, promisedAt: now,
        status: "new" as const, source: "Counter" as const, total: ready.price * times,
        lines: lines.map(l => ({ ...l, stations: previewLine(l, menu.items).stations })) }
      return { ready, input, saved: await saveOrder(input, audit, false) }
    }

    await t.test("only menu editors on general screens pin, and only valid items", async () => {
      assert.deepEqual(await read(), { products: (await read() as unknown as { products: string[] }).products, shortcuts: [], canPin: true })
      const cashier = await session(await enroll({ terminal: "Cashier" }))
      assert.equal((await read(cashier)).canPin, false, "the Cashier screen reads them")
      assert.equal((await send({ action: "pin", name: "Casa", lines: meal }, cashier)).status, 403)
      assert.equal((await app.request("/api/menu/frequent", { headers: await enroll({ terminal: "Kiosk" }) })).status, 403)
      const role = await db.role.create({ data: { name: "Só pedidos", nameKey: "so pedidos", permissions: ["orders.view", "orders.create"] } })
      await db.staff.update({ where: { login: manager.login }, data: { roleId: role.id } })
      assert.equal((await read()).canPin, false)
      assert.equal((await send({ action: "pin", name: "Casa", lines: meal })).status, 403)
      await db.staff.update({ where: { login: manager.login }, data: { roleId: manager.role.id } })
      await refused({ action: "pin", name: "Casa", lines: [{ ...meal[0], productId: "nada" }] }, 409, /saiu do cardápio/)
      await refused({ action: "pin", name: "Casa", lines: [{ ...meal[0], changes: { "+Ouro": "1" } }] }, 409, /X-duplo/)
      await refused({ action: "pin", name: "Casa", lines: [{ ...meal[2], changes: {} }] }, 409, /Lata/)
      await refused({ action: "pin", name: "Casa", lines: [{ ...meal[0], price: 1 }] }, 400)
      await refused({ action: "pin", name: "Casa", lines: [] }, 400)
    })

    await t.test("pins are named, ordered, limited and removed, with an audit entry", async () => {
      const pin = async (name: string, lines: ShortcutLine[]) => {
        const response = await send({ action: "pin", name, lines })
        assert.equal(response.status, 200)
        return ((await response.json()) as MenuShortcuts).shortcuts
      }
      const [first] = await pin("Casa", [{ ...meal[0], name: "Nome antigo" }, ...meal.slice(1)])
      assert.deepEqual(first.lines, meal, "names follow the menu, choices and notes stay")
      assert.doesNotMatch(JSON.stringify(await db.menuShortcut.findMany()), /price|total/i)
      await refused({ action: "pin", name: "casa", lines: [meal[1], meal[2]] }, 409, /este nome/)
      await refused({ action: "pin", name: "Outra", lines: meal.toReversed() }, 409, /fixados em Casa/)
      const list = await pin("Batata e lata", [meal[1], meal[2]])
      const ids = list.map(s => s.id!)
      await refused({ action: "reorder", ids: [ids[0]] }, 409)
      assert.equal((await send({ action: "reorder", ids: ids.toReversed() })).status, 200)
      assert.equal((await send({ action: "rename", id: ids[1], name: "Lanche rápido" })).status, 200)
      assert.deepEqual((await read()).shortcuts.map(s => s.name), ["Lanche rápido", "Casa"])
      for (let i = 0; i < 4; i++) await pin("Batatas " + i, [{ ...meal[1], quantity: i + 2 }])
      await refused({ action: "pin", name: "Demais", lines: [{ ...meal[1], quantity: 50 }] }, 409, /Limite/)
      for (const { id } of (await read()).shortcuts.slice(2)) assert.equal((await send({ action: "remove", id })).status, 200)
      assert.equal((await db.managementEvent.count({ where: { actor: manager.login, action: { contains: "ombinaç" } } })), 12)
    })

    await t.test("a pinned order reaches each station and its printed slip like the same items keyed in", async () => {
      await db.printer.create({ data: { name: "Todas", stations: [...new Set(start.flatMap(i => i.station)), "Packing"], triggers: ["kitchen", "addition", "correction"] } })
      const casa = (await read()).shortcuts.find(s => s.name === "Casa")!
      const { saved, input } = await order(casa, 2)
      assert.deepEqual(saved.lines.map(l => [l.name, l.quantity]), [["X-duplo", 2], [fries.name, 2], ["Lata", 2]])
      const byHand = await saveOrder({ ...input, id: randomUUID(), lines: input.lines.map(l => ({ ...l, id: randomUUID() })) }, audit, false)
      assert.deepEqual(saved.stationTasks.map(task => task.station), byHand.stationTasks.map(task => task.station))
      assert.deepEqual(new Set(saved.stationTasks.map(task => task.station)), new Set([burger.station, fries.station, can.station, "Packing"]))
      const slips = async (orderId: string) => (await db.printJob.findMany({ where: { orderId, kind: "kitchen" }, orderBy: { station: "asc" } }))
        .map(job => [job.station, job.content.replaceAll(/#\d+|(Entrada|Prazo) .*/g, "")])
      assert.deepEqual(await slips(saved.id), await slips(byHand.id))
      const grill = await db.printJob.findFirstOrThrow({ where: { orderId: saved.id, station: burger.station } })
      assert.match(grill.content, /2x X-duplo\n(?: {2}.*\n)*? {2}Sem cebola\n(?:.*\n)*? {2}\+ 1× Bacon\n(?:.*\n)*?\u0002 {2}OBS: Bem passado/)
      assert.doesNotMatch(grill.content, /Lata|Batata pequena/)
    })

    await t.test("a combo keeps the choices of each of its items, copied and changed apart", async () => {
      const { version } = await currentMenu()
      const template = named(start, "Batata pequena 145g")
      await publish({ version, product: { name: "Combo teste", category: "Combos", station: "Packing", availability: "active", minutes: null, base: 27, prices: {}, parts: [],
        components: [{ productId: burger.id, quantity: 1 }, { productId: template.id, quantity: 1 }] } }, "test")
      const combo = named((await currentMenu()).items, "Combo teste")
      const key = "@" + burger.id + ":"
      const base = initialChoices(combo, (await currentMenu()).items)
      const plain = { productId: combo.id, name: combo.name, quantity: 1, changes: { ...base, [key + "-Cebola"]: "remove" }, notes: "Cortar" }
      const response = await send({ action: "pin", name: "Dois combos", lines: [plain, { ...plain, changes: { ...base, [key + "+Bacon"]: "1" }, notes: "Inteiro" }] })
      assert.equal(response.status, 200, await response.clone().text())
      const pin = ((await response.json()) as MenuShortcuts).shortcuts.at(-1)!
      const { saved, ready } = await order(pin)
      assert.equal(saved.lines.length, 2)
      assert.equal(saved.total, ready.price)
      const slip = await db.printJob.findFirstOrThrow({ where: { orderId: saved.id, station: burger.station } })
      const [one, two] = slip.content.split("1x Combo teste").slice(1)
      assert.match(one, /1× X-duplo\n(?: {4}.*\n)*? {4}Sem cebola/)
      assert.match(one, /OBS: Cortar/)
      assert.doesNotMatch(one, /Bacon|Inteiro/)
      assert.match(two, /\+ 1× Bacon/)
      assert.match(two, /OBS: Inteiro/)
      assert.doesNotMatch(two, /Sem cebola|Cortar/)
      // Correcting one copy sends the station the change.
      const now = (await stockMenu())
      const lines = saved.lines.map((l, i) => i ? l : { ...l, notes: "Sem cortar" })
      await correctOrder({ orderId: saved.id, revision: 0, status: "new", deliveryVersion: null, action: "edit", reason: "Troca", paymentId: null }, audit, true,
        { ...saved, menuVersion: now.version, lines } as never)
      assert.match((await db.printJob.findFirstOrThrow({ where: { orderId: saved.id, kind: "correction" } })).content, /OBS: Sem cortar/)
    })

    await t.test("a new menu price applies at once, and a sale priced before it is refused", async () => {
      const casa = (await read()).shortcuts.find(s => s.name === "Casa")!
      const before = await order(casa)
      const { version, items } = await currentMenu()
      const current = named(items, "Batata pequena 145g")
      const { extrasLinkId: _, ...product } = current
      await publish({ version, product: { ...product, base: current.base + 3 } } as never, "test")
      await assert.rejects(saveOrder({ ...before.input, id: randomUUID() }, audit, false), "priced on the old revision")
      const after = await order(casa)
      assert.equal(after.saved.total, before.saved.total + 3)
      assert.equal((await db.order.findUniqueOrThrow({ where: { id: before.saved.id } })).total.toNumber(), before.saved.total, "accepted orders keep their price")
    })

    await t.test("an ingredient in falta takes the item out and names it", async () => {
      const casa = (await read()).shortcuts.find(s => s.name === "Casa")!
      const part = fries.parts.find(p => !fries.removable.includes(p.name))!
      const row = await db.ingredient.findFirstOrThrow({ where: { name: part.name } })
      await setIngredientAvailability(row.id, false, audit)
      const menu = { ...await stockMenu(), canEdit: false }
      assert.deepEqual(readyShortcut(casa, "Counter", menu).unavailable, [fries.name])
      const combos = readyShortcut((await read()).shortcuts.at(-1)!, "Counter", menu)
      assert.deepEqual([combos.ready.length, combos.unavailable[0]], [0, `Combo teste (falta ${fries.name})`])
      const { saved } = await order(casa)
      assert.deepEqual(saved.lines.map(l => l.name), ["X-duplo", "Lata"])
      await setIngredientAvailability(row.id, true, audit)
    })

    await t.test("suggestions need five recent orders without notes, save a tap and are not pinned", async () => {
      for (const { id } of (await read()).shortcuts) await send({ action: "remove", id })
      assert.ok((await read()).shortcuts.every(s => s.lines.every(l => l.productId !== burger.id)), "items with notes never become suggestions")
      await db.order.updateMany({ data: { createdAt: new Date(Date.now() - 40 * 86_400_000) } })
      // A can with its flavour is one tap in the menu. A burger without tomato is not.
      const bare = line(burger, { "-Tomate": "remove" }), pair: Shortcut = { name: "", lines: [bare, meal[1]] }
      const last = []
      for (let i = 0; i < 4; i++) last.push((await order(pair)).saved)
      assert.deepEqual((await read()).shortcuts, [])
      const canceled = (await order(pair)).saved
      await db.order.update({ where: { id: canceled.id }, data: { canceledAt: new Date() } })
      for (let i = 0; i < 6; i++) await order({ name: "", lines: [meal[1]] })
      assert.deepEqual((await read()).shortcuts, [], "a canceled order and a product that is already one tap do not count")
      await order({ name: "", lines: [meal[1], bare] })
      const { shortcuts } = await read()
      assert.deepEqual(shortcuts.map(s => [s.id, s.orders, s.lines.length]), [[undefined, 5, 2], [undefined, 5, 1]])
      assert.doesNotMatch(JSON.stringify(shortcuts), /Teste/, "no customer data")
      await send({ action: "pin", name: "Dupla", lines: shortcuts[0].lines })
      assert.deepEqual((await read()).shortcuts.map(s => s.orders), [undefined, 5], "a pinned combination is not suggested again")
      await db.order.update({ where: { id: last[0].id }, data: { createdAt: new Date(Date.now() - 31 * 86_400_000) } })
      assert.deepEqual((await read()).shortcuts.map(s => s.name), ["Dupla"])
    })
  } finally { await db.$disconnect() }
})
