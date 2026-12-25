import { Prisma } from "../../generated/prisma/client.ts"
import type { CourierDebt, LoanInput, LoanView, OwnerSummary } from "../../src/financial/reports.ts"
import { drawerAccount } from "../../src/financial/model.ts"
import { money } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { assertOpen, br, by, check, date, dayOf, reais, record, text, today, units, type Operator, type Tx } from "./common.ts"
import { cashOf, createBill } from "./bills.ts"
import { postEntry, reverseEntry } from "./entries.ts"

/** The contract as informed: principal is a debt, never an expense, and interest is a cost of each installment's month. */
export async function createLoan(tx: Tx, who: Operator, input: LoanInput) {
  const name = text(input.name), lender = text(input.lender)
  check(name && lender, "Informe o nome e o credor.")
  check(input.installments.length && input.installments.length <= 480, "Informe as parcelas.")
  check(input.installments.reduce((sum, i) => sum + i.principal, 0) === input.principal && input.principal > 0, "O principal das parcelas não soma o valor do empréstimo.")
  check(input.installments.every(i => i.principal >= 0 && i.interest >= 0 && i.principal + i.interest > 0), "Confira as parcelas.")
  const entry = input.account ? await postEntry(tx, who, { kind: "loan", on: input.startedOn, cents: input.principal, to: input.account, description: "Empréstimo · " + name }) : null
  const loan = await tx.loan.create({ data: { ...by(who), name: name.slice(0, 100), lender: lender.slice(0, 100), financing: !input.account, principal: reais(input.principal), startedOn: date(input.startedOn), accountId: input.account, entryId: entry?.id, notes: input.notes.trim().slice(0, 1000) } })
  for (const [i, row] of input.installments.entries())
    await createBill(tx, who, { receivable: false, description: name, supplierId: null, customerId: null, courierId: null, party: lender, issuedOn: input.startedOn, competenceOn: row.dueOn, document: "", invoice: "", notes: "", estimated: false,
      splits: [{ categoryId: "emprestimos", costCenterId: null, cents: row.principal }, { categoryId: "juros", costCenterId: null, cents: row.interest }].filter(s => s.cents > 0), installments: [{ dueOn: row.dueOn, cents: row.principal + row.interest }] },
    { loanId: loan.id, loanNumber: i + 1, internal: true })
  await record(tx, who, "Empréstimo registrado", name + " · " + lender, [money(input.principal / 100), input.installments.length + " parcelas", input.account ? "entrou em " + br(input.startedOn) : "sem entrada de dinheiro"].join(" · "))
  return loan.id
}

/** For a contract recorded by mistake. With an installment paid, reverse that payment first. */
export async function cancelLoan(tx: Tx, who: Operator, id: number, reason: string) {
  await tx.$queryRaw`SELECT id FROM "Loan" WHERE id = ${id} FOR UPDATE`
  const loan = await tx.loan.findUnique({ where: { id }, include: { bills: { orderBy: { id: "asc" }, include: { installments: { include: { payments: true } } } } } })
  check(loan && !loan.canceledAt, "Empréstimo não encontrado ou já cancelado.")
  check(text(reason), "Informe o motivo.")
  for (const bill of loan.bills) await tx.$queryRaw`SELECT id FROM "Bill" WHERE id = ${bill.id} FOR UPDATE`
  const paid = await tx.billPayment.aggregate({ where: { installment: { bill: { loanId: id } } }, _sum: { settled: true } })
  check(!units(paid._sum.settled), "Estorne os pagamentos das parcelas antes de cancelar.")
  await assertOpen(tx, ...loan.bills.map(b => dayOf(b.competenceOn)))
  if (loan.entryId) await reverseEntry(tx, who, loan.entryId, reason)
  const canceled = { canceledAt: new Date(), canceledBy: who.actor, cancelReason: text(reason).slice(0, 240) }
  await tx.bill.updateMany({ where: { loanId: id, canceledAt: null }, data: { ...canceled, version: { increment: 1 } } })
  await tx.loan.update({ where: { id }, data: canceled })
  await record(tx, who, "Empréstimo cancelado", loan.name + " · " + loan.lender, text(reason))
}

