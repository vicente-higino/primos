import { completeDelivery } from "./delivery.ts"
import { balance } from "./balance.ts"
import { activeReceipts, receiptSummary, replaceReceipt } from "./receipts.ts"
import { repeated } from "./once.ts"
import { Prisma } from "../generated/prisma/client.ts"
import { cents, methods, type Drawer } from "../src/cash.ts"
import { canOperateShift, canReceive, permissions, type Employee } from "../src/staff.ts"
import type { Terminal } from "../src/terminals.ts"
import { db } from "./db.ts"
import { orderReceipt, printableOrder } from "./orders.ts"
import { enqueue, receiptTicket, timestamp } from "./printing/tickets.ts"
import { money } from "../src/ticketLabels.ts"

export class CashError extends Error {}

function amount(value: unknown) {
  const units = cents(value)
  if (units === null) throw new CashError("Informe um valor válido em reais, com até duas casas decimais.")
  return new Prisma.Decimal(units).div(100)
}

const details = {
  refunds: { orderBy: { id: "desc" }, select: { method: true, refund: true, actor: true, reason: true, createdAt: true, order: { select: { number: true } } } },
  payments: { orderBy: [{ paidAt: "desc" }, { id: "desc" }], include: { _count: { select: { refunds: true } },
    replaces: { select: { method: true } }, replacement: { select: { method: true } }, order: { select: { number: true, status: true, delivery: { select: { collection: true, courier: { select: { name: true } } } } } } } },
  movements: { orderBy: { id: "desc" } },
} satisfies Prisma.CashShiftInclude

type Statement = Prisma.CashShiftGetPayload<{ include: typeof details }>

function statement(shift: Statement): Drawer {
  const summary = balance(shift.opening, shift.payments, shift.movements, shift.refunds)
  const { totals, correctionCount } = summary
  const receipts = shift.payments.map(row => ({
    recordedBy: row.recordedBy ?? shift.openedBy,
    refunded: row._count.refunds > 0, courier: row.order.delivery?.collection !== "prepaid" ? row.order.delivery?.courier?.name : undefined,
    id: row.id, orderId: row.orderId, number: row.order.number, completed: row.order.status === "completed",
    reversal: row.reversedAt && row.reversedBy && row.reversalReason
      ? { actor: row.reversedBy, reason: row.reversalReason, at: row.reversedAt.toISOString() } : null,
    correctedFrom: row.replaces?.method, correctedTo: row.replacement?.method,
    method: row.method, amount: row.amount.toNumber(), tendered: row.tendered.toNumber(), paidAt: row.paidAt.toISOString(),
  }))
  const expected = shift.expected ?? summary.expected
  return {
    refunds: shift.refunds.flatMap(row => row.method ? [{ number: row.order.number, method: row.method, amount: row.refund.toNumber(),
      reason: row.reason, actor: row.actor, at: row.createdAt.toISOString() }] : []),
    movements: shift.movements.map(({ id, amount, reason, actor, createdAt, kind }) =>
      ({ id, amount: amount.toNumber(), reason, actor, createdAt: createdAt.toISOString(), kind })),
    correctionCount, deposits: summary.deposits.toNumber(), withdrawals: summary.withdrawals.toNumber(),
    id: shift.id, openedBy: shift.openedBy, openedAt: shift.openedAt.toISOString(), opening: shift.opening.toNumber(),
    closedAt: shift.closedAt?.toISOString() ?? null, closedBy: shift.closedBy,
    receipts, totals: { cash: totals.cash.toNumber(), pix: totals.pix.toNumber(), card: totals.card.toNumber() },
    expected: expected.toNumber(), counted: shift.counted?.toNumber() ?? null,
    difference: shift.counted?.minus(expected).toNumber() ?? null,
  }
}

export async function drawer(staff: Employee) {
  const shift = await db.cashShift.findFirst({
    where: permissions(staff)["cash.allShifts"] ? {} : { OR: [{ closedAt: null }, { openedBy: staff.login }] },
    orderBy: { id: "desc" }, include: details,
  })
  return shift ? statement(shift) : null
}

export async function history(staff: Employee, before?: number, reports = false) {
  const all = reports || permissions(staff)["cash.allShifts"]
  const rows = await db.cashShift.findMany({
    where: { closedAt: { not: null }, openedBy: all ? undefined : staff.login,
      id: before ? { lt: before } : undefined },
    orderBy: { id: "desc" }, take: 11, include: details,
  })
  return { shifts: rows.slice(0, 10).map(statement), more: rows.length > 10 }
}

/**
 * The order behind one receipt, without customer details, to read its items and print it again. For the shifts this employee may already read:
 * any shift with cash.allShifts or reports.view, otherwise the open shift and their own.
 */
export async function receiptItems(staff: Employee, paymentId: number, reports = false) {
  const row = await db.payment.findUnique({ where: { id: paymentId },
    select: { orderId: true, shift: { select: { openedBy: true, closedAt: true } } } })
  if (!row) return null
  const all = reports || permissions(staff)["cash.allShifts"]
  if (!all && row.shift.closedAt && row.shift.openedBy !== staff.login) return null
  const order = await orderReceipt(row.orderId)
  return order && { lines: order.lines, demo: row.orderId.startsWith("demo-"), order }
}

