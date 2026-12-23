import { Prisma } from "../../generated/prisma/client.ts"
import { financialDate } from "../../src/finance.ts"
import { cents } from "../../src/cash.ts"
import { creditSummary, type CreditAccount, type CreditCommand, type CreditStatement } from "../../src/credit.ts"
import { addDays } from "../../src/payments.ts"
import { money } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { repeated } from "../once.ts"
import { PaymentError } from "./config.ts"

type Tx = Prisma.TransactionClient
type By = { actor: string; deviceId: string }

/** A joined profile's debt moved to the one that kept it. */
const holder = async (tx: Tx, customerId: number) => (await tx.customer.findUnique({ where: { id: customerId }, select: { mergedIntoId: true } }))?.mergedIntoId ?? customerId

/** Locks the account, so two orders at once cannot both use the last of the limit, and adds up its ledger. */
export async function lockCredit(tx: Tx, customerId: number) {
  const [row] = await tx.$queryRaw<{ customerId: number }[]>`SELECT "customerId" FROM "CreditAccount" WHERE "customerId" = ${customerId} FOR UPDATE`
  if (!row) return null
  const account = await tx.creditAccount.findUniqueOrThrow({ where: { customerId } })
  const { _sum } = await tx.creditEntry.aggregate({ where: { customerId }, _sum: { amount: true } })
  return { ...account, balance: _sum.amount ?? new Prisma.Decimal(0) }
}

export async function chargeCredit(tx: Tx, customerId: number | null, paymentId: number, amount: Prisma.Decimal, by: By) {
  if (!customerId) throw new PaymentError("Fiado só para cliente cadastrado. Vincule o cliente ao pedido.")
  customerId = await holder(tx, customerId)
  const account = await lockCredit(tx, customerId)
  if (!account) throw new PaymentError("Este cliente não tem conta de fiado.")
  if (account.blocked) throw new PaymentError("Fiado bloqueado para este cliente.")
  const available = account.limit.minus(account.balance)
  if (amount.gt(available)) throw new PaymentError("Limite do fiado insuficiente. Disponível " + money(Math.max(0, available.toNumber())) + ".")
  await tx.creditEntry.create({ data: { ...by, customerId, kind: "sale", amount, paymentId, dueOn: new Date(addDays(financialDate(Date.now()), account.dueDays)) } })
}

/** A repayment is money for a debt that already counted as a sale. */
export async function repayCredit(tx: Tx, customerId: number, paymentId: number, amount: Prisma.Decimal, by: By) {
  const account = await lockCredit(tx, customerId)
  if (!account) throw new PaymentError("Este cliente não tem conta de fiado.")
  if (amount.gt(account.balance)) throw new PaymentError("O valor passa da dívida de " + money(Math.max(0, account.balance.toNumber())) + ".")
  await tx.creditEntry.create({ data: { ...by, customerId, kind: "repayment", amount: amount.negated(), paymentId } })
}

/** Takes back what a payment still holds in the ledger: the purchase left after refunds, or the repayment. */
export async function reverseCredit(tx: Tx, paymentId: number, reason: string, by: By) {
  const entries = await tx.creditEntry.findMany({ where: { paymentId } })
  if (!entries.length) return
  const customerId = await holder(tx, entries[0].customerId)
  await lockCredit(tx, customerId)
  const held = entries.reduce((sum, e) => sum.plus(e.amount), new Prisma.Decimal(0))
  if (!held.isZero()) await tx.creditEntry.create({ data: { ...by, customerId, kind: "reversal", amount: held.negated(), paymentId, reason } })
}

export async function refundCredit(tx: Tx, paymentId: number, amount: Prisma.Decimal, reason: string, by: By) {
  const sale = await tx.creditEntry.findFirst({ where: { paymentId, kind: "sale" } })
  if (!sale) return
  const customerId = await holder(tx, sale.customerId)
  await lockCredit(tx, customerId)
  await tx.creditEntry.create({ data: { ...by, customerId, kind: "refund", amount: amount.negated(), paymentId, reason } })
}

const day = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null
const units = (value: Prisma.Decimal) => value.times(100).toNumber()
const shape = {
  customer: { select: { name: true, phone: true, searchName: true } },
  entries: { orderBy: { id: "asc" }, include: { payment: { select: { methodName: true, order: { select: { number: true } } } } } },
} satisfies Prisma.CreditAccountInclude

