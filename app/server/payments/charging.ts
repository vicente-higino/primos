import type { Prisma } from "../../generated/prisma/client.ts"
import { openStates } from "../../src/machineCharge.ts"
import { PaymentError } from "./config.ts"

/** Rows of the partial unique indexes in the migration. */
export const openCharge = { state: { in: [...openStates] } } satisfies Prisma.MachineChargeWhereInput

/** The customer may be paying right now. Call with the order locked, before changing what it owes or receiving it another way. */
export async function refuseWhileCharging(tx: Prisma.TransactionClient, orderId: string) {
  const row = await tx.machineCharge.findFirst({ where: { orderId, ...openCharge }, select: { terminal: { select: { name: true } } } })
  if (row) throw new PaymentError(`Há uma cobrança aberta na maquininha ${row.terminal.name}. Conclua ou cancele no Caixa antes.`)
}
