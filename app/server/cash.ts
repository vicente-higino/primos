import { completeDelivery } from "./delivery.ts"
import { balance, methodTotals } from "./balance.ts"
import { activeCourtesies, activeReceipts, courtesyTotal, receiptSummary } from "./receipts.ts"
import { paymentConfig } from "./payments/config.ts"
import { openCharge, refuseWhileCharging } from "./payments/charging.ts"
import { lockCredit } from "./payments/credit.ts"
import { chooseMethod, recordPayment, reversePayment } from "./payments/record.ts"
import type { RestaurantOrder } from "../src/domain.ts"
import { methodName, type PaymentConfig } from "../src/payments.ts"
import { repeated } from "./once.ts"
import { Prisma, type Payment } from "../generated/prisma/client.ts"
import { cents, type CashCommand, type Drawer, type LeftCash, type MethodTotal, type ShiftFilter } from "../src/cash.ts"
import { canOperateShift, canReceive, permissions, type Employee } from "../src/staff.ts"
import type { Terminal } from "../src/terminals.ts"
import { db } from "./db.ts"
import { financialDate } from "../src/finance.ts"
import { orderReceipt, printableOrder } from "./orders.ts"
import { pair, rule, strong } from "./printing/layout.ts"
import { enqueue, receiptTicket, repaymentTicket, timestamp } from "./printing/tickets.ts"
import { money } from "../src/ticketLabels.ts"
import { totalWith } from "./crm/pricing.ts"
import { flagMethod, syncOrder } from "./crm/settle.ts"
import { awaitRest, startPaid } from "./store/pix.ts"

export class CashError extends Error {}
export type CashRequest = CashCommand & { requestId?: string }

function amount(value: unknown) {
  const units = cents(value)
  if (units === null) throw new CashError("Informe um valor válido em reais, com até duas casas decimais.")
  return new Prisma.Decimal(units).div(100)
}

const tenderedAmount = amount

const details = {
  refunds: { orderBy: { id: "desc" }, select: { method: true, payment: { select: { methodName: true } }, refund: true, actor: true, reason: true, createdAt: true, order: { select: { number: true } } } },
  payments: { orderBy: [{ paidAt: "desc" }, { id: "desc" }], include: { _count: { select: { refunds: true } },
    customer: { select: { name: true } }, replaces: { select: { method: true } }, replacement: { select: { method: true } }, order: { select: { number: true, status: true, delivery: { select: { collection: true, courier: { select: { name: true } } } } } } } },
  movements: { orderBy: { id: "desc" } },
} satisfies Prisma.CashShiftInclude

type Statement = Prisma.CashShiftGetPayload<{ include: typeof details }>

/** blind: the open shift's operator counts the drawer without being told what it should hold. */
function statement(shift: Statement, config: PaymentConfig, blind = false): Drawer {
  const summary = balance(shift.opening, shift.payments, shift.movements, shift.refunds)
  const { totals, correctionCount } = summary
  const saved = shift.summary as MethodTotal[] | null
  const lines = (saved ?? methodTotals(config, totals, shift.payments, !shift.closedAt)).filter(line => !blind || line.method !== "cash")
  const receipts = shift.payments.map(row => ({
    recordedBy: row.recordedBy ?? shift.openedBy,
    refunded: row._count.refunds > 0, courier: row.order?.delivery?.collection !== "prepaid" ? row.order?.delivery?.courier?.name : undefined,
    id: row.id, orderId: row.orderId, number: row.order?.number ?? "F" + row.id, customer: row.customer?.name, completed: row.order?.status === "completed",
    methodName: row.methodName, terminalId: row.terminalId ?? undefined, terminal: row.terminalName ?? undefined,
    reversal: row.reversedAt && row.reversedBy && row.reversalReason
      ? { actor: row.reversedBy, reason: row.reversalReason, at: row.reversedAt.toISOString() } : null,
    correctedFrom: row.replaces ? methodName(config, row.replaces.method) : undefined,
    correctedTo: row.replacement ? methodName(config, row.replacement.method) : undefined,
    method: row.method, amount: row.amount.toNumber(), tendered: row.tendered.toNumber(), paidAt: row.paidAt.toISOString(),
  }))
  const expected = shift.expected ?? summary.expected
  return {
    refunds: shift.refunds.flatMap(row => row.method ? [{ number: row.order.number, method: row.method, name: row.payment?.methodName ?? methodName(config, row.method), amount: row.refund.toNumber(),
      reason: row.reason, actor: row.actor, at: row.createdAt.toISOString() }] : []),
    movements: shift.movements.map(({ id, amount, reason, actor, createdAt, kind }) =>
      ({ id, amount: amount.toNumber(), reason, actor, createdAt: createdAt.toISOString(), kind })),
    correctionCount, deposits: summary.deposits.toNumber(), withdrawals: summary.withdrawals.toNumber(),
    id: shift.id, openedBy: shift.openedBy, openedAt: shift.openedAt.toISOString(), opening: shift.opening.toNumber(),
    closedAt: shift.closedAt?.toISOString() ?? null, closedBy: shift.closedBy,
    receipts, methods: lines, totals: Object.fromEntries(lines.map(line => [line.method, line.amount])),
    repaid: shift.payments.reduce((sum, row) => row.customerId && !row.reversedAt ? sum.plus(row.amount) : sum, new Prisma.Decimal(0)).toNumber(),
    expected: blind ? null : expected.toNumber(), counted: shift.counted?.toNumber() ?? null,
    difference: shift.counted?.minus(expected).toNumber() ?? null,
    kept: shift.kept?.toNumber() ?? null, differenceReason: shift.differenceReason, differenceBy: shift.differenceBy,
  }
}