export async function recordCash(body: Record<string, unknown>, staff: Employee, deviceId: string, terminal: Terminal | null = null) {
  const { requestId, ...request } = body
  return db.$transaction(async tx => {
    // Before any other check: the shift may have closed or the receipt been reversed since the original was recorded.
    if (await repeated(tx, requestId, { actor: staff.login, deviceId }, request)) return
    if (body.action === "open") {
      // The partial unique index handles simultaneous openings.
      await tx.cashShift.create({ data: { opening: amount(body.opening), openedBy: staff.login } })
      return
    }
    const id = body.shiftId
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || id > 2147483647)
      throw new CashError("Caixa inválido.")
    // A close waits for any in-flight payment, then checks the operator's snapshot.
    await tx.$queryRaw`SELECT id FROM "CashShift" WHERE id = ${id} FOR UPDATE`
    const shift = await tx.cashShift.findUnique({ where: { id } })
    if (!shift || shift.closedAt) throw new CashError("Caixa fechado. Confira o turno atual.")
    const receiving = body.action === "pay" || body.action === "settle"
    if (!(receiving ? canReceive(staff, shift.openedBy, terminal) : canOperateShift(staff, shift.openedBy)))
      throw new CashError("Caixa aberto por outro operador.")
    // The Delivery screen receives only deliveries; counter sales stay in the Caixa.
    const deliveryOnly = terminal === "Delivery"
    if (body.action === "close" || body.action === "move" || body.action === "reverse" || body.action === "replace") {
      const payments = await tx.payment.findMany({ where: { shiftId: id } })
      const movements = await tx.cashMovement.findMany({ where: { shiftId: id } })
      const refunds = await tx.orderCorrection.findMany({ where: { shiftId: id }, select: { method: true, refund: true } })
      const { expected, correctionCount, totals, deposits, withdrawals } = balance(shift.opening, payments, movements, refunds)
      if ((body.correctionCount ?? 0) !== correctionCount)
        throw new CashError("O caixa mudou. Confira as movimentações novamente.")
      if (body.action === "close") {
        if (payments.length !== body.paymentCount) throw new CashError("Os recebimentos mudaram. Confira o caixa novamente.")
        const closed = await tx.cashShift.update({ where: { id }, data: {
          closedAt: new Date(), closedBy: staff.login, counted: amount(body.counted), expected,
        } })
        const brl = (n: Prisma.Decimal) => money(n.toNumber())
        await enqueue(tx, [{ kind: "closing", number: String(id), token: id,
          lines: [timestamp(closed.closedAt!), "Fundo " + brl(shift.opening), "Dinheiro " + brl(totals.cash),
            "Pix " + brl(totals.pix), "Cartão " + brl(totals.card), "Suprimentos " + brl(deposits),
            "Sangrias " + brl(withdrawals), "Esperado " + brl(expected), "Contado " + brl(closed.counted!),
            "Diferença " + brl(closed.counted!.minus(expected))] }])
        return
      }
      if (!permissions(staff)["cash.correct"]) throw new CashError("Sua função não permite corrigir o caixa.")
      const reason = typeof body.reason === "string" ? body.reason.trim() : ""
      if (!reason || reason.length > 240) throw new CashError("Informe o motivo em até 240 caracteres.")
      if (body.action === "move") {
        const { kind } = body
        if (kind !== "withdrawal" && kind !== "deposit") throw new CashError("Movimentação inválida.")
        const value = amount(body.amount)
        if (value.lte(0)) throw new CashError("Informe um valor maior que zero.")
        if (kind === "withdrawal" && value.gt(expected)) throw new CashError("Dinheiro insuficiente no caixa.")
        await tx.cashMovement.create({ data: { shiftId: id, actor: staff.login, deviceId, reason, amount: value, kind } })
        return
      }
      const receipt = payments.find(row => row.id === body.paymentId && !row.reversedAt)
      if (!receipt) throw new CashError("Pagamento indisponível ou já estornado.")
      if (receipt.method === "cash" && receipt.amount.gt(expected)) throw new CashError("Dinheiro insuficiente para o estorno.")
      if (body.action === "replace") {
        const { method } = body
        if ((method !== "cash" && method !== "pix" && method !== "card") || method === receipt.method) throw new CashError("Escolha outra forma de pagamento.")
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${receipt.orderId} FOR UPDATE`
        if (await tx.orderCorrection.count({ where: { paymentId: receipt.id } })) throw new CashError("Pagamento com reembolso registrado.")
        const tendered = method === "cash" ? amount(body.tendered) : receipt.amount
        if (tendered.lt(receipt.amount)) throw new CashError("Valor recebido menor que o pagamento.")
        const replacement = await replaceReceipt(tx, receipt, { method, tendered, reason, actor: staff.login, deviceId })
        await receiptTicket(tx, await printableOrder(tx, receipt.orderId), replacement)
        return
      }
      const [order] = await tx.$queryRaw<{ completed: boolean }[]>
        `SELECT status = 'completed' AS completed FROM "Order" WHERE id = ${receipt.orderId} FOR UPDATE`
      if (!order || order.completed !== body.completed)
        throw new CashError("A situação do pedido mudou. Confira a entrega antes de estornar.")
      if (await tx.orderCorrection.count({ where: { paymentId: receipt.id } })) throw new CashError("Pagamento com reembolso registrado.")
      const delivery = await tx.delivery.findUnique({ where: { orderId: receipt.orderId } })
      if (delivery && ["dispatched", "failed"].includes(delivery.state))
        throw new CashError("Aguarde a entrega ou o retorno antes de estornar.")
      await tx.payment.update({ where: { id: receipt.id }, data: {
        reversedAt: new Date(), reversedBy: staff.login, reversalReason: reason, reversalDevice: deviceId,
      } })
      const sale = await tx.order.findUniqueOrThrow({ where: { id: receipt.orderId } })
      await enqueue(tx, [{ kind: "refund", token: "reverse-" + receipt.id, orderId: sale.id, number: sale.number,
        lines: ["ESTORNO · Recebimento " + receipt.id, money(receipt.amount.toNumber())] }])
      return
    }
    if (body.action === "settle") {
      const { courierId, orders } = body
      if (!Array.isArray(orders) || !orders.length || orders.length > 50 || typeof courierId !== "number"
        || new Set(orders.map(o => o?.orderId)).size !== orders.length) throw new CashError("Acerto inválido.")
      // Each order passes the single-payment checks; one refusal records nothing. All are locked first, in
      // the same order as dispatchMany; receipts follow the list on screen.
      const sorted = [...orders as { orderId: unknown; revision: unknown }[]].sort((a, b) => String(a.orderId).localeCompare(String(b.orderId)))
      for (const { orderId } of sorted)
        if (typeof orderId === "string") await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
      for (const { orderId, revision } of orders as { orderId: unknown; revision: unknown }[]) {
        const job = typeof orderId === "string" ? await tx.delivery.findUnique({ where: { orderId } }) : null
        if (!job || job.collection === "prepaid" || job.courierId !== courierId)
          throw new CashError("A lista de acerto mudou. Confira as entregas do motoboy.")
        await payOrder(tx, id, staff, deviceId, { orderId, revision, courierId, method: job.collection, tendered: job.tendered?.toFixed(2) }, deliveryOnly)
      }
      return
    }
    if (body.action !== "pay") throw new CashError("Pagamento inválido.")
    await payOrder(tx, id, staff, deviceId, body, deliveryOnly)
  })
}

async function payOrder(tx: Prisma.TransactionClient, id: number, staff: Employee, deviceId: string, body: Record<string, unknown>, deliveryOnly = false) {
    const { method, orderId } = body
    if (typeof orderId !== "string"
      || (method !== "cash" && method !== "pix" && method !== "card")) throw new CashError("Pagamento inválido.")
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { payments: activeReceipts } })
    if (order?.onlinePaid) throw new CashError("Pedido pago no iFood. Não há valor a receber.")
    if (!order) throw new CashError("Pedido indisponível.")
    if (order.canceledAt) throw new CashError("Pedido cancelado. Não receba o pagamento.")
    const due = order.total.minus(receiptSummary(order.payments).collected)
    const [last] = order.payments
    if (last && due.lte(0))
      throw new CashError("Pedido já pago · " + methods[last.method] + (last.recordedBy ? " por " + last.recordedBy : "") + ". Não cobre de novo.")
    if (order.status === "completed" || due.lt(0)) throw new CashError("Pedido já finalizado. Não há valor a receber.")
    if (order.revision !== (body.revision ?? 0)) throw new CashError("O pedido mudou. Confira o valor a receber.")
    if ((order.payments.length || body.expectedDueCents !== undefined) && body.expectedDueCents !== due.times(100).toNumber())
      throw new CashError("O saldo mudou. Confira o valor a receber.")
    const job = await tx.delivery.findUnique({ where: { orderId } })
    if (deliveryOnly && !job) throw new CashError("Receba pedidos do balcão no Caixa.")
    const collection = job && job.collection !== "prepaid"
    if (collection && (job.state !== "delivered" || method !== job.collection || body.courierId !== job.courierId))
      throw new CashError("Confirme a entrega e o recebimento do motoboy antes do acerto.")
    const tendered = method === "cash" ? amount(body.tendered) : due
    if (collection && job.tendered && !tendered.equals(job.tendered)) throw new CashError("Valor diferente do registrado pelo motoboy.")
    if (tendered.lt(due)) throw new CashError("Valor recebido menor que o saldo.")
    const payment = await tx.payment.create({ data: { orderId, shiftId: id, amount: due, tendered, method, deviceId, recordedBy: staff.login } })
    await receiptTicket(tx, await printableOrder(tx, orderId), payment)
    if (collection) await completeDelivery(tx, orderId, { actor: staff.login, deviceId })
}
