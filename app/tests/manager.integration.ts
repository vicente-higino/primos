import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { dailySales } from "../server/manager.ts"

test("daily sales use the local receipt day, ignore reversals and retain centavos", async () => {
  try {
    await db.$transaction(async tx => {
      const [zone] = await tx.$queryRaw<{ zone: string }[]>`SELECT current_setting('TimeZone') AS zone`
      assert.equal(zone.zone, "UTC")
      // Shadow only this connection's payment source. Never insert into the restaurant ledger.
      await tx.$executeRaw`CREATE TEMP TABLE "Payment" (
        id serial, method text, amount numeric(14,2), "paidAt" timestamptz, "reversedAt" timestamptz
      ) ON COMMIT DROP`
      await tx.$executeRaw`CREATE TEMP TABLE "OrderCorrection" (
        "paymentId" int, method text, refund numeric(14,2), "createdAt" timestamptz
      ) ON COMMIT DROP`
      const empty = await dailySales(tx)
      assert.equal(empty.total, 0)
      const midnight = new Date(empty.day + "T00:00:00-03:00")
      await tx.$executeRaw`INSERT INTO pg_temp."Payment" (method, amount, "paidAt", "reversedAt")
        VALUES ('pix', 500, ${midnight}::timestamptz - interval '1 ms', NULL),
          ('cash', 9.95, ${midnight}, NULL),
          ('pix', 10.01, ${midnight}::timestamptz + interval '23 hours', NULL),
          ('pix', 0.04, ${midnight}::timestamptz + interval '24 hours' - interval '1 ms', NULL),
          ('cash', 800, ${midnight}::timestamptz + interval '24 hours', NULL),
          ('card', 50, ${midnight}, now())`
      await tx.$executeRaw`INSERT INTO pg_temp."OrderCorrection" VALUES
        (1, 'cash', 1.25, ${midnight}), (2, 'pix', 8, ${midnight}::timestamptz - interval '1 ms')`
      assert.deepEqual(await dailySales(tx), {
        day: empty.day, total: 18.75,
        sales: { cash: { amount: 8.70, count: 1 }, pix: { amount: 10.05, count: 2 }, card: { amount: 0, count: 0 } },
      })
    })
  } finally {
    await db.$disconnect()
  }
})
