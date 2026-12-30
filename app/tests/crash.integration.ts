// Ends the real server in the middle of each operation, then repeats the same request after a restart, as a person would.
// Every operation is cut twice: right before its commit, when nothing may stay, and right after it, when the answer is lost
// and the repeat may change nothing. The commit is held by a trigger that runs last, so all the writes were already made.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomBytes, randomUUID } from "node:crypto"
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import pg from "pg"

const home = process.env.PRIMOS_HOME = mkdtempSync(join(tmpdir(), "primos-queda-"))
const { audit, isolated, manager, sale, setup } = await import("./operations.ts")
const { changeInventory } = await import("../server/inventory.ts")
const { db } = await import("../server/db.ts")
const { drawer } = await import("../server/cash.ts")
const { currentMenu } = await import("../server/menu.ts")
const { manage, roleByName } = await import("../server/manager.ts")
const { backupFolder, clearInterrupted, databaseName, listBackups } = await import("../server/backups.ts")
const { sendOutside, setOutside } = await import("../server/outside.ts")
const { digests, ServerProcess } = await import("./server-process.ts")

type Headers = Record<string, string>
type Step = { name: string; /** A table the operation always writes. */ table: string; /** Of a step without a path. The first of the order when absent. */ station?: string; method?: string; path: string; body: () => Promise<object> | object; headers?: () => Headers
  /** What the repeat after a commit answers: 200 for one that has an id of its own, 409 for one refused by state or version. */ again: number }
// Sessions, screens and slips on their way change on their own.
const moving = /^(Device|StaffSession|PrintJob|_prisma_migrations|OrderDraft)$/

/** Each scenario has a database of its own, so that they can run at the same time. */
type Part = "money" | "kitchen" | "copies"
test("orders, money and stock cut by a crash happen whole or not at all, and a repeat never doubles them", { skip: !isolated, timeout: 120_000 }, t => run(t, "money"))
test("kitchen and delivery steps cut by a crash happen whole or not at all, and a repeat never doubles them", { skip: !isolated, timeout: 120_000 }, t => run(t, "kitchen"))
test("copies cut by a crash never look complete", { skip: !isolated, timeout: 120_000 }, t => run(t, "copies"))

