// An accelerated shift: 1,000 orders through the real server, with several people and screens at once, requests sent twice,
// screens that drop, copies saved meanwhile and three crashes without warning. Every total is worked out here on its own and
// compared at the end. It shows correctness and rough speed on this computer, not what a whole real day would do to it.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { RestaurantOrder } from "../src/domain.ts"

const home = process.env.PRIMOS_HOME = mkdtempSync(join(tmpdir(), "primos-turno-"))
const { audit, enroll, filled, isolated, manager, plain, setup } = await import("./operations.ts")
const { ServerProcess } = await import("./server-process.ts")
const { db } = await import("../server/db.ts")
const { manageCourier } = await import("../server/delivery.ts")
const { changeInventory } = await import("../server/inventory.ts")
const { currentMenu } = await import("../server/menu.ts")
const { packagingFor, prepare } = await import("../src/recipes.ts")
const { ingredientKey } = await import("../src/stock.ts")

const count = Number(process.env.PRIMOS_ENDURANCE_ORDERS ?? 1000), people = 8
type Headers = Record<string, string>
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))

test(count + " orders with crashes, repeats and dropped screens end with exact totals", { skip: !isolated, timeout: 600_000 }, async t => {
  const server = new ServerProcess({ PRIMOS_HOME: home }), times: Record<string, number[]> = {}
  const note = (name: string, ms: number) => { (times[name] ??= []).push(ms) }
  let lost = 0, open = true
  try {
    const secret = await setup()
    for (const { id } of await db.ingredient.findMany({ where: { archivedAt: null } })) await changeInventory({ action: "opening", id, quantity: "900000", minimum: "0", cost: "0.50" }, audit)
    const stockBefore = new Map((await db.ingredient.findMany()).map(i => [i.id, Number(i.onHand)]))
    const demo = { orders: await db.order.count(), payments: await db.payment.count(), slips: await db.printJob.count() }
    for (const name of ["Ana", "Beto", "Caio"]) await manageCourier({ action: "add", name }, audit)
    const couriers = await db.courier.findMany({ orderBy: { id: "asc" } }), menu = await currentMenu()
    const items = menu.items.filter(i => plain(i) && !i.components?.length && i.availability === "active")
    const picks = [...new Set(items.map(i => i.station))].map(station => items.find(i => i.station === station)!)
    await server.start()
    const boss: Headers = await enroll()
    boss["x-staff-session"] = (await server.call<{ token: string }>("POST", "session", boss, { login: manager.login, secret })).data.token
    const memory = () => { try { return Math.round(Number(/"([\d.,]+) K"\s*$/.exec(execFileSync("tasklist", ["/FI", "PID eq " + server.child!.pid, "/FO", "CSV", "/NH"], { encoding: "utf8" }).trim())![1].replace(/\D/g, "")) / 1024) } catch { return 0 } }
    const startMemory = memory()

    /** Repeats the very same request while the server is away, as the screens do. */
    async function ask<T = RestaurantOrder>(name: string, method: string, path: string, body: unknown, fine: number[] = [200, 201]) {
      let tries = 0
      for (const limit = Date.now() + 60_000; ; tries++) {
        const began = performance.now()
        try {
          const reply = await server.call<T>(method, path, boss, body)
          // A step repeated after a lost answer finds its work done.
          if (tries && reply.status === 409) return reply
          assert.ok(fine.includes(reply.status), `${name}: ${reply.status} ${reply.error} ${server.log.slice(-900)}`)
          if (!tries) note(name, performance.now() - began)
          return reply
        } catch (error) {
          if (error instanceof assert.AssertionError) throw error
          lost++
          assert.ok(open && Date.now() < limit, name + ": the server did not come back")
          await wait(150)
        }
      }
    }

    // Screens: a stream each, and a fresh reading of the queue for every notice, as the app does.
    const sent = new Map<string, number>(), stations = ["Grill", "Fryer", "Packing"]
    async function screen(headers: Headers, station: string) {
      const seen = new Set<string>()
      let away = 0
      while (open) {
        const controller = new AbortController()
        try {
          const response = await fetch(server.base + "events", { headers, signal: controller.signal })
          assert.equal(response.status, 200)
          if (away) note("screen back", performance.now() - away)
          away = 0
          // Dropped now and then, as weak Wi-Fi does.
          const drop = setTimeout(() => controller.abort(), 4000 + stations.indexOf(station) * 700)
          try {
            for await (const chunk of response.body!) {
              if (!Buffer.from(chunk).includes("data:")) continue
              const { data } = await server.call<{ orders: RestaurantOrder[] }>("GET", "queue", headers), now = performance.now()
              for (const { id } of data.orders ?? []) if (!seen.has(id)) { seen.add(id); const at = sent.get(id); if (at) note("order on the kitchen screen", now - at) }
              if (!open) break
            }
          } finally { clearTimeout(drop) }
        } catch { away ||= performance.now(); await wait(200) }
      }
    }
    const kitchen = await Promise.all(stations.map(station => enroll({ station })))
    const screens = kitchen.map((headers, i) => screen(headers, stations[i]))

    // What must be true at the end, worked out from the plan alone.
    const plan = { orders: 0, canceled: 0, cents: 0, payments: 0, received: 0, cash: 0, used: new Map<number, number>() }
    const byKey = new Map((await db.ingredient.findMany()).map(i => [i.key, i.id]))
    const shift = 1, shape = (n: number) => ({ delivery: n % 10 >= 7, table: n % 10 >= 4 && n % 10 < 7, corrected: n % 25 === 3, canceled: n % 40 === 5, twice: n % 10 === 0 })
    const linesOf = (n: number, extra = 0) => [0, 1].map(k => { const item = picks[(n + k) % picks.length]; return { productId: item.id, name: item.name, id: randomUUID(), quantity: 1 + (n + k) % 3 + (k ? 0 : extra), stations: [item.station], changes: filled(item) } })
    const priced = (lines: ReturnType<typeof linesOf>) => lines.reduce((sum, line) => sum + Math.round(prepare(picks.find(i => i.id === line.productId)!, line.changes).price * 100) * line.quantity, 0)

    async function order(n: number) {
      const kind = shape(n), id = randomUUID(), now = new Date().toISOString(), fee = kind.delivery ? 500 : 0
      let lines = linesOf(n)
      const body = { id, menuVersion: menu.version, customer: kind.table ? "Mesa " + (1 + n % 20) : "Cliente " + n, orderType: kind.delivery ? "Delivery" : kind.table ? "Dine in" : "Pickup", source: kind.delivery ? "Phone" : "Counter",
        createdAt: now, promisedAt: now, status: "new", total: (priced(lines) + fee) / 100, lines,
        ...(kind.delivery ? { delivery: { phone: "(21) 97777-0002", address: "Rua Fictícia, " + n, reference: "", fee: "5.00", minutes: 30, collection: "prepaid", tendered: "" } } : {}) }
      sent.set(id, performance.now())
      const replies = await Promise.all([ask("order", "POST", "orders", body), ...(kind.twice ? [ask("order", "POST", "orders", body)] : [])])
      assert.equal(new Set(replies.map(r => r.data.number)).size, 1, "sent twice, one number")
      let revision = 0
      plan.orders++
      const snapshot = () => ({ orderId: id, status: "new", revision, paymentId: null, deliveryVersion: kind.delivery ? 0 : null, requestId: randomUUID(), reason: "Turno simulado" })
      if (kind.canceled) {
        await ask("correction", "POST", "corrections", { ...snapshot(), action: "cancel" })
        plan.canceled++
        return
      }
      if (kind.corrected && !kind.delivery) {
        lines = linesOf(n, 1)
        await ask("correction", "POST", "corrections", { ...snapshot(), action: "edit", order: { ...body, lines, total: priced(lines) / 100 } })
        revision = 1
      }
      const cents = priced(lines) + fee, method = ["cash", "pix", "credit"][n % 3]
      const payment = { action: "pay", shiftId: shift, requestId: randomUUID(), orderId: id, method, expectedDueCents: cents, revision, ...(method === "cash" ? { tendered: String(Math.ceil(cents / 100)) } : {}) }
      await Promise.all([ask("payment", "POST", "cash", payment), ...(kind.twice ? [ask("payment", "POST", "cash", payment)] : [])])
      const tasks = (await db.stationTask.findMany({ where: { orderId: id, active: true } })).map(x => x.station).sort((a, b) => Number(a === "Packing") - Number(b === "Packing"))
      for (const station of tasks) for (const status of ["preparing", "ready"]) await ask("station", "PATCH", `orders/${id}/stations/${station}`, { status, revision })
      if (kind.delivery) {
        const move = async (action: string, more = {}) => ask("delivery", "POST", "delivery", { action, orderId: id, version: (await db.delivery.findUniqueOrThrow({ where: { orderId: id } })).version, ...more })
        await move("assign", { courierId: couriers[n % couriers.length].id })
        await move("depart")
        await move("deliver")
      } else await ask("handoff", "PATCH", `orders/${id}/status`, { status: "completed", revision })
      plan.cents += cents; plan.payments++; plan.received += cents
      if (method === "cash") plan.cash += cents
      for (const line of lines) {
        const item = picks.find(i => i.id === line.productId)!, parts = [...prepare(item, line.changes).parts, ...(kind.table ? [] : packagingFor(item))]
        for (const { name, unit, amount, instruction } of parts) if (!instruction && amount > 0) {
          const used = byKey.get(ingredientKey(name, unit))!
          plan.used.set(used, (plan.used.get(used) ?? 0) + amount * line.quantity)
        }
      }
    }

    const began = performance.now()
    let next = 0, done = 0
    await Promise.all([
      ...Array.from({ length: people }, async () => { while (open && next < count) { await order(next++); done++ } }),
      (async () => { for (const part of [.25, .5, .75]) { while (open && done < count * part) await wait(20); if (!open) return; await server.kill(); const from = performance.now(); await server.start(); note("server back", performance.now() - from) } })(),
      (async () => { for (const part of [.1, .4, .9]) { while (open && done < count * part) await wait(20); if (open) await ask("backup", "POST", "data/backup", undefined) } })(),
    ])
    const seconds = (performance.now() - began) / 1000
    const endMemory = memory()

    await t.test("no order, payment or stock movement is missing or repeated", async () => {
      const mine = { source: { in: ["Phone" as const, "Counter" as const] }, id: { in: [...sent.keys()] } }
      assert.equal(await db.order.count(), demo.orders + plan.orders)
      assert.equal(await db.order.count({ where: { ...mine, canceledAt: { not: null } } }), plan.canceled)
      assert.equal(await db.order.count({ where: { ...mine, canceledAt: null, status: "completed" } }), plan.orders - plan.canceled)
      assert.equal(new Set((await db.order.findMany({ select: { number: true } })).map(o => o.number)).size, demo.orders + plan.orders)
      const sums = await db.order.aggregate({ where: { ...mine, canceledAt: null }, _sum: { total: true } }), paid = await db.payment.aggregate({ where: { orderId: { in: [...sent.keys()] }, reversedAt: null }, _sum: { amount: true }, _count: true })
      assert.deepEqual([Math.round(Number(sums._sum.total) * 100), Math.round(Number(paid._sum.amount) * 100), paid._count], [plan.cents, plan.received, plan.payments])
      const { data } = await server.call<{ cash: { expected: number } }>("GET", "queue", boss)
      assert.equal(Math.round(data.cash.expected * 100), 100_00 + plan.cash, "the drawer agrees")
      const now = await db.ingredient.findMany(), wrong = now.filter(i => Math.abs(stockBefore.get(i.id)! - Number(i.onHand) - (plan.used.get(i.id) ?? 0)) > .0005)
      assert.deepEqual(wrong.map(i => [i.name, stockBefore.get(i.id)! - Number(i.onHand), plan.used.get(i.id) ?? 0]).slice(0, 5), [], "stock used is exactly what the recipes say")
      assert.ok(plan.used.size > 0)
      const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT i.id FROM "Ingredient" i JOIN "StockMovement" m ON m."ingredientId" = i.id GROUP BY i.id HAVING i."onHand" <> sum(m.delta) OR i.reserved <> sum(m."reservedDelta")) x`
      assert.equal(n, 0, "balances and movements agree")
    })
    await t.test("no slip is stuck or came out twice by itself", async () => {
      for (const limit = Date.now() + 60_000; await db.printJob.count({ where: { status: { in: ["pending", "retry", "sending"] } } }); await wait(200)) assert.ok(Date.now() < limit, "slips still waiting")
      assert.equal(await db.printJob.count({ where: { status: "failed" } }), 0)
      // Only what was being printed at the instant of a crash is left for a person.
      assert.ok(await db.printJob.count({ where: { status: "uncertain" } }) <= 3 * 4)
      assert.deepEqual(await db.$queryRaw`SELECT event FROM "PrintJob" GROUP BY event, "printerId" HAVING count(*) > 1`, [])
    })
    await t.test("the last copy restores every row in a rehearsal", async () => {
      const from = performance.now()
      const { data } = await server.call<{ rehearsal: { result: string } }>("POST", "data/backup/rehearse", boss, {})
      assert.equal(data.rehearsal.result, "passed")
      note("copy, restore and comparison", performance.now() - from)
    })
    open = false
    const at = (list: number[], part: number) => Math.round(list.toSorted((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))])
    t.diagnostic(`${count} orders in ${seconds.toFixed(0)} s, ${people} people, ${stations.length} kitchen screens, 3 crashes, ${lost} requests without an answer, all repeated`)
    for (const [name, list] of Object.entries(times)) t.diagnostic(`${name}: ${list.length} times, median ${at(list, .5)} ms, 95% ${at(list, .95)} ms, worst ${at(list, 1)} ms`)
    t.diagnostic(`server memory: ${startMemory} MB at the start, ${endMemory} MB at the end`)
    await server.kill()
    await Promise.all(screens)
  } finally {
    open = false
    await server.kill()
    await db.$disconnect()
    rmSync(home, { recursive: true, force: true, maxRetries: 5 })
  }
})
