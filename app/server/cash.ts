import { Prisma } from "../generated/prisma/client.ts"
import { cents, type Drawer } from "../src/cash.ts"
import type { Employee } from "../src/staff.ts"
import { db } from "./db.ts"

export class CashError extends Error {}

function amount(value: unknown) {
  const units = cents(value)
  if (units === null) throw new CashError("Informe um valor válido em reais, com até duas casas decimais.")
  return new Prisma.Decimal(units).div(100)
}

export async function drawer(staff: Employee): Promise<Drawer | null> {
  const shift = await db.cashShift.findFirst({
    where: staff.role === "manager" ? {} : { OR: [{ closedAt: null }, { openedBy: staff.login }] },
    orderBy: { id: "desc" },
    include: { payments: { orderBy: { paidAt: "desc" }, include: { order: { select: { number: true } } } } },
  })
  if (!shift) return null
  const totals = { cash: new Prisma.Decimal(0), pix: new Prisma.Decimal(0), card: new Prisma.Decimal(0) }
  const receipts = shift.payments.map(row => {
    totals[row.method] = totals[row.method].plus(row.amount)
    return { number: row.order.number, method: row.method, amount: row.amount.toNumber(),
      tendered: row.tendered.toNumber(), paidAt: row.paidAt.toISOString() }
  })
  const expected = shift.expected ?? shift.opening.plus(totals.cash)
  return {
    id: shift.id, openedBy: shift.openedBy, openedAt: shift.openedAt.toISOString(), opening: shift.opening.toNumber(),
    closedAt: shift.closedAt?.toISOString() ?? null, closedBy: shift.closedBy,
    receipts, totals: { cash: totals.cash.toNumber(), pix: totals.pix.toNumber(), card: totals.card.toNumber() },
    expected: expected.toNumber(), counted: shift.counted?.toNumber() ?? null,
    difference: shift.counted?.minus(expected).toNumber() ?? null,
  }
}

export async function recordCash(body: Record<string, unknown>, staff: Employee, deviceId: string) {
  if (body.action === "open") {
    // The partial unique index handles simultaneous openings.
    await db.cashShift.create({ data: { opening: amount(body.opening), openedBy: staff.login } })
    return
  }
  const id = body.shiftId
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || id > 2147483647)
    throw new CashError("Caixa inválido.")
  return db.$transaction(async tx => {
    // A close waits for any in-flight payment, then checks the operator's snapshot.
    await tx.$queryRaw`SELECT id FROM "CashShift" WHERE id = ${id} FOR UPDATE`
    const shift = await tx.cashShift.findUnique({ where: { id } })
    if (!shift || shift.closedAt) throw new CashError("Caixa fechado. Confira o turno atual.")
    if (body.action === "close" && (staff.login === shift.openedBy || staff.role === "manager")) {
      const rows = await tx.payment.aggregate({ where: { shiftId: id, method: "cash" }, _sum: { amount: true } })
      if (await tx.payment.count({ where: { shiftId: id } }) !== body.paymentCount)
        throw new CashError("Os recebimentos mudaram. Confira o caixa novamente.")
      await tx.cashShift.update({ where: { id }, data: {
        closedAt: new Date(), closedBy: staff.login, counted: amount(body.counted),
        expected: shift.opening.plus(rows._sum.amount ?? 0),
      } })
      return
    }
    if (staff.login !== shift.openedBy) throw new CashError("Caixa aberto por outro operador.")
    const { method, orderId } = body
    if (body.action !== "pay" || typeof orderId !== "string"
      || (method !== "cash" && method !== "pix" && method !== "card")) throw new CashError("Pagamento inválido.")
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { payment: true } })
    if (!order || order.status === "completed" || order.payment) throw new CashError("Pedido já pago ou indisponível.")
    const tendered = method === "cash" ? amount(body.tendered) : order.total
    if (tendered.lt(order.total)) throw new CashError("Valor recebido menor que o total.")
    await tx.payment.create({ data: { orderId, shiftId: id, amount: order.total, tendered, method, deviceId } })
  })
}
