import { Prisma } from "../../generated/prisma/client.ts"
import { money } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { startPaid } from "../store/pix.ts"
import { repeated } from "../once.ts"
import { activeCourtesies, activeReceipts, courtesyTotal, receiptSummary } from "../receipts.ts"
import { refuseWhileCharging } from "./charging.ts"
import { PaymentError } from "./config.ts"

type By = { actor: string; deviceId: string }
export type CourtesyCommand = { requestId?: string; orderId: string; revision: number; reason: string } & (
  | { action: "grant"; amountCents: number; expectedDueCents: number } | { action: "revoke" })

/**
 * Gives away part or all of what an order still owes. It is not a payment: it never reaches the drawer, a provider or
 * a customer's debt, and the kitchen and stock carry on as for any other order.
 */
export function changeCourtesy(command: CourtesyCommand, by: By, approvedBy?: string) {
  const reason = command.reason.trim()
  if (!reason || reason.length > 240) throw new PaymentError("Informe o motivo em até 240 caracteres.")
  const { requestId, ...content } = command
  return db.$transaction(async tx => {
    if (await repeated(tx, requestId, by, content)) return
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${command.orderId} FOR UPDATE`
    await refuseWhileCharging(tx, command.orderId)
    const order = await tx.order.findUnique({ where: { id: command.orderId }, include: { payments: activeReceipts, courtesies: activeCourtesies, delivery: true } })
    if (!order || order.canceledAt || order.status === "completed" || order.revision !== command.revision)
      throw new PaymentError("O pedido mudou. Confira antes de continuar.")
    if (order.onlinePaid) throw new PaymentError("Pedido pago no iFood. Não há valor a receber.")
    const job = order.delivery
    if (job && ["dispatched", "failed", "delivered"].includes(job.state)) throw new PaymentError("Esta entrega já saiu. Aguarde o retorno.")
    const record = (action: string, detail: string) => tx.managementEvent.create({ data: { ...by, action, target: "#" + order.number,
      detail: [detail, reason, approvedBy && "aprovado por " + approvedBy].filter(Boolean).join(" · ") } })
    if (command.action === "revoke") {
      if (!order.courtesies.length) throw new PaymentError("Este pedido não tem cortesia.")
      await tx.courtesy.updateMany({ where: { orderId: order.id, revokedAt: null }, data: { revokedAt: new Date(), revokedBy: by.actor, revokeReason: reason } })
      // Unless someone already received it here, the courier collects again what was agreed.
      const planned = await tx.courtesy.findFirst({ where: { orderId: order.id, collection: { not: null } }, orderBy: { id: "desc" } })
      if (job?.collection === "prepaid" && planned?.collection && !order.payments.length && command.revision === order.revision)
        await tx.delivery.update({ where: { orderId: order.id }, data: { collection: planned.collection, tendered: planned.tendered, version: { increment: 1 },
          events: { create: { ...by, state: job.state, courierId: job.courierId, reason: "Cortesia desfeita · cobrar na entrega" } } } })
      await record("Cortesia desfeita", money(courtesyTotal(order.courtesies).toNumber()))
      return
    }
    if (!(await tx.paymentPolicy.findUniqueOrThrow({ where: { id: 1 } })).courtesies) throw new PaymentError("Cortesias estão desativadas em Gestão.")
    const due = order.total.minus(receiptSummary(order.payments).collected).minus(courtesyTotal(order.courtesies)).times(100).toNumber()
    if (due !== command.expectedDueCents) throw new PaymentError("O saldo mudou. Confira o valor da cortesia.")
    if (command.amountCents > due) throw new PaymentError("A cortesia passa do saldo de " + money(due / 100) + ".")
    if (job && job.collection !== "prepaid") {
      // The courier collects the whole total at the door, so a partial gift would be charged anyway.
      if (command.amountCents < due) throw new PaymentError("Mude o recebimento desta entrega para o caixa antes de dar uma cortesia parcial.")
      await tx.delivery.update({ where: { orderId: order.id }, data: { collection: "prepaid", tendered: null, version: { increment: 1 },
        events: { create: { ...by, state: job.state, courierId: job.courierId, reason: "Cortesia · nada a cobrar na entrega" } } } })
    }
    const amount = new Prisma.Decimal(command.amountCents).div(100)
    await tx.courtesy.create({ data: { ...by, orderId: order.id, amount, reason, approvedBy,
      ...(job && job.collection !== "prepaid" ? { collection: job.collection, tendered: job.tendered } : {}) } })
    await startPaid(tx, order.id, by, "Cortesia")
    await record("Cortesia", money(amount.toNumber()) + (command.amountCents === due ? "" : " de " + money(due / 100)))
  })
}
