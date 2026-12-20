import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { timesReport } from "../server/times.ts"
import { checkout, isolated, setup } from "./operations.ts"

const filter = { days: 7, part: "all", week: "all" } as const
const grill = async () => (await timesReport(filter)).stations.find(row => row.station === "Grill")

test("Station work time leaves out tickets started and marked ready together", { skip: !isolated }, async () => {
  try {
    await setup()
    const before = await grill() ?? { worked: 0, together: 0 }
    // Three tickets with 6 minutes of work and two where both taps came 2 seconds apart, 30 minutes apart each.
    const work = [360, 360, 360, 2, 2]
    for (const [i, seconds] of work.entries()) {
      const order = await checkout()
      const created = new Date(Date.now() - (i + 2) * 30 * 60_000)
      const started = new Date(created.getTime() + 10 * 60_000)
      const done = new Date(started.getTime() + seconds * 1000)
      for (const [status, at] of [["pending", created], ["preparing", started], ["ready", done]] as const)
        await db.stationTaskEvent.updateMany({ where: { orderId: order.id, station: "Grill", toStatus: status }, data: { changedAt: at } })
    }
    const row = await grill()
    assert.ok(row)
    assert.equal(row.worked - before.worked, 3)
    assert.equal(row.together - before.together, 2)
    if (before.worked === 0) {
      assert.equal(row.work, 6)
      assert.equal(row.wait, 10)
    }
  } finally {
    await db.$disconnect()
  }
})
