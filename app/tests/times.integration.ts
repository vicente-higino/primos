import assert from "node:assert/strict"
import test, { after } from "node:test"
import { randomUUID } from "node:crypto"
import { db } from "../server/db.ts"
import { kitchenLoad } from "../server/load.ts"
import { currentMenu } from "../server/menu.ts"
import { changeOrder, correctOrder, saveOrder } from "../server/orders.ts"
import { timesReport } from "../server/times.ts"
import type { Station } from "../src/domain.ts"
import { deadlineCounts } from "../src/ticketLabels.ts"
import { loadFilter, timingIssues, type TimesFilter } from "../src/times.ts"
import { audit, isolated, manager, sale, setup } from "./operations.ts"
import { recordCash } from "../server/cash.ts"

// One database for the whole file: each test removes its orders from the report by canceling them at the end.
const options = { skip: !isolated }
const week: TimesFilter = { days: 7, part: "all", week: "all" }
const minute = 60_000
const ago = (minutes: number) => Date.now() - minutes * minute
const times = async (station: Station = "Grill", filter = week) => (await timesReport(filter)).stations.find(row => row.station === station)

async function both() {
  const drink = (await currentMenu()).items.find(i => i.station === "Drinks" && !i.groups.length)!
  const input = await sale()
  return { ...input, total: input.total + drink.base, lines: [...input.lines,
    { id: randomUUID(), name: drink.name, productId: drink.id, stations: ["Drinks" as const], quantity: 1, changes: {} }] }
}

async function finish(id: string, stations: Station[], revision = 0) {
  for (const station of stations) for (const status of ["preparing", "ready"] as const)
    assert.ok("order" in await changeOrder(id, { station, status }, audit, revision), station)
}

/** Puts an order's recorded events at the given times: created, then [Iniciar preparo, Pronto] per station, in minutes after it. */
async function place(id: string, created: number, taps: Partial<Record<Station, [number, number]>>, promised = 60) {
  const at = (minutes: number) => new Date(created + minutes * minute)
  await db.order.update({ where: { id }, data: { createdAt: at(0), promisedAt: at(promised) } })
  await db.stationTaskEvent.updateMany({ where: { orderId: id, toStatus: "pending" }, data: { changedAt: at(0) } })
  for (const [station, [start, done]] of Object.entries(taps)) {
    await db.stationTaskEvent.updateMany({ where: { orderId: id, station, toStatus: "preparing" }, data: { changedAt: at(start) } })
    await db.stationTaskEvent.updateMany({ where: { orderId: id, station, toStatus: "ready" }, data: { changedAt: at(done) } })
  }
  const last = Math.max(...Object.values(taps).map(([, done]) => done))
  await db.orderEvent.updateMany({ where: { orderId: id, toStatus: "ready" }, data: { changedAt: at(last) } })
}

/** `count` finished Chapa orders, ten minutes apart, each with the same queue and preparation. */
async function shift(count: number, end: number, queue: number, work: number, promised?: number) {
  const ids: string[] = []
  for (let i = 0; i < count; i++) {
    const { id } = await saveOrder(await sale(), audit, false)
    await finish(id, ["Grill"])
    await place(id, end - i * 10 * minute, { Grill: [queue, queue + work] }, promised)
    ids.push(id)
  }
  return ids
}

const clear = () => db.order.updateMany({ data: { canceledAt: new Date() } })
after(() => db.$disconnect())

test("tickets tapped together have a total but no queue or preparation", options, async () => {
  await setup()
  assert.equal(await times(), undefined, "demo orders created already in progress were never tapped")
  // Two screens tapping at once: one tap wins each time, so the ticket is counted once.
  const { id } = await saveOrder(await sale(), audit, false)
  for (const status of ["preparing", "ready"] as const) {
    const results = await Promise.all([1, 2].map(() => changeOrder(id, { station: "Grill", status }, audit)))
    assert.equal(results.filter(result => "order" in result).length, 1)
  }
  assert.equal(await db.stationTaskEvent.count({ where: { orderId: id, fromStatus: { not: null } } }), 2)
  await place(id, ago(300), { Grill: [20, 20] })
  let row = (await times())!
  assert.deepEqual([row.finished, row.usable, row.together, row.queue, row.work, row.total], [1, 0, 1, null, null, 20])
  assert.deepEqual(timingIssues(row), ["together", "few"])

  // Real preparations bring real figures, untouched by the ticket tapped together.
  await shift(3, ago(60), 4, 6)
  row = (await times())!
  assert.deepEqual([row.finished, row.usable, row.together, row.queue, row.work], [4, 3, 1, 4, 6])
  // A forgotten Pronto is counted apart, and in only one place.
  await shift(1, ago(400), 5, 130)
  row = (await times())!
  assert.deepEqual([row.finished, row.usable, row.together, row.unstarted, row.dropped], [5, 3, 1, 0, 1])
  // An order that arrived already in preparation has no start to measure.
  const [arrived] = await shift(1, ago(500), 0, 7)
  await db.stationTaskEvent.updateMany({ where: { orderId: arrived, toStatus: "preparing" }, data: { fromStatus: null } })
  row = (await times())!
  assert.deepEqual([row.finished, row.usable, row.together, row.unstarted, row.dropped, row.work], [6, 3, 1, 1, 1, 6])
  await clear()
})

