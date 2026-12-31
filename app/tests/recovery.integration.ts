// The loss of the server, from the encrypted copy to the first order on another computer. The other computer is a second
// server process with a data folder, a key and an empty database of its own, used only through its HTTP routes, as in
// docs/recuperacao.md. Everything is fictional.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import pg from "pg"

const home = process.env.PRIMOS_HOME = mkdtempSync(join(tmpdir(), "primos-perdido-"))
const { audit, isolated, sale } = await import("./operations.ts")
const { crm, points } = await import("./crm-tools.ts")
const { today } = await import("./financial-tools.ts")
const { digests, ServerProcess } = await import("./server-process.ts")
const { db } = await import("../server/db.ts")
const { changeInventory } = await import("../server/inventory.ts")
const { prepare } = await import("../src/recipes.ts")
const { currentMenu } = await import("../server/menu.ts")
const { correctOrder } = await import("../server/orders.ts")
const { saveSettings } = await import("../server/settings.ts")

const password = "senha fictícia da cópia"
// What a restore must not bring back, or changes on purpose. Everything else has to come back equal, row by row.
const own = /^(Device|StaffSession|PrintAgent|PrintJob|Setting|ManagementEvent|OrderDraft|StoreState|OnlineOrder|PixCharge|PixRefund|MachineCharge|Wa[A-Z]\w*)$/