export async function drawer(staff: Employee) {
  const shift = await db.cashShift.findFirst({
    where: permissions(staff)["cash.allShifts"] ? {} : { OR: [{ closedAt: null }, { openedBy: staff.login }] },
    orderBy: { id: "desc" }, include: details,
  })
  // Decided here, not on the screen: whoever may not see the expected cash never receives it.
  return shift ? statement(shift, await paymentConfig(), !shift.closedAt && !permissions(staff)["cash.allShifts"]) : null
}

/** What the last shift left in the drawer, while no other has opened. Whoever opens next may not see that shift, so only this goes out. */
export async function leftCash(): Promise<LeftCash | null> {
  const last = await db.cashShift.findFirst({ orderBy: { id: "desc" }, select: { id: true, kept: true, keptBy: true, closedAt: true } })
  return last?.closedAt && last.kept && last.keptBy ? { shiftId: last.id, amount: last.kept.toNumber(), by: last.keptBy, at: last.closedAt.toISOString() } : null
}

/** Whether this employee still has to count a drawer without knowing what it should hold. */
export async function counting(staff: Employee) {
  if (permissions(staff)["cash.allShifts"]) return null
  return db.cashShift.findFirst({ where: { closedAt: null, openedBy: staff.login }, select: { openedAt: true } })
}

/** Sales totals of the shift being counted would give the expected cash away, so they wait for the count. */
export async function refuseWhileCounting(staff: Employee, to: string) {
  const shift = await counting(staff)
  if (shift && to >= financialDate(shift.openedAt.getTime())) throw new CashError("Feche seu caixa para ver os valores deste período.")
}

/** Closed shifts, newest first. Days are those of the opening, in São Paulo. */
export async function history(staff: Employee, { before, who, from, to, difference }: ShiftFilter & { before?: number } = {}, reports = false) {
  const all = reports || permissions(staff)["cash.allShifts"]
  const rows = await db.cashShift.findMany({
    where: { closedAt: { not: null }, openedBy: all ? who : staff.login, id: before ? { lt: before } : undefined,
      openedAt: { gte: from ? new Date(from + "T00:00:00-03:00") : undefined, lt: to ? new Date(Date.parse(to + "T00:00:00-03:00") + 86_400_000) : undefined },
      ...(difference ? { NOT: { counted: { equals: db.cashShift.fields.expected } } } : {}) },
    orderBy: { id: "desc" }, take: 11, include: details,
  })
  const config = await paymentConfig()
  const people = all ? await db.cashShift.findMany({ where: { closedAt: { not: null } }, distinct: ["openedBy"], orderBy: { openedBy: "asc" }, select: { openedBy: true } }) : []
  return { shifts: rows.slice(0, 10).map(row => statement(row, config)), more: rows.length > 10, people: people.map(row => row.openedBy) }
}

/**
 * The order behind one receipt, without customer details, to read its items and print it again. For the shifts this employee may already read:
 * any shift with cash.allShifts or reports.view, otherwise the open shift and their own.
 */
export async function receiptItems(staff: Employee, paymentId: number, reports = false) {
  const row = await db.payment.findUnique({ where: { id: paymentId },
    select: { orderId: true, shift: { select: { openedBy: true, closedAt: true } } } })
  if (!row?.orderId) return null
  const all = reports || permissions(staff)["cash.allShifts"]
  if (!all && (!row.shift || (row.shift.closedAt && row.shift.openedBy !== staff.login))) return null
  const order = await orderReceipt(row.orderId)
  return order && { lines: order.lines, demo: row.orderId.startsWith("demo-"), order }
}