test("Embalagem's queue starts when the other stations are ready", options, async () => {
  const { id } = await saveOrder(await both(), audit, false)
  assert.ok("error" in await changeOrder(id, { station: "Packing", status: "preparing" }, audit))
  await finish(id, ["Grill", "Drinks", "Packing"])
  await place(id, ago(200), { Grill: [2, 14], Drinks: [1, 3], Packing: [16, 19] })
  const report = await timesReport(week)
  assert.deepEqual(report.stations.map(row => [row.station, row.queue, row.work, row.total]),
    [["Grill", 2, 12, 14], ["Drinks", 1, 2, 3], ["Packing", 2, 3, 5]])
  assert.equal(report.orders?.median, 19)

  // Finished means handed over, after the food was ready.
  assert.equal(report.fulfilled, null)
  await recordCash({ action: "pay", shiftId: 1, method: "pix", orderId: id }, manager, audit.deviceId)
  assert.ok("order" in await changeOrder(id, { status: "completed" }, audit))
  const { createdAt } = await db.order.findUniqueOrThrow({ where: { id } })
  await db.orderEvent.updateMany({ where: { orderId: id, toStatus: "completed" }, data: { changedAt: new Date(createdAt.getTime() + 25 * minute) } })
  assert.equal((await timesReport(week)).fulfilled?.median, 25)
  await clear()
})

test("reopened and canceled orders are left out and counted", options, async () => {
  const [kept, reopened, canceled] = await shift(3, ago(60), 4, 6)
  const before = (await timesReport(week)).excluded
  const row = await db.order.findUniqueOrThrow({ where: { id: reopened } })
  const correction = { revision: 0, status: row.status, reason: "Teste", paymentId: null, deliveryVersion: null }
  await correctOrder({ ...correction, action: "edit", orderId: reopened }, audit, true, await both())
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: reopened } })).status, "preparing")
  await correctOrder({ ...correction, action: "cancel", orderId: canceled }, audit, true)
  // Tapping the reopened order ready again does not bring it back.
  const open = await db.stationTask.findMany({ where: { orderId: reopened, active: true, status: { not: "ready" } } })
  const stations = open.map(task => task.station).sort((a, b) => Number(a === "Packing") - Number(b === "Packing"))
  await finish(reopened, stations, 1)
  const report = await timesReport(week)
  assert.deepEqual(report.stations.map(s => [s.station, s.finished, s.usable]), [["Grill", 1, 1]])
  assert.deepEqual(report.excluded, { canceled: before.canceled + 1, edited: before.edited + 1 })
  assert.ok(kept)
  await clear()
})

test("late and last-minute tickets match the kitchen's five-minute warning", options, async () => {
  // Ready 10 minutes after creation, against deadlines around the warning's edges.
  const deadlines = [9.99, 10, 12, 15, 15.01, 30]
  const ready = Date.now()
  for (const [i, promised] of deadlines.entries()) await shift(1, ago(100 + i * 10), 4, 6, promised)
  const row = (await times())!
  const board = deadlineCounts(deadlines.map(promised => ({ promisedAt: new Date(ready + (promised - 10) * minute).toISOString() })), ready)
  assert.deepEqual(board, { late: 1, atRisk: 3 })
  assert.deepEqual([Math.round(row.late * 6), Math.round(row.tight * 6)], [board.late, board.atRisk])
  await clear()
})

test("the kitchen load needs reliable times, and periods are compared", options, async t => {
  let skip = 0
  const now = Date.now
  // Steps past the five minutes the measured times are kept.
  const load = async () => { skip += 6 * minute; const mock = t.mock.method(Date, "now", () => now() + skip); try { return await kitchenLoad() } finally { mock.mock.restore() } }
  // Two waiting orders, one of them started.
  const waiting = [await saveOrder(await sale(), audit, false), await saveOrder(await sale(), audit, false)]
  assert.ok("order" in await changeOrder(waiting[0].id, { station: "Grill", status: "preparing" }, audit))

  await shift(19, ago(60), 4, 6)
  assert.deepEqual(await load(), {}, "19 tickets are not enough")
  await shift(1, ago(260), 4, 6)
  assert.deepEqual(await load(), { Grill: 9 })

  // Twenty good tickets stop counting once too many are tapped together.
  const together = await shift(9, ago(500), 10, 0)
  assert.deepEqual(timingIssues((await times("Grill", loadFilter))!), ["together"])
  assert.deepEqual(await load(), {})
  const promise = await saveOrder(await sale(), audit, false)
  const menu = (await currentMenu()).items.find(item => item.id === promise.lines[0].productId)!
  const saved = await db.order.findUniqueOrThrow({ where: { id: promise.id } })
  assert.equal((saved.promisedAt.getTime() - saved.createdAt.getTime()) / minute, menu.minutes ?? 20, "the deadline is the plain Preparo")

  // The period before is the same length and never overlaps.
  await db.order.updateMany({ where: { id: { in: together } }, data: { canceledAt: new Date() } })
  await shift(20, ago(9 * 24 * 60), 5, 8)
  const report = await timesReport(week)
  const row = report.stations.find(station => station.station === "Grill")!
  assert.deepEqual([row.usable, row.queue, row.work], [20, 4, 6])
  assert.deepEqual([row.before?.usable, row.before?.queue, row.before?.work, row.before?.total], [20, 5, 8, 13])
  // The estimate always looks at 28 days, whatever the filter.
  assert.equal(report.load.find(station => station.station === "Grill")?.usable, 40)
  assert.deepEqual((await timesReport(loadFilter)).stations.find(station => station.station === "Grill")?.before, null)
})