test("another computer takes over from the encrypted copy alone, with every order, price and balance", { skip: !isolated, timeout: 110_000 }, async t => {
  const folder = mkdtempSync(join(tmpdir(), "primos-unidade-")), other = mkdtempSync(join(tmpdir(), "primos-novo-"))
  const url = new URL(process.env.DATABASE_URL!), name = url.pathname.slice(1) + "_novo", target = new URL(url)
  target.pathname = "/" + name
  const lost = new ServerProcess({ PRIMOS_HOME: home })
  const admin = new pg.Client({ connectionString: url.href }), computer = new ServerProcess({ DATABASE_URL: target.href, PRIMOS_HOME: other }, true)
  const there = new pg.Client({ connectionString: target.href })
  const reader = (client: pg.Client) => async (sql: string) => (await client.query(sql)).rows as Record<string, unknown>[]
  // Ending a client that never connected would wait forever.
  const open: pg.Client[] = []
  const connect = async (client: pg.Client) => { await client.connect(); open.push(client); return client }
  try {
    await connect(admin)
    const c = await crm(), { boss } = c
    await db.serviceState.update({ where: { id: 1 }, data: { origin: "local" } })
    await lost.start()
    const call = lost.call.bind(lost)
    // A restaurant with some history: stock, two prices for one product, points, a refund, a cancellation, a closed shift and bills.
    for (const { id } of await db.ingredient.findMany({ where: { archivedAt: null } })) await changeInventory({ action: "opening", id, quantity: "900", minimum: "0", cost: "1.25" }, audit)
    await c.offer("points", "Pontos", points())
    const ana = await c.person("Ana Fictícia")
    const old = await c.finish({ customerId: ana, items: [[0, 2]] })
    const menu = await currentMenu(), product = menu.items.find(p => p.id === c.plain[0].id)!
    assert.equal((await call("POST", "menu", boss, { version: menu.version, product: { ...product, base: product.base + 7 } })).status, 200)
    const changes = c.lines()[0].changes, now = await currentMenu(), raised = now.items.find(p => p.id === product.id)!
    const single = () => ({ id: randomUUID(), menuVersion: now.version, total: prepare(raised, changes).price, lines: [{ productId: raised.id, name: raised.name, id: randomUUID(), quantity: 1, stations: [raised.station], changes }] })
    const { data: sold, ...answer } = await call<{ id: string; total: number }>("POST", "orders", boss, { ...await sale(), ...single() })
    assert.equal(answer.status, 201, answer.error)
    const refunded = await db.payment.findFirstOrThrow({ where: { orderId: old.id } })
    const { revision, status } = await db.order.findUniqueOrThrow({ where: { id: old.id } })
    await correctOrder({ orderId: old.id, action: "refund", revision, paymentId: refunded.id, status, deliveryVersion: null, reason: "Item frio", amount: "1.50", shiftId: 1, confirmed: true }, audit, true)
    const [flour, dough] = await db.ingredient.findMany({ where: { tracked: true }, orderBy: { id: "asc" }, take: 2 })
    await changeInventory({ action: "recipe", id: dough.id, yield: "10", parts: [{ id: flour.id, quantity: "2" }], expected: null }, audit)
    const produced = await call("POST", "production", boss, { requestId: randomUUID(), id: dough.id, batches: "1", quantity: "10", recipe: { yield: 10, parts: [{ id: flour.id, quantity: 2 }] } })
    assert.equal(produced.status, 200, produced.error)
    const money = async (action: string, body: object) => { const reply = await call("POST", "financial", boss, { action, requestId: randomUUID(), ...body }); assert.equal(reply.status, 200, action + ": " + reply.error); return reply.data.id }
    await money("saveAccount", { fields: { name: "Banco Fictício", kind: "checking", institution: "", reference: "", notes: "", inFunds: true, openingCents: 250_000, openingOn: today } })
    await money("bill", { sure: true, bill: { receivable: false, description: "Aluguel", supplierId: null, customerId: null, courierId: null, party: "Fulano", issuedOn: today, competenceOn: today, document: "", invoice: "", notes: "", estimated: false, splits: [{ categoryId: "aluguel", costCenterId: null, cents: 90_000 }], installments: [{ dueOn: today, cents: 90_000 }] } })
    // Things of this computer that must stay behind.
    await saveSettings({ GOOGLE_MAPS_API_KEY: "chave-ficticia-de-teste-123", NETWORK_DOMAIN: "caixa.exemplo.com.br" }, audit)
    await db.printJob.create({ data: { event: "antiga", kind: "kitchen", label: "Antiga", content: "x", printerId: 1, target: "virtual" } })

    const reports = async (ask: (path: string) => Promise<{ status: number; data: unknown }>) => {
      const read = async (path: string) => { const reply = await ask(path); assert.equal(reply.status, 200, path); return reply.data }
      const profile = await read("crm/customers/" + ana) as { wallet?: unknown }, month = `from=${today.slice(0, 8)}01&to=${today}`
      return { profile, result: await read("financial/result?" + month), accounts: await read("financial/accounts"), stock: ((await read("inventory")) as { ingredients: unknown }).ingredients }
    }
    const before = await reports(path => call("GET", path, boss))
    assert.equal((await call("POST", "data/outside", boss, { folder, password })).status, 200)
    const [file, ...more] = readdirSync(folder)
    assert.equal(more.length, 0)
    const bytes = readFileSync(join(folder, file)), facts = await digests(reader(admin), own)

    await lost.kill()
    await t.test("the new computer starts empty, opens the file with its password and restores it", async () => {
      await admin.query(`CREATE DATABASE "${name}"`)
      const migrated = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: target.href }, encoding: "utf8" })
      assert.equal(migrated.status, 0, migrated.stderr)
      const began = performance.now()
      await computer.start()
      assert.equal((await computer.call("POST", "setup", {}, { login: "novo", secret: "senha provisória" })).status, 201)
      const entered = (await computer.call<{ token: string; deviceToken: string }>("POST", "session", {}, { login: "novo", secret: "senha provisória" })).data
      const headers = { authorization: "Bearer " + entered.deviceToken, "x-staff-session": entered.token }
      // A previous backup on this PC has only the temporary manager. It must never be sent as the recovered restaurant.
      assert.equal((await computer.call("POST", "data/backup", headers, {})).status, 200)
      const send = (secret?: string) => computer.call<{ name: string }>("POST", "data/backup/import", { ...headers, ...(secret ? { "x-copy-password": encodeURIComponent(secret) } : {}) }, bytes)
      assert.match((await send()).error!, /senha/)
      assert.match((await send("outra senha qualquer")).error!, /Senha incorreta ou arquivo danificado/)
      const imported = await send(password)
      assert.equal(imported.status, 200, imported.error)
      const preview = await computer.call<{ copy: { orders: number; logins: string[] }; current: { orders: number } }>("GET", "data/restore?" + new URLSearchParams({ name: imported.data.name }), headers)
      assert.deepEqual([preview.data.copy.orders, preview.data.current.orders], [await db.order.count(), 0])
      const refused = await computer.call("POST", "data/restore", headers, { name: imported.data.name })
      assert.equal(refused.status, 409)
      assert.match(refused.error!, /outro servidor/)
      const restored = await computer.call("POST", "data/restore", headers, { name: imported.data.name, singleServer: true })
      assert.equal(restored.status, 200, restored.error)
      t.diagnostic(`From an empty Primos to the restored data: ${((performance.now() - began) / 1000).toFixed(1)} s`)
      // The temporary account is gone with the empty database, and the screen stays registered.
      assert.equal((await computer.call("POST", "session", { authorization: headers.authorization }, { login: "novo", secret: "senha provisória" })).status, 403)
    })

    await connect(there)
    const ask = reader(there)
    await t.test("every other table came back equal, row by row", async () => {
      const copied = await digests(ask, own)
      assert.deepEqual(Object.keys(facts).filter(table => facts[table] !== copied[table]), [])
      assert.ok(Object.values(facts).filter(sum => !sum.startsWith("0:")).length > 25, "the history was rich enough to prove something")
    })

    const back = (await computer.call<{ token: string; deviceToken: string }>("POST", "session", {}, { login: "gerente", secret: c.secret })).data
    const staff = { authorization: "Bearer " + back.deviceToken, "x-staff-session": back.token }
    await t.test("setting up external copies again protects the recovered data", async () => {
      const destination = join(other, "nova-pasta")
      const saved = await computer.call<{ outside: { sentAt: string }; copies: { name: string; kind: string }[] }>("POST", "data/outside", staff, { folder: destination, password })
      assert.equal(saved.status, 200, saved.error)
      assert.ok(saved.data.outside.sentAt)
      const [sent] = readdirSync(destination)
      const name = saved.data.copies.find(copy => sent.endsWith(copy.name.replace(".dump", ".primos")))!.name
      const preview = await computer.call<{ copy: { orders: number; logins: string[] } }>("GET", "data/restore?" + new URLSearchParams({ name }), staff)
      assert.equal(preview.data.copy.orders, await db.order.count())
      assert.ok(preview.data.copy.logins.includes("gerente") && !preview.data.copy.logins.includes("novo"))
    })
    await t.test("reports, prices and balances say the same as on the lost computer", async () => {
      assert.deepEqual(await reports(path => computer.call("GET", path, staff)), before)
      const totals = await ask(`SELECT id, total::text FROM "Order" WHERE id IN ('${old.id}', '${sold.id}') ORDER BY id`)
      assert.deepEqual(totals, await reader(admin)(`SELECT id, total::text FROM "Order" WHERE id IN ('${old.id}', '${sold.id}') ORDER BY id`), "each order keeps the price of its day")
      assert.ok(Number((await ask('SELECT count(*)::int AS n FROM "MenuRevision"'))[0].n) >= 2, "earlier menus are still there")
    })

    await t.test("nothing of the lost computer wakes up here", async () => {
      assert.deepEqual(await ask(`SELECT status, count(*)::int AS n FROM "PrintJob" WHERE status IN ('pending', 'retry', 'sending') GROUP BY 1`), [], "no old slip prints")
      assert.deepEqual(await ask(`SELECT name FROM "Setting" WHERE name = 'NETWORK_DOMAIN'`), [])
      assert.equal((await computer.call("GET", "queue", boss)).status, 401, "a screen of the lost computer is registered again")
      assert.equal((await ask('SELECT accepting FROM "StoreState"')).some(row => row.accepting), false)
      assert.equal((await ask('SELECT count(*)::int AS n FROM "PrintAgent" WHERE "tokenHash" IS NOT NULL'))[0].n, 0)
    })

    await t.test("the restaurant goes on: a new order gets a number of its own, is paid once and uses stock", async () => {
      const highest = Number((await ask(`SELECT max(number::int) AS n FROM "Order" WHERE number ~ '^\\d+$'`))[0].n)
      const moves = Number((await ask('SELECT count(*)::int AS n FROM "StockMovement"'))[0].n), order = { ...await sale(), ...single() }
      const placed = await computer.call<{ id: string; number: string; total: number }>("POST", "orders", staff, order)
      assert.equal(placed.status, 201, placed.error)
      assert.ok(Number(placed.data.number) > highest)
      assert.equal((await computer.call<{ number: string }>("POST", "orders", staff, order)).data.number, placed.data.number, "sent twice, one order")
      const pay = { action: "pay", shiftId: 1, requestId: randomUUID(), orderId: placed.data.id, method: "pix", expectedDueCents: Math.round(placed.data.total * 100) }
      for (let i = 0; i < 2; i++) assert.equal((await computer.call("POST", "cash", staff, pay)).status, 200)
      assert.equal((await ask(`SELECT count(*)::int AS n FROM "Payment" WHERE "orderId" = '${placed.data.id}'`))[0].n, 1)
      assert.ok(Number((await ask('SELECT count(*)::int AS n FROM "StockMovement"'))[0].n) > moves)
      assert.equal((await ask('SELECT count(*)::int - count(DISTINCT number)::int AS n FROM "Order"'))[0].n, 0)
    })
  } finally {
    await lost.kill()
    await computer.kill()
    if (open.includes(there)) await there.end().catch(() => {})
    if (open.includes(admin)) await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).then(() => admin.end()).catch(() => {})
    await db.$disconnect()
    for (const place of [home, other, folder]) rmSync(place, { recursive: true, force: true, maxRetries: 5 })
  }
})
