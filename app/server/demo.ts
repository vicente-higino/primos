import { db } from "./db.ts"
import { restoreDemoOrders } from "./orders.ts"

try {
  if (await db.serviceState.count() || await db.order.count() || await db.device.count())
    throw new Error("Demo initialization requires an empty database.")
  await restoreDemoOrders()
} finally {
  await db.$disconnect()
}