async function run(t: TestContext, only: Part) {
  const server = new ServerProcess({ PRIMOS_HOME: home })
  const holder = new pg.Client({ connectionString: process.env.DATABASE_URL })
  const query = async (sql: string) => (await holder.query(sql)).rows as Record<string, unknown>[]
  const facts = () => digests(query, moving)
  const same = (a: Record<string, string>, b: Record<string, string>, message: string) =>
    assert.deepEqual(Object.keys(a).filter(name => a[name] !== b[name]), [], message)
  try {
    const secret = await setup()
    await holder.connect()
    await query(`CREATE FUNCTION public.hold_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_advisory_xact_lock_shared(4242); RETURN NULL; END $$`)
    for (const table of ["Order", "OrderEvent", "StationTask", "Payment", "StockMovement", "Delivery", "OrderCorrection", "CashMovement", "FinanceEntry", "CourierAction"])
      await query(`CREATE CONSTRAINT TRIGGER hold_commit AFTER INSERT OR UPDATE ON "${table}" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.hold_commit()`)
    // With balances, so that every order also reserves and uses stock.
    for (const { id } of await db.ingredient.findMany({ where: { archivedAt: null } })) await changeInventory({ action: "opening", id, quantity: "5000", minimum: "0", cost: "1.50" }, audit)
    // Stock never moves without its movement, whatever happens below.
    const drift = async () => JSON.stringify(await query(`SELECT i.id, i."onHand" - coalesce(sum(m.delta), 0) AS hand, i.reserved - coalesce(sum(m."reservedDelta"), 0) AS reserved
      FROM "Ingredient" i LEFT JOIN "StockMovement" m ON m."ingredientId" = i.id GROUP BY i.id ORDER BY i.id`))
    const reconciled = await drift()

    await server.start()
    async function enter(login: string, secret: string) {
      const { data } = await server.call<{ token: string; deviceToken: string }>("POST", "session", {}, { login, secret })
      return { authorization: "Bearer " + data.deviceToken, "x-staff-session": data.token }
    }
    const boss = await enter(manager.login, secret)
    await manage({ action: "createRole", name: "Entregador", permissions: ["delivery.own"] }, "terminal")
    const rider = (await manage({ action: "add", login: "ana", roleId: await roleByName("Entregador"), courier: { name: "Ana" } }, "terminal")).secret!
    const ana = await enter("ana", rider), phone = (await server.call<{ device: string }>("GET", "queue", ana)).data.device
    const courier = await db.courier.findUniqueOrThrow({ where: { login: "ana" } })

    // The scenarios may share one PostgreSQL, and pg_locks lists the locks of every database in it.
    const here = "database = (SELECT oid FROM pg_database WHERE datname = current_database())"
    const waiting = async () => Number((await query(`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND objid = 4242 AND NOT granted AND ${here}`))[0].n)
    /**
     * Sends the request and ends the server while the operation is about to commit, or as soon as it has. In a power cut
     * PostgreSQL loses the connection too, so an operation that had not committed is dropped there.
     */
    async function cut(step: Step, body: object, committed: boolean) {
      await query("SELECT pg_advisory_lock(4242)")
      let early = ""
      const request = server.call(step.method ?? "POST", step.path, step.headers?.() ?? boss, body).then(reply => { early = JSON.stringify(reply) }, () => {})
      const settled = async () => { for (const limit = Date.now() + 10_000; Number((await query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND state <> 'idle' AND pid <> pg_backend_pid()"))[0].n); await new Promise(done => setTimeout(done, 20))) assert.ok(Date.now() < limit) }
      try {
        for (const limit = Date.now() + 15_000; !await waiting(); await new Promise(done => setTimeout(done, 20))) assert.ok(Date.now() < limit && !early, `${step.name} never reached its commit. ${early} ${server.log.slice(-600)}`)
        if (!committed) {
          await server.kill()
          await query(`SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND objid = 4242 AND NOT granted AND ${here}`)
        }
      } finally { await query("SELECT pg_advisory_unlock(4242)") }
      if (committed) { await settled(); await server.kill() }
      // Whatever it answered never reached the person.
      await request
      await settled()
    }

    let order = { id: "", total: 0, revision: 0, stationTasks: [] as { station: string; status: string }[] }
    const read = async () => { order = (await server.call<{ orders: typeof order[] }>("GET", "queue", boss)).data.orders.find(o => o.id === order.id) ?? order; return order }
    /** Two stations, so that the order also passes by Embalagem. */
    const pair = async () => { const one = await sale(2), item = (await currentMenu()).items.find(p => p.station === "Fryer" && !p.groups.length && !p.components?.length && p.availability === "active")!
      return { ...one, total: one.total + item.base, lines: [...one.lines, { productId: item.id, name: item.name, id: randomUUID(), quantity: 1, stations: [item.station], changes: {} }] } }
    const place = async (extra: object = {}) => { const reply = await server.call<typeof order>("POST", "orders", boss, { ...await pair(), ...extra }); assert.equal(reply.status, 201, reply.error); return order = reply.data }
    const delivery = { orderType: "Delivery", source: "Phone", customer: "Cliente Fictício", delivery: { phone: "(21) 97777-0002", address: "Rua Fictícia, 20", reference: "", fee: "5.00", minutes: 30, collection: "prepaid", tendered: "" } }
    const cents = () => Math.round(order.total * 100)
    const pay = () => ({ action: "pay", shiftId: 1, requestId: randomUUID(), orderId: order.id, method: "cash", tendered: "1000", expectedDueCents: cents(), revision: order.revision })
    const paid = async () => { const reply = await server.call("POST", "cash", boss, pay()); assert.equal(reply.status, 200, reply.error) }
    const cooked = async () => { for (const { station } of order.stationTasks) for (const status of ["preparing", "ready"]) { const reply = await server.call("PATCH", `orders/${order.id}/stations/${station}`, boss, { status, revision: order.revision }); assert.equal(reply.status, 200, reply.error) } }
    const version = async () => (await db.delivery.findUniqueOrThrow({ where: { orderId: order.id } })).version
    const dispatch = async (action: string, more = {}) => { const reply = await server.call("POST", "delivery", boss, { action, orderId: order.id, version: await version(), ...more }); assert.equal(reply.status, 200, reply.error) }
    const ingredient = await db.ingredient.findFirstOrThrow({ where: { tracked: true }, orderBy: { id: "asc" } })
    const changes = async () => (await drawer(manager))!.correctionCount
    const payment = async () => db.payment.findFirstOrThrow({ where: { orderId: order.id, reversedAt: null } })
    const snapshot = async () => { const { status, revision } = await db.order.findUniqueOrThrow({ where: { id: order.id } }), rows = await db.payment.findMany({ where: { orderId: order.id, reversedAt: null } })
      return { orderId: order.id, status, revision, paymentId: rows[0]?.id ?? null, deliveryVersion: null, requestId: randomUUID(), reason: "Teste de queda" } }

    const steps: (Step & { before?: () => Promise<unknown> })[] = [
      { name: "order", table: "Order", path: "orders", body: () => sale(2), again: 200 },
      { name: "correction", table: "OrderCorrection", path: "corrections", before: place, body: async () => ({ ...await snapshot(), action: "edit", order: { ...await sale(3), id: order.id } }), again: 200 },
      { name: "payment", table: "Payment", path: "cash", before: place, body: pay, again: 200 },
      { name: "reversal", table: "Payment", path: "cash", before: async () => { await place(); await paid() }, body: async () => ({ action: "reverse", shiftId: 1, requestId: randomUUID(), paymentId: (await payment()).id, completed: false, reason: "Teste de queda", correctionCount: await changes() }), again: 200 },
      { name: "cancellation with money back", table: "OrderCorrection", path: "corrections", before: async () => { await place(); await paid() }, body: async () => ({ ...await snapshot(), action: "cancel", shiftId: 1, confirmed: true }), again: 200 },
      { name: "stock count", table: "StockMovement", path: "inventory", body: async () => ({ action: "count", requestId: randomUUID(), id: ingredient.id, quantity: "77", expected: Number((await db.ingredient.findUniqueOrThrow({ where: { id: ingredient.id } })).onHand), reason: "Teste de queda" }), again: 200 },
      { name: "station started", table: "StationTask", method: "PATCH", path: "", before: place, body: () => ({ status: "preparing", revision: order.revision }), again: 409 },
      { name: "packing done", table: "StationTask", method: "PATCH", path: "", station: "Packing", before: async () => { await place(delivery); const packing = order.stationTasks.find(t => t.station === "Packing")!, others = order.stationTasks.filter(t => t !== packing)
        order = { ...order, stationTasks: others }; await cooked(); order = { ...order, stationTasks: [packing] }; await server.call("PATCH", `orders/${order.id}/stations/Packing`, boss, { status: "preparing", revision: order.revision }) }, body: () => ({ status: "ready", revision: order.revision }), again: 409 },
      { name: "courier chosen", table: "Delivery", path: "delivery", before: async () => { await place(delivery) }, body: async () => ({ action: "assign", orderId: order.id, version: await version(), courierId: courier.id }), again: 409 },
      { name: "departure", table: "Delivery", path: "delivery", before: async () => { await place(delivery); await paid(); await cooked(); await dispatch("assign", { courierId: courier.id }) }, body: async () => ({ action: "depart", orderId: order.id, version: await version() }), again: 409 },
      { name: "delivery from the courier's phone", table: "CourierAction", path: "delivery", headers: () => ana, before: async () => { await place(delivery); await paid(); await cooked(); await dispatch("assign", { courierId: courier.id }); await dispatch("depart") },
        body: async () => ({ id: randomUUID(), owner: { login: "ana", device: phone }, action: "deliver", orderId: order.id, version: await version() }), again: 200 },
      { name: "money taken from the drawer", table: "CashMovement", path: "cash", body: async () => ({ action: "move", correctionCount: await changes(), shiftId: 1, requestId: randomUUID(), kind: "withdrawal", amount: "10.00", reason: "Teste de queda" }), again: 200 },
    ]
    let failed = false
    // What follows needs a running server, so the first failure ends the test.
    const part = async (name: string, work: () => Promise<void>) => { if (!failed) await t.test(name, () => work().catch(error => { failed = true; throw error })) }
    const kitchen = ["StationTask", "Delivery", "CourierAction"]
    for (const step of steps) if (only === (kitchen.includes(step.table) ? "kitchen" : "money")) await part(step.name, async () => {
      for (const committed of [false, true]) {
        await step.before?.()
        await read()
        // The path of a station names the order just made.
        const each = step.path ? step : { ...step, path: `orders/${order.id}/stations/${step.station ?? order.stationTasks[0].station}` }
        const body = await step.body(), before = await facts()
        await cut(each, body, committed)
        const after = await facts()
        if (committed) assert.notEqual(after[step.table], before[step.table], "the commit went through")
        else same(before, after, "nothing of it stayed")
        await server.start()
        same(after, await facts(), "starting again changes nothing")
        const again = await server.call(each.method ?? "POST", each.path, step.headers?.() ?? boss, body)
        if (committed) {
          assert.ok(again.status === step.again || (step.again === 200 && again.status === 201), `${step.name}: ${again.status} ${again.error}`)
          same(after, await facts(), "the repeat changed something")
        } else assert.ok([200, 201].includes(again.status), `${step.name}: ${again.status} ${again.error}`)
        assert.equal(await drift(), reconciled, "stock and its movements agree")
      }
    })

    if (only !== "copies") await part("money, orders and slips agree after all of it", async () => {
      const [{ n }] = await query('SELECT count(*)::int - count(DISTINCT number)::int AS n FROM "Order"')
      assert.equal(n, 0, "no number was used twice")
      const over = await query(`SELECT o.id FROM "Order" o JOIN "Payment" p ON p."orderId" = o.id AND p."reversedAt" IS NULL WHERE o."canceledAt" IS NULL GROUP BY o.id, o.total HAVING sum(p.amount) > o.total`)
      assert.deepEqual(over, [], "nobody paid twice")
      const twice = await query('SELECT event FROM "PrintJob" GROUP BY event, "printerId" HAVING count(*) > 1')
      assert.deepEqual(twice, [])
      for (const limit = Date.now() + 15_000; Number((await query(`SELECT count(*)::int AS n FROM "PrintJob" WHERE status IN ('pending', 'retry')`))[0].n); await new Promise(done => setTimeout(done, 100))) assert.ok(Date.now() < limit, "a slip is stuck: " + JSON.stringify(await query(`SELECT id, status, kind, "printerId", "updatedAt", "availableAt", now() FROM "PrintJob" WHERE status IN ('pending', 'retry', 'sending') LIMIT 4`)))
      // Hold and Diagnóstico agree: what was on its way when the server ended is checked by a person, never sent again.
      assert.equal(Number((await query(`SELECT count(*)::int AS n FROM "PrintJob" WHERE status = 'sending' AND "updatedAt" > now() - interval '90 seconds' OR status IN ('captured', 'uncertain')`))[0].n), Number((await query('SELECT count(*)::int AS n FROM "PrintJob" WHERE status <> \'obsolete\''))[0].n))
    })

    if (only === "copies") await part("a copy cut while it was being saved is never offered, and goes at the next start", async () => {
      const partial = () => readdirSync(backupFolder).filter(name => name.endsWith(".part") && name.includes(".dump"))
      const request = server.call("POST", "data/backup", boss).catch(() => {})
      for (const limit = Date.now() + 15_000; !existsSync(backupFolder) || !partial().length; await new Promise(done => setTimeout(done, 1))) assert.ok(Date.now() < limit)
      await server.kill()
      await request
      const [left] = partial()
      assert.ok(!listBackups().some(copy => left?.startsWith(copy.name)))
      // PostgreSQL's own program may still be writing for a moment.
      for (const limit = Date.now() + 10_000; partial().length && Date.now() < limit; await new Promise(done => setTimeout(done, 100))) clearInterrupted()
      assert.deepEqual(partial(), [])
    })

    if (only === "copies") await part("a copy cut on its way to the drive outside never looks complete, and arrives the next time", async () => {
      const folder = join(home, "pendrive"), name = databaseName() + "-20260101-000000.dump"
      await setOutside(folder, "senha fictícia longa")
      // Large enough to be cut in the middle.
      writeFileSync(join(backupFolder, databaseName() + "-20991231-000000.dump"), randomBytes(120_000_000))
      const child = spawn(process.execPath, ["--input-type=module", "-e", 'const { sendOutside } = await import("./server/outside.ts"); await sendOutside()'], { env: process.env, windowsHide: true, stdio: "ignore" })
      const files = () => readdirSync(folder)
      for (const limit = Date.now() + 20_000; !files().length; await new Promise(done => setTimeout(done, 2))) assert.ok(Date.now() < limit)
      const gone = new Promise(done => child.once("exit", done))
      child.kill("SIGKILL")
      await gone
      assert.ok(files().every(file => file.endsWith(".part")), files().join())
      await sendOutside()
      assert.deepEqual(files().map(file => file.endsWith(".primos")), [true])
      rmSync(join(backupFolder, name), { force: true })
    })
  } finally {
    await server.kill()
    await holder.end().catch(() => {})
    await db.$disconnect()
    rmSync(home, { recursive: true, force: true, maxRetries: 5 })
  }
}
