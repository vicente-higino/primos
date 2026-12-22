import { financeReport } from "../server/finance.ts"
import { peakPeriod } from "../server/peaks.ts"
import { contribution, sumDays } from "../src/finance.ts"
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
        id serial, method text, amount numeric(14,2), "paidAt" timestamptz, "reversedAt" timestamptz, "customerId" int, fee numeric(14,2)
      ) ON COMMIT DROP`
      await tx.$executeRaw`CREATE TEMP TABLE "OrderCorrection" (
        "paymentId" int, method text, refund numeric(14,2), "createdAt" timestamptz, "feeRefund" numeric(14,2)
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
        sales: { cash: { name: "Dinheiro", amount: 8.70, count: 1 }, pix: { name: "Pix", amount: 10.05, count: 2 }, credit: { name: "Crédito", amount: 0, count: 0 }, debit: { name: "Débito", amount: 0, count: 0 } },
      })
      await tx.$executeRaw`ALTER TABLE pg_temp."Payment" ADD COLUMN "orderId" text DEFAULT 'one'`
      await tx.$executeRaw`CREATE TEMP TABLE "StockMovement" (
        "orderId" text, kind text, delta numeric, "unitCost" numeric, "createdAt" timestamptz
      ) ON COMMIT DROP`
      await tx.$executeRaw`CREATE TEMP TABLE "Delivery" ("orderId" text, "courierPay" numeric, "courierId" int) ON COMMIT DROP`
      await tx.$executeRaw`CREATE TEMP TABLE "DeliveryEvent" ("orderId" text, state text, "createdAt" timestamptz) ON COMMIT DROP`
      await tx.$executeRaw`INSERT INTO pg_temp."StockMovement" VALUES
        ('one', 'consume', -3, 1.555, ${midnight}), ('one', 'return', 2, 1.555, ${midnight}),
        (NULL, 'waste', -2, 0.01, ${midnight}), (NULL, 'spoilage', -1, 1, ${midnight}),
        (NULL, 'waste', -1, 0, ${midnight}), (NULL, 'receipt', 100, 5, ${midnight}),
        (NULL, 'waste', -1, 9, ${midnight}::timestamptz - interval '1 ms')`
      await tx.$executeRaw`INSERT INTO pg_temp."Delivery" VALUES ('one', 5.05), ('two', NULL)`
      await tx.$executeRaw`INSERT INTO pg_temp."DeliveryEvent" VALUES
        ('one', 'assigned', ${midnight}), ('one', 'delivered', ${midnight}), ('two', 'delivered', ${midnight})`
      const { days } = await financeReport(empty.day, empty.day, tx)
      assert.deepEqual(days, [{ day: empty.day, gross: 2000, refunds: 125, methods: { cash: 870, pix: 1005 }, credit: 0, repaid: 0, courtesies: 0, fees: 0, unknownFees: 2,
        receipts: 3, ingredients: 156, waste: 102, couriers: 505, withoutStock: 0, uncosted: 1, unrated: 1 }])
      assert.equal(contribution(sumDays(days)), 1112)
      const yesterday = new Date(+midnight - 86400000).toISOString().slice(0, 10)
      const period = await financeReport(yesterday, empty.day, tx)
      assert.equal(period.days[1].withoutStock, 0)
      assert.equal(period.days[1].waste, 900)
      assert.equal(sumDays(period.days).refunds, 925)
      assert.equal(sumDays(period.days).methods.pix, 50205)
      // Peak hours cut the day at the same local midnight, for creation and for payment.
      await tx.$executeRaw`CREATE TEMP TABLE "Order" (id text, "createdAt" timestamptz, "canceledAt" timestamptz, "onlinePaid" boolean,
        total numeric(14,2), source text, "orderType" text) ON COMMIT DROP`
      await tx.$executeRaw`INSERT INTO pg_temp."Order" VALUES
        ('one', ${midnight}, NULL, false, 10, 'Counter', 'Pickup'),
        ('before', ${midnight}::timestamptz - interval '1 ms', NULL, false, 10, 'Counter', 'Pickup'),
        ('last', ${midnight}::timestamptz + interval '24 hours' - interval '1 ms', NULL, false, 10, 'Phone', 'Delivery'),
        ('canceled', ${midnight}::timestamptz + interval '1 hour', now(), false, 10, 'Counter', 'Pickup'),
        ('after', ${midnight}::timestamptz + interval '24 hours', NULL, false, 10, 'Counter', 'Pickup')`
      const weekday = midnight.getUTCDay() || 7
      const peaks = await peakPeriod(empty.day, empty.day, {}, tx)
      assert.deepEqual(peaks.orders, [{ weekday, hour: 0, orders: 1, canceled: 0 }, { weekday, hour: 1, orders: 0, canceled: 1 },
        { weekday, hour: 23, orders: 1, canceled: 0 }])
      // The first refund belongs to the receipt of 500 the day before, and stays with it.
      assert.deepEqual(peaks.hours, [{ hour: 0, received: 995, refunds: 800, paid: 1 }, { hour: 23, received: 1005, refunds: 0, paid: 1 }])
      assert.deepEqual(peaks.total, { received: 2000, refunds: 800, paid: 1 })
      const phone = await peakPeriod(empty.day, empty.day, { source: "Phone", type: "Delivery" }, tx)
      assert.deepEqual([phone.orders.length, phone.total.received], [1, 0])
    })
  } finally {
    await db.$disconnect()
  }
})