export async function loans(): Promise<LoanView[]> {
  const rows = await db.loan.findMany({ where: { canceledAt: null }, orderBy: { id: "desc" }, include: { account: { select: { name: true } }, bills: { orderBy: { loanNumber: "asc" }, include: { splits: true, installments: { include: { payments: true } } } } } })
  const now = today()
  return rows.map(loan => {
    const list = loan.bills.map(b => {
      const row = b.installments[0], total = units(b.total), principal = b.splits.filter(s => s.line === "outside").reduce((sum, s) => sum + units(s.amount), 0), settled = b.installments.reduce((sum, i) => sum + i.payments.reduce((s, p) => s + units(p.settled), 0), 0)
      // A partial payment lowers principal and interest in the same proportion.
      return { billId: b.id, number: b.loanNumber!, dueOn: dayOf(row.dueOn), total, principal, interest: total - principal, settled, principalPaid: Math.round(principal * settled / total), canceled: !!b.canceledAt }
    }).filter(b => !b.canceled)
    const next = list.find(i => i.settled < i.total)
    return { id: loan.id, name: loan.name, lender: loan.lender, financing: loan.financing, principal: units(loan.principal), startedOn: dayOf(loan.startedOn), account: loan.account?.name ?? null, notes: loan.notes,
      balance: units(loan.principal) - list.reduce((sum, i) => sum + i.principalPaid, 0), interest: list.reduce((sum, i) => sum + i.interest, 0), overdue: list.filter(i => i.settled < i.total && i.dueOn < now).length, next: next ? { dueOn: next.dueOn, open: next.total - next.settled } : null, installments: list }
  })
}

export async function ownerSummary(from: string, to: string): Promise<OwnerSummary> {
  const rows = await db.$queryRaw<{ kind: string; total: number }[]>`SELECT "ownerKind" AS kind, round(sum(CASE WHEN ("ownerKind" = 'contribution') = ("toId" IS NOT NULL) THEN amount ELSE -amount END) * 100)::float8 AS total FROM "FinanceEntry"
    WHERE kind = 'owner' AND "releasedAt" IS NULL AND "on" BETWEEN ${from}::date AND ${to}::date GROUP BY 1`
  const of = (kind: string) => rows.find(r => r.kind === kind)?.total ?? 0
  return { contribution: of("contribution"), withdrawal: of("withdrawal"), profit: of("profit") }
}

/**
 * Pay per delivery is a cost on the day of the delivery. Handing the money over only settles it. Counted from the
 * drawer's first day, because earlier payouts were never recorded.
 */
export const courierDebt = Prisma.sql`SELECT c.id, c.name, coalesce(e.pay, 0) AS earned, coalesce(e.count, 0) AS deliveries, coalesce(e.unrated, 0) AS unrated, coalesce(p.paid, 0) AS paid FROM "Courier" c
  LEFT JOIN (SELECT d."courierId" AS id, sum(d."courierPay") AS pay, count(*) AS count, count(*) FILTER (WHERE d."courierPay" IS NULL) AS unrated FROM "DeliveryEvent" v JOIN "Delivery" d USING ("orderId")
    WHERE v.state = 'delivered' AND (v."createdAt" AT TIME ZONE 'America/Sao_Paulo')::date >= (SELECT "openingOn" FROM "PaymentAccount" WHERE id = 'drawer') GROUP BY 1) e ON e.id = c.id
  LEFT JOIN (SELECT "courierId" AS id, sum(CASE WHEN "fromId" IS NOT NULL THEN amount ELSE -amount END) AS paid FROM "FinanceEntry"
    WHERE kind = 'courier' AND "releasedAt" IS NULL AND "on" >= (SELECT "openingOn" FROM "PaymentAccount" WHERE id = 'drawer') GROUP BY 1) p ON p.id = c.id`
export const courierDebts = (tx: Tx | typeof db = db) => tx.$queryRaw<CourierDebt[]>`SELECT id, name, deliveries::int, unrated::int, round(earned * 100)::float8 AS earned, round(paid * 100)::float8 AS paid, round((earned - paid) * 100)::float8 AS open FROM (${courierDebt}) x WHERE earned <> 0 OR paid <> 0 OR unrated > 0 ORDER BY open DESC, name`

export async function payCourier(tx: Tx, who: Operator, input: { courierId: number; cents: number; expectedCents: number; account: string; on: string; note: string; cashMovementId?: number }) {
  await tx.$queryRaw`SELECT id FROM "Courier" WHERE id = ${input.courierId} FOR UPDATE`
  const debt = (await courierDebts(tx)).find(d => d.id === input.courierId)
  check(debt && debt.open === input.expectedCents, "O valor devido mudou. Confira.")
  check(input.cents > 0 && input.cents <= debt.open, "O valor passa do devido, " + money(debt.open / 100) + ". Registre diárias e extras como despesa.")
  await postEntry(tx, who, { kind: "courier", courierId: input.courierId, on: input.on, cents: input.cents, from: input.account, description: "Entregador · " + debt.name, note: input.note, restricted: true, cashMovementId: input.cashMovementId })
  await record(tx, who, "Pagamento a entregador", debt.name, [money(input.cents / 100), br(input.on)].join(" · "), true)
}
export { cashOf, drawerAccount }