export async function recordCash(body: CashRequest, staff: Employee, deviceId: string, terminal: Terminal | null = null) {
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
    if (body.action === "follow") {
      if (!shift?.closedAt || !shift.counted || !shift.expected) throw new CashError("Feche o caixa antes.")
      if (!canOperateShift(staff, shift.openedBy)) throw new CashError("Caixa aberto por outro operador.")
      const reason = body.reason?.trim(), kept = body.kept === undefined ? undefined : amount(body.kept)
      if (!reason && !kept) throw new CashError("Informe o dinheiro que fica ou o motivo da diferença.")
      if (kept) {
        if (shift.kept) throw new CashError("O dinheiro que fica já foi registrado.")
        if (kept.gt(shift.counted)) throw new CashError("O valor passa do dinheiro contado.")
        // The next opening has already compared the drawer with what was known then.
        if (await tx.cashShift.findFirst({ where: { id: { gt: id } }, select: { id: true } })) throw new CashError("Outro turno já foi aberto.")
      }
      if (reason) {
        if (reason.length > 240) throw new CashError("Informe o motivo em até 240 caracteres.")
        if (shift.differenceReason) throw new CashError("O motivo já foi registrado.")
        if (shift.counted.equals(shift.expected)) throw new CashError("Este turno fechou sem diferença.")
      }
      await tx.cashShift.update({ where: { id }, data: { ...(kept ? { kept, keptBy: staff.login } : {}), ...(reason ? { differenceReason: reason, differenceBy: staff.login } : {}) } })
      return
    }
    if (!shift || shift.closedAt) throw new CashError("Caixa fechado. Confira o turno atual.")
    const receiving = body.action === "pay" || body.action === "settle" || body.action === "repay"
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
        if (await tx.machineCharge.count({ where: { shiftId: id, ...openCharge } })) throw new CashError("Há uma cobrança aberta na maquininha. Conclua ou cancele antes de fechar.")
        if (payments.length !== body.paymentCount) throw new CashError("Os recebimentos mudaram. Confira o caixa novamente.")
        const summary = methodTotals(await paymentConfig(tx), totals, payments, true)
        const closed = await tx.cashShift.update({ where: { id }, data: {
          closedAt: new Date(), closedBy: staff.login, counted: amount(body.counted), expected, summary,
        } })
        const brl = (n: Prisma.Decimal) => money(n.toNumber())
        await enqueue(tx, [{ kind: "closing", number: String(id), token: id,
          lines: [timestamp(closed.closedAt!), rule, pair("Fundo", brl(shift.opening)),
            ...summary.map(line => pair(line.name, money(line.amount))), pair("Suprimentos", brl(deposits)),
            pair("Sangrias", brl(withdrawals)), rule, pair("Esperado", brl(expected)), pair("Contado", brl(closed.counted!)),
            strong(pair("Diferença", brl(closed.counted!.minus(expected))))] }])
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
        const order = receipt.orderId ? (await tx.$queryRaw<{ source: RestaurantOrder["source"]; orderType: RestaurantOrder["orderType"]; customerId: number | null }[]>
          `SELECT source, "orderType", "customerId" FROM "Order" WHERE id = ${receipt.orderId} FOR UPDATE`)[0] : undefined
        if (await tx.orderCorrection.count({ where: { paymentId: receipt.id } })) throw new CashError("Pagamento com reembolso registrado.")
        const tendered = method === "cash" ? amount(body.tendered) : receipt.amount
        if (tendered.lt(receipt.amount)) throw new CashError("Valor recebido menor que o pagamento.")
        const by = { actor: staff.login, deviceId }
        const chosen = await chooseMethod(tx, body, { login: staff.login, sale: order })
        if (method === receipt.method && (chosen.terminal?.id ?? null) === receipt.terminalId) throw new CashError("Escolha outra forma de pagamento.")
        // The original stays, reversed and audited, linked to a receipt of the same amount and time.
        await reversePayment(tx, receipt, reason, by)
        const replacement = await recordPayment(tx, receipt.orderId ? { orderId: receipt.orderId, customer: order!.customerId } : { repays: receipt.customerId! }, chosen,
          { ...by, shiftId: id, amount: receipt.amount, tendered, paidAt: receipt.paidAt, replacesId: receipt.id })
        if (receipt.orderId) {
          await flagMethod(tx, receipt.orderId, method)
          await syncOrder(tx, receipt.orderId, by)
          await receiptTicket(tx, await printableOrder(tx, receipt.orderId), replacement)
        }
        else await printRepayment(tx, replacement)
        return
      }
      const undone = async (orderId?: string, number = "F" + receipt.id) => enqueue(tx, [{ kind: "refund", token: "reverse-" + receipt.id, orderId, number,
        lines: [strong("ESTORNO"), pair("Recebimento " + receipt.id, money(receipt.amount.toNumber()))] }])
      if (!receipt.orderId) {
        await reversePayment(tx, receipt, reason, { actor: staff.login, deviceId })
        return void await undone()
      }
      const [order] = await tx.$queryRaw<{ completed: boolean }[]>
        `SELECT status = 'completed' AS completed FROM "Order" WHERE id = ${receipt.orderId} FOR UPDATE`
      if (!order || order.completed !== body.completed)
        throw new CashError("A situação do pedido mudou. Confira a entrega antes de estornar.")
      if (await tx.orderCorrection.count({ where: { paymentId: receipt.id } })) throw new CashError("Pagamento com reembolso registrado.")
      const delivery = await tx.delivery.findUnique({ where: { orderId: receipt.orderId } })
      if (delivery && ["dispatched", "failed"].includes(delivery.state))
        throw new CashError("Aguarde a entrega ou o retorno antes de estornar.")
      await reversePayment(tx, receipt, reason, { actor: staff.login, deviceId })
      await syncOrder(tx, receipt.orderId, { actor: staff.login, deviceId })
      const sale = await tx.order.findUniqueOrThrow({ where: { id: receipt.orderId } })
      await undone(sale.id, sale.number)
      return
    }
    if (body.action === "settle") {
      const { courierId, orders } = body
      if (!orders.length || orders.length > 50 || new Set(orders.map(o => o.orderId)).size !== orders.length) throw new CashError("Acerto inválido.")
      // Each order passes the single-payment checks; one refusal records nothing. All are locked first, in
      // the same order as dispatchMany; receipts follow the list on screen.
      const sorted = [...orders].sort((a, b) => a.orderId.localeCompare(b.orderId))
      for (const { orderId } of sorted) await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
      for (const { orderId, revision } of orders) {
        const job = await tx.delivery.findUnique({ where: { orderId }, include: { order: { select: { total: true, payments: activeReceipts } } } })
        if (!job || job.collection === "prepaid" || job.courierId !== courierId)
          throw new CashError("A lista de acerto mudou. Confira as entregas do entregador.")
        // What is left after parts already settled one by one. Its change was already given at the door.
        const due = job.order.total.minus(receiptSummary(job.order.payments).collected)
        const tendered = job.order.payments.length ? due : job.tendered
        await payOrder(tx, id, staff, deviceId, { action: "pay", shiftId: id, orderId, revision, courierId, method: job.collection, tendered: tendered?.toFixed(2),
          expectedDueCents: due.times(100).toNumber(), terminalId: body.terminals?.[job.collection], confirmed: body.confirmed }, deliveryOnly)
      }
      return
    }
    if (body.action === "repay") {
      if (deliveryOnly) throw new CashError("Receba o fiado no Caixa.")
      const chosen = await chooseMethod(tx, body, { login: staff.login })
      const account = await lockCredit(tx, body.customerId)
      if (!account || account.balance.times(100).toNumber() !== body.expectedDebtCents) throw new CashError("A dívida mudou. Confira o valor.")
      const value = new Prisma.Decimal(body.amountCents).div(100)
      const tendered = body.method === "cash" ? amount(body.tendered) : value
      if (tendered.lt(value)) throw new CashError("Valor recebido menor que o pagamento.")
      await printRepayment(tx, await recordPayment(tx, { repays: body.customerId }, chosen, { shiftId: id, amount: value, tendered, actor: staff.login, deviceId }))
      return
    }
    if (body.action !== "pay") throw new CashError("Pagamento inválido.")
    await payOrder(tx, id, staff, deviceId, body, deliveryOnly)
  })
}

