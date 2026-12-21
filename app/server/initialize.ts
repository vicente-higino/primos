import { db } from "./db.ts"

/** Marks a new, empty database as the restaurant's own: no demo orders and no demo reset. Later starts change nothing. */
export async function initialize() {
  return db.$transaction(async tx => {
    if (await tx.serviceState.count()) return false
    if (await tx.order.count() || await tx.device.count() || await tx.staff.count())
      throw new Error("A base tem registros, mas não foi inicializada. Nada foi alterado.")
    await tx.serviceState.create({ data: { id: 1, origin: "local", lastNumber: 1000 } })
    return true
  })
}