function present(row: Prisma.CreditAccountGetPayload<{ include: typeof shape }>): CreditStatement {
  const entries = row.entries.map(({ id, kind, amount, paymentId, dueOn, reason, actor, createdAt, payment }) => ({ id, kind, amount: units(amount), paymentId,
    dueOn: day(dueOn), reason, actor, at: createdAt.toISOString(), order: payment?.order?.number, method: kind === "repayment" ? payment?.methodName : undefined }))
  const limit = units(row.limit)
  return { customerId: row.customerId, name: row.customer.name, phone: row.customer.phone, limit, dueDays: row.dueDays, blocked: row.blocked, version: row.version,
    ...creditSummary(entries, limit, financialDate(Date.now())), entries }
}

export async function creditAccounts(tx: Tx | typeof db = db): Promise<CreditAccount[]> {
  const rows = await tx.creditAccount.findMany({ where: { customer: { mergedIntoId: null } }, include: shape })
  return rows.map(row => { const { entries: _, ...account } = present(row); return account })
    .sort((a, b) => b.overdue - a.overdue || b.balance - a.balance || a.name.localeCompare(b.name, "pt-BR"))
}

export async function creditStatement(customerId: number) {
  const row = await db.creditAccount.findUnique({ where: { customerId }, include: shape })
  return row && present(row)
}

export async function changeCredit(command: CreditCommand, by: By) {
  await db.$transaction(async tx => {
    const { customerId } = command
    if (command.action === "adjust" && await repeated(tx, command.requestId, by, { ...command, requestId: undefined })) return
    const customer = await tx.customer.findUnique({ where: { id: customerId }, select: { name: true } })
    if (!customer) throw new PaymentError("Cliente não encontrado.")
    const account = await lockCredit(tx, customerId)
    const record = (action: string, detail: string) => tx.managementEvent.create({ data: { ...by, action, target: customer.name, detail } })
    const stale = () => new PaymentError("A conta de fiado mudou. Confira e tente novamente.")
    if (command.action === "terms") {
      const limit = cents(command.limit)
      if (limit === null || limit > 10_000_000) throw new PaymentError("Informe um limite de até R$ 100.000,00.")
      const data = { limit: new Prisma.Decimal(limit).div(100), dueDays: command.dueDays }
      if (!account) {
        // Two managers opening it at once: the second one meets the primary key.
        if (command.version !== undefined || await tx.creditAccount.count({ where: { customerId } })) throw stale()
        await tx.creditAccount.create({ data: { ...data, customerId } })
        await record("Conta de fiado aberta", `Limite ${money(limit / 100)} · prazo ${command.dueDays} dias`)
        return
      }
      if (account.version !== command.version) throw stale()
      await tx.creditAccount.update({ where: { customerId }, data: { ...data, version: { increment: 1 } } })
      await record("Limite do fiado", `${money(account.limit.toNumber())} → ${money(limit / 100)} · prazo ${account.dueDays} → ${command.dueDays} dias`)
      return
    }
    if (!account) throw stale()
    if (command.action === "block") {
      if (account.version !== command.version) throw stale()
      await tx.creditAccount.update({ where: { customerId }, data: { blocked: command.blocked, version: { increment: 1 } } })
      await record(command.blocked ? "Fiado bloqueado" : "Fiado desbloqueado", "Dívida " + money(account.balance.toNumber()))
      return
    }
    const reason = command.reason.trim()
    if (!reason || reason.length > 240) throw new PaymentError("Informe o motivo em até 240 caracteres.")
    if (units(account.balance) !== command.expectedDebtCents) throw stale()
    // After a refund of a debt already paid the customer has credit. Giving that back as cash is an increase.
    if (command.amountCents < 0 && units(account.balance) + command.amountCents < 0) throw new PaymentError("O ajuste passa da dívida.")
    const amount = new Prisma.Decimal(command.amountCents).div(100)
    await tx.creditEntry.create({ data: { ...by, customerId, kind: "adjustment", amount, reason } })
    await record("Ajuste de fiado", money(amount.toNumber()) + " · " + reason)
  })
}