async function printRepayment(tx: Prisma.TransactionClient, payment: Payment) {
  const customer = await tx.customer.findUniqueOrThrow({ where: { id: payment.customerId! }, select: { name: true } })
  await repaymentTicket(tx, payment, customer.name, (await lockCredit(tx, payment.customerId!))!.balance)
}

export type PayBody = Extract<CashRequest, { action: "pay" }>

/** What an order still owes and whether it may be received now, with the order locked. `charged`: a card machine already took this money. */
export async function payable(tx: Prisma.TransactionClient, body: PayBody, staff: Pick<Employee, "login">, deliveryOnly = false, charged = false) {
    const { orderId } = body
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { payments: activeReceipts, courtesies: activeCourtesies } })
    if (!charged) await refuseWhileCharging(tx, orderId)
    if (order?.onlinePaid) throw new CashError("Pedido pago no iFood. Não há valor a receber.")
    if (!order) throw new CashError("Pedido indisponível.")
    if (order.canceledAt) throw new CashError("Pedido cancelado. Não receba o pagamento.")
    const due = order.total.minus(receiptSummary(order.payments).collected).minus(courtesyTotal(order.courtesies))
    const [last] = order.payments
    if (last && due.lte(0))
      throw new CashError("Pedido já pago · " + last.methodName + (last.recordedBy ? " por " + last.recordedBy : "") + ". Não cobre de novo.")
    if (order.courtesies.length && due.lte(0)) throw new CashError("Pedido em cortesia. Não há valor a receber.")
    if (order.status === "completed" || due.lt(0)) throw new CashError("Pedido já finalizado. Não há valor a receber.")
    if (order.revision !== (body.revision ?? 0)) throw new CashError("O pedido mudou. Confira o valor a receber.")
    if ((order.payments.length || order.courtesies.length || body.amountCents !== undefined || body.expectedDueCents !== undefined) && body.expectedDueCents !== due.times(100).toNumber())
      throw new CashError("O saldo mudou. Confira o valor a receber.")
    // One part of a split payment is recorded as soon as it is received. The order stays unpaid until the parts reach the total.
    const amount = body.amountCents === undefined ? due : new Prisma.Decimal(body.amountCents).div(100)
    if (amount.gt(due)) throw new CashError("O valor passa do saldo de " + money(due.toNumber()) + ".")
    const job = await tx.delivery.findUnique({ where: { orderId } })
    if (deliveryOnly && !job) throw new CashError("Receba pedidos do balcão no Caixa.")
    const collection = job && job.collection !== "prepaid"
    // The plan and what happened may differ. Then the request must say so, naming the plan it replaces.
    if (collection && (job.state !== "delivered" || body.courierId !== job.courierId || (body.method !== job.collection && body.planned !== job.collection)))
      throw new CashError("Confirme a entrega e o recebimento do entregador antes do acerto.")
    const asPlanned = !!collection && body.method === job.collection
    const chosen = await chooseMethod(tx, body, { login: staff.login, planned: asPlanned || charged, sale: { source: order.source, orderType: order.orderType as RestaurantOrder["orderType"] } })
    // A price that holds for one method needs that method. At the door the money already changed hands, so the case only goes to review.
    const other = await totalWith(tx, orderId, body.method)
    if (other !== null && !collection && !charged) throw new CashError(`O desconto deste pedido não vale para ${chosen.row.name}. Em ${chosen.row.name} o total é ${money(other / 100)}. Ajuste em Benefícios antes de receber.`)
    return { order, due, amount, job, collection, asPlanned, chosen, other }
}

/** `charged` skips what could only refuse money that already arrived, such as a method turned off meanwhile. */
export async function payOrder(tx: Prisma.TransactionClient, id: number, staff: Pick<Employee, "login">, deviceId: string, body: PayBody, deliveryOnly = false, charged = false) {
    const { orderId } = body
    const { order, due, amount, job, collection, asPlanned, chosen, other } = await payable(tx, body, staff, deliveryOnly, charged)
    const tendered = body.method === "cash" ? tenderedAmount(body.tendered) : amount
    if (asPlanned && job?.tendered && !order.payments.length && amount.equals(due) && !tendered.equals(job.tendered)) throw new CashError("Valor diferente do registrado pelo entregador.")
    if (tendered.lt(amount)) throw new CashError("Valor recebido menor que o saldo.")
    const payment = await recordPayment(tx, { orderId, customer: order.customerId }, chosen, { shiftId: id, amount, tendered, deviceId, actor: staff.login })
    if (other !== null) await flagMethod(tx, orderId, body.method)
    if (collection && amount.equals(due)) await completeDelivery(tx, orderId, { actor: staff.login, deviceId })
    else await syncOrder(tx, orderId, { actor: staff.login, deviceId })
    if (order.awaitingPix && !await startPaid(tx, orderId, { actor: staff.login, deviceId }, chosen.row.category === "pix" ? "Pix recebido" : "Pagamento recebido")) await awaitRest(tx, orderId)
    await receiptTicket(tx, await printableOrder(tx, orderId), payment)
    return payment
}
