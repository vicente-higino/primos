import { Prisma } from "../../generated/prisma/client.ts"
import { equalParts, installmentState, type BillInput, type BillView, type Duplicate, type InstallmentPage, type InstallmentRow, type SplitInput } from "../../src/financial/model.ts"
import { share } from "../../src/analysis.ts"
import { addDays } from "../../src/payments.ts"
import { money } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { assertOpen, br, by, check, date, dayOf, isClosed, reais, record, text, today, units, type Operator, type Tx } from "./common.ts"
import { postEntry, reverseEntry } from "./entries.ts"

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** Categories as they are now, copied into the split so later changes never reach it. */
async function classify(tx: Tx, who: Operator, splits: SplitInput[], receivable: boolean) {
  const ids = [...new Set(splits.map(s => s.categoryId))], centers = [...new Set(splits.flatMap(s => s.costCenterId ?? []))]
  const categories = new Map((await tx.financeCategory.findMany({ where: { id: { in: ids } } })).map(c => [c.id, c]))
  check(await tx.costCenter.count({ where: { id: { in: centers }, archivedAt: null } }) === centers.length, "Centro de custo indisponível.")
  const rows = splits.map((split, position) => {
    const category = categories.get(split.categoryId)
    check(category && !category.archivedAt, "Escolha uma categoria em uso.")
    check(category.income === receivable, receivable ? "Escolha uma categoria de receita." : "Escolha uma categoria de despesa.")
    check(!category.restricted || who.access["finance.personnel"], "Sua função não permite lançar despesas com pessoal.")
    return { position, categoryId: category.id, costCenterId: split.costCenterId, amount: reais(split.cents), categoryName: category.name, line: category.line, cashClass: category.cashClass, fixed: category.fixed,
      restricted: category.restricted, automatic: category.automatic }
  })
  return { splits: rows.map(({ restricted: _r, automatic: _a, ...row }) => row), restricted: rows.some(r => r.restricted), automatic: rows.some(r => r.automatic) }
}

function amounts(input: Pick<BillInput, "splits" | "installments">) {
  const total = sum(input.splits.map(s => s.cents))
  check(input.splits.length && input.splits.every(s => s.cents > 0) && total <= 99_999_999_999, "Informe um valor maior que zero.")
  check(input.installments.length && input.installments.every(i => i.cents > 0), "Confira as parcelas.")
  check(sum(input.installments.map(i => i.cents)) === total, "As parcelas não somam o total.")
  return total
}
async function parties(tx: Tx, input: BillInput) {
  if (input.supplierId) check(await tx.supplier.count({ where: { id: input.supplierId } }), "Fornecedor não encontrado.")
  if (input.customerId) check(await tx.customer.count({ where: { id: input.customerId } }), "Cliente não encontrado.")
  if (input.courierId) check(await tx.courier.count({ where: { id: input.courierId } }), "Entregador não encontrado.")
}
const texts = (input: BillInput) => ({ description: text(input.description).slice(0, 160), party: text(input.party).slice(0, 120), document: text(input.document).slice(0, 60), invoice: text(input.invoice).slice(0, 60), notes: input.notes.trim().slice(0, 1000) })

export type Links = { /** Written by a purchase or a loan, which may use automatic categories. */ internal?: boolean; seriesId?: number; occurrence?: number; loanId?: number; loanNumber?: number; receiptId?: number }
/** Records the obligation and the expense. `links` marks bills written by a schedule, a loan or a delivery. */
export async function createBill(tx: Tx, who: Operator, input: BillInput, { internal, ...links }: Links = {}) {
  const total = amounts(input)
  check(text(input.description), "Informe a descrição.")
  await assertOpen(tx, input.competenceOn)
  await parties(tx, input)
  const { splits, restricted, automatic } = await classify(tx, who, input.splits, input.receivable)
  check(!automatic || internal, "Esta categoria é preenchida pelo próprio Primos.")
  const bill = await tx.bill.create({ data: { ...by(who), ...texts(input), ...links, receivable: input.receivable, supplierId: input.supplierId, customerId: input.customerId, courierId: input.courierId,
    issuedOn: date(input.issuedOn), competenceOn: date(input.competenceOn), total: reais(total), estimated: input.estimated, restricted, splits: { create: splits },
    installments: { create: input.installments.map((row, i) => ({ number: i + 1, dueOn: date(row.dueOn), amount: reais(row.cents) })) } }, include: { installments: { orderBy: { number: "asc" } } } })
  if (!links.seriesId) await record(tx, who, input.receivable ? "Conta a receber registrada" : "Despesa registrada", "#" + bill.id + " · " + bill.description,
    [money(total / 100), "competência " + br(input.competenceOn), input.installments.length > 1 && input.installments.length + " parcelas"].filter(Boolean).join(" · "), restricted)
  return bill
}

/** Bills that may be the same one: the invoice again, or the same amount to the same party within a week. */
export async function duplicates(tx: Tx, input: BillInput, ignore?: number): Promise<Duplicate[]> {
  const who = input.supplierId ? { supplierId: input.supplierId } : text(input.party) ? { party: { equals: text(input.party), mode: "insensitive" as const } } : null
  const near = { total: reais(sum(input.splits.map(s => s.cents))), issuedOn: { gte: date(addDays(input.issuedOn, -7)), lte: date(addDays(input.issuedOn, 7)) } }
  const invoice = text(input.invoice)
  const rows = await tx.bill.findMany({ where: { canceledAt: null, seriesId: null, receivable: input.receivable, id: ignore ? { not: ignore } : undefined, restricted: false,
    OR: [...(who && invoice ? [{ ...who, invoice }] : []), who ? { ...who, ...near } : { ...near, description: { equals: text(input.description), mode: "insensitive" as const } }] }, include: { supplier: { select: { name: true } } }, take: 5, orderBy: { id: "desc" } })
  return rows.map(r => ({ id: r.id, description: r.description, party: r.supplier?.name ?? r.party, issuedOn: dayOf(r.issuedOn), total: units(r.total), invoice: r.invoice }))
}

async function lockBill(tx: Tx, who: Operator, id: number) {
  await tx.$queryRaw`SELECT id FROM "Bill" WHERE id = ${id} FOR UPDATE`
  const bill = await tx.bill.findUnique({ where: { id }, include: { splits: { orderBy: { position: "asc" } }, installments: { orderBy: { number: "asc" }, include: { payments: true } }, refunds: { include: { entry: { select: { reversal: { select: { id: true } } } } } } } })
  check(bill, "Conta não encontrada.")
  check(!bill.restricted || who.access["finance.personnel"], "Sua função não permite ver despesas com pessoal.")
  return bill
}
type Locked = Awaited<ReturnType<typeof lockBill>>
const fromStock = (bill: Locked) => !!bill.receiptId || bill.splits.some(s => s.line === "stock")
const settledOf = (row: Locked["installments"][number]) => sum(row.payments.map(p => units(p.settled)))
const current = (bill: Locked, version: number) => {
  check(!bill.canceledAt, "Esta conta foi cancelada.")
  check(bill.version === version, "A conta mudou em outra tela. Confira e tente novamente.")
}

export async function editBill(tx: Tx, who: Operator, id: number, version: number, input: BillInput) {
  const bill = await lockBill(tx, who, id)
  current(bill, version)
  const total = amounts(input)
  check(text(input.description), "Informe a descrição.")
  await parties(tx, input)
  const before = { splits: bill.splits.map(s => [s.categoryId, s.costCenterId, units(s.amount)]), competence: dayOf(bill.competenceOn) }
  const classified = JSON.stringify(before) !== JSON.stringify({ splits: input.splits.map(s => [s.categoryId, s.costCenterId, s.cents]), competence: input.competenceOn })
  check(!(classified && bill.loanId), "Os valores vêm do contrato do empréstimo.")
  const goods = (list: { categoryId: string; cents: number }[]) => JSON.stringify(list.map(s => [s.categoryId, s.cents]))
  // In stock already: another category would count the goods now and again when they are used.
  check(!fromStock(bill) || goods(input.splits) === goods(bill.splits.map(s => ({ categoryId: s.categoryId, cents: units(s.amount) }))), "O valor e a categoria vêm do recebimento da compra.")
  if (classified) {
    await assertOpen(tx, before.competence, input.competenceOn)
    const { splits, restricted, automatic } = await classify(tx, who, input.splits, bill.receivable)
    check(!automatic || fromStock(bill), "Esta categoria é preenchida pelo próprio Primos.")
    // An untouched category keeps the classification it was recorded with.
    const same = splits.map(s => { const old = bill.splits.find(o => o.categoryId === s.categoryId); return old ? { ...s, categoryName: old.categoryName, line: old.line, cashClass: old.cashClass, fixed: old.fixed } : s })
    await tx.billSplit.deleteMany({ where: { billId: id } })
    await tx.billSplit.createMany({ data: same.map(s => ({ ...s, billId: id })) })
    await tx.bill.update({ where: { id }, data: { restricted, total: reais(total) } })
  }
  for (const old of bill.installments) {
    const row = input.installments[old.number - 1]
    const paid = settledOf(old)
    check(row ? row.cents >= paid : !old.payments.length, `A parcela ${old.number} já tem ${money(paid / 100)} pagos.`)
    if (!row) await tx.billInstallment.delete({ where: { id: old.id } })
    else await tx.billInstallment.update({ where: { id: old.id }, data: { dueOn: date(row.dueOn), amount: reais(row.cents) } })
  }
  const extra = input.installments.slice(bill.installments.length)
  if (extra.length) await tx.billInstallment.createMany({ data: extra.map((row, i) => ({ billId: id, number: bill.installments.length + i + 1, dueOn: date(row.dueOn), amount: reais(row.cents) })) })
  const next = texts(input)
  await tx.bill.update({ where: { id }, data: { ...next, supplierId: input.supplierId, customerId: input.customerId, courierId: input.courierId, issuedOn: date(input.issuedOn), competenceOn: date(input.competenceOn),
    estimated: input.estimated, customized: true, version: { increment: 1 } } })
  await record(tx, who, "Conta corrigida", "#" + id + " · " + next.description, [bill.description !== next.description && "era " + bill.description, units(bill.total) !== total && money(units(bill.total) / 100) + " → " + money(total / 100),
    before.competence !== input.competenceOn && "competência " + br(before.competence) + " → " + br(input.competenceOn)].filter(Boolean).join(" · "), bill.restricted || await tx.bill.count({ where: { id, restricted: true } }) > 0)
}

/** The real invoice of an estimated bill. Splits keep their proportions. */
export async function confirmAmount(tx: Tx, who: Operator, input: { id: number; version: number; cents: number; dueOn: string; invoice: string }) {
  const bill = await lockBill(tx, who, input.id)
  current(bill, input.version)
  check(bill.estimated, "O valor desta conta já foi confirmado. Use Corrigir.")
  check(bill.installments.length === 1, "Corrija as parcelas na própria conta.")
  const parts = share(input.cents, bill.splits.map(s => units(s.amount)))
  check(input.cents > 0 && parts.every(p => p > 0), "Informe um valor maior que zero.")
  await editBill(tx, who, bill.id, bill.version, { ...inputOf(bill), invoice: input.invoice || bill.invoice, estimated: false, splits: bill.splits.map((s, i) => ({ categoryId: s.categoryId, costCenterId: s.costCenterId, cents: parts[i] })), installments: [{ dueOn: input.dueOn, cents: input.cents }] })
}
const inputOf = (bill: Pick<Locked, "receivable" | "description" | "supplierId" | "customerId" | "courierId" | "party" | "issuedOn" | "competenceOn" | "document" | "invoice" | "notes" | "estimated">) =>
  ({ receivable: bill.receivable, description: bill.description, supplierId: bill.supplierId, customerId: bill.customerId, courierId: bill.courierId, party: bill.party, issuedOn: dayOf(bill.issuedOn), competenceOn: dayOf(bill.competenceOn),
    document: bill.document, invoice: bill.invoice, notes: bill.notes, estimated: bill.estimated })

export async function cancelBill(tx: Tx, who: Operator, id: number, version: number, reason: string) {
  const bill = await lockBill(tx, who, id)
  current(bill, version)
  check(text(reason), "Informe o motivo.")
  check(!bill.installments.some(i => settledOf(i) !== 0), "Estorne os pagamentos antes de cancelar.")
  check(!fromStock(bill), "Esta mercadoria já entrou no estoque. Registre a devolução ao fornecedor.")
  check(!bill.loanId, "Cancele o empréstimo inteiro em Empréstimos e sócios.")
  await assertOpen(tx, dayOf(bill.competenceOn))
  await tx.bill.update({ where: { id }, data: { canceledAt: new Date(), canceledBy: who.actor, cancelReason: text(reason).slice(0, 240), version: { increment: 1 } } })
  await record(tx, who, "Conta cancelada", "#" + id + " · " + bill.description, money(units(bill.total) / 100) + " · " + text(reason), bill.restricted)
}

export async function creditBalance(tx: Tx, supplierId: number) {
  await tx.$queryRaw`SELECT id FROM "Supplier" WHERE id = ${supplierId} FOR UPDATE`
  return units((await tx.supplierCredit.aggregate({ where: { supplierId }, _sum: { amount: true } }))._sum.amount)
}

export type PayInput = { installmentId: number; expectedCents: number; settled: number; discount: number; interest: number; fine: number; on: string; account: string | null; credit?: boolean; method: string; note: string; cashMovementId?: number; afterShiftId?: number }
/** Lowers one installment and moves the money, together or not at all. */
export async function payInstallment(tx: Tx, who: Operator, input: PayInput) {
  const found = await tx.billInstallment.findUnique({ where: { id: input.installmentId }, select: { billId: true } })
  check(found, "Parcela não encontrada.")
  const bill = await lockBill(tx, who, found.billId)
  check(!bill.canceledAt, "Esta conta foi cancelada.")
  const row = bill.installments.find(i => i.id === input.installmentId)!
  const open = units(row.amount) - settledOf(row)
  check(open === input.expectedCents, "O saldo mudou. Confira o valor.")
  check(input.settled > 0 && input.settled <= open, "O valor passa do saldo de " + money(open / 100) + ".")
  check(input.discount >= 0 && input.discount <= input.settled && input.interest >= 0 && input.fine >= 0, "Confira o desconto, os juros e a multa.")
  check(input.on <= today(), "Use a data em que o pagamento foi feito. Para o futuro, agende.")
  await assertOpen(tx, input.on)
  const cash = input.settled - input.discount + input.interest + input.fine
  const name = bill.description + (bill.installments.length > 1 ? ` · parcela ${row.number}/${bill.installments.length}` : "")
  let entryId: number | undefined
  if (cash > 0 && !input.credit) {
    check(input.account, "Escolha a conta.")
    entryId = (await postEntry(tx, who, { kind: "bill", on: input.on, cents: cash, [bill.receivable ? "to" : "from"]: input.account, description: name, note: input.note, restricted: bill.restricted,
      cashMovementId: input.cashMovementId, afterShiftId: input.afterShiftId })).id
  }
  const payment = await tx.billPayment.create({ data: { ...by(who), installmentId: row.id, on: date(input.on), settled: reais(input.settled), discount: reais(input.discount), interest: reais(input.interest), fine: reais(input.fine),
    method: text(input.method).slice(0, 40), note: text(input.note).slice(0, 240), entryId } })
  if (input.credit) {
    check(bill.supplierId && !bill.receivable, "O crédito é de um fornecedor cadastrado.")
    const available = await creditBalance(tx, bill.supplierId)
    check(cash > 0 && cash <= available, "Crédito disponível: " + money(available / 100) + ".")
    await tx.supplierCredit.create({ data: { ...by(who), supplierId: bill.supplierId, amount: reais(-cash), on: date(input.on), reason: "Usado na conta #" + bill.id, paymentId: payment.id } })
  }
  if (row.scheduledOn) await tx.billInstallment.update({ where: { id: row.id }, data: { scheduledOn: null, scheduledId: null } })
  await tx.bill.update({ where: { id: bill.id }, data: { version: { increment: 1 }, ...(input.settled === open && bill.installments.length === 1 ? { estimated: false } : {}) } })
  await record(tx, who, bill.receivable ? "Recebimento registrado" : input.credit ? "Pagamento com crédito" : cash ? "Pagamento registrado" : "Desconto registrado", "#" + bill.id + " · " + name,
    [money(cash / 100), br(input.on), input.discount && "desconto " + money(input.discount / 100), input.interest && "juros " + money(input.interest / 100), input.fine && "multa " + money(input.fine / 100)].filter(Boolean).join(" · "), bill.restricted)
  return payment.id
}

export async function reversePayment(tx: Tx, who: Operator, id: number, reason: string) {
  const found = await tx.billPayment.findUnique({ where: { id }, include: { installment: { select: { billId: true } } } })
  check(found, "Pagamento não encontrado.")
  const bill = await lockBill(tx, who, found.installment.billId)
  const row = await tx.billPayment.findUniqueOrThrow({ where: { id }, include: { reversal: true, credit: true } })
  check(!row.reversesId && !row.reversal, "Pagamento já estornado.")
  check(text(reason), "Informe o motivo.")
  const paid = sum(bill.installments.flatMap(i => i.payments.map(cashOf))) - cashOf(row)
  check(paid >= sum(bill.refunds.filter(r => !r.entry.reversal).map(r => units(r.amount))), "Estorne antes a devolução já recebida.")
  const entry = row.entryId ? await reverseEntry(tx, who, row.entryId, reason) : null
  const on = entry ? dayOf(entry.on) : await isClosed(tx, dayOf(row.on)) ? today() : dayOf(row.on)
  await assertOpen(tx, on)
  const undo = await tx.billPayment.create({ data: { ...by(who), installmentId: row.installmentId, on: date(on), settled: row.settled.negated(), discount: row.discount.negated(), interest: row.interest.negated(), fine: row.fine.negated(),
    note: text(reason).slice(0, 240), entryId: entry?.id ?? undefined, reversesId: row.id } })
  if (row.credit) await tx.supplierCredit.create({ data: { ...by(who), supplierId: row.credit.supplierId, amount: row.credit.amount.negated(), on: date(on), reason: "Estorno na conta #" + bill.id, paymentId: undo.id } })
  await tx.bill.update({ where: { id: bill.id }, data: { version: { increment: 1 } } })
  await record(tx, who, "Pagamento estornado", "#" + bill.id + " · " + bill.description, money(cashOf(row) / 100) + " · " + text(reason), bill.restricted)
}
export const cashOf = (p: { settled: Prisma.Decimal; discount: Prisma.Decimal; interest: Prisma.Decimal; fine: Prisma.Decimal }) => units(p.settled) - units(p.discount) + units(p.interest) + units(p.fine)

/** Money a payee gave back after being paid. It lowers the expense on the day it returned. */
export async function refundBill(tx: Tx, who: Operator, input: { id: number; version: number; cents: number; account: string; on: string; reason: string }) {
  const bill = await lockBill(tx, who, input.id)
  current(bill, input.version)
  check(!bill.receivable, "Estorne o recebimento desta conta.")
  check(!bill.receiptId, "Registre a devolução na compra.")
  check(text(input.reason), "Informe o motivo.")
  const left = sum(bill.installments.map(settledOf)) - sum(bill.refunds.filter(r => !r.entry.reversal).map(r => units(r.amount)))
  check(input.cents > 0 && input.cents <= left, "A devolução passa do valor pago, " + money(left / 100) + ".")
  const entry = await postEntry(tx, who, { kind: "refund", on: input.on, cents: input.cents, to: input.account, description: "Devolução · " + bill.description, note: input.reason, restricted: bill.restricted })
  await tx.billRefund.create({ data: { ...by(who), billId: bill.id, on: date(input.on), amount: reais(input.cents), reason: text(input.reason).slice(0, 240), entryId: entry.id } })
  await tx.bill.update({ where: { id: bill.id }, data: { version: { increment: 1 } } })
  await record(tx, who, "Devolução recebida", "#" + bill.id + " · " + bill.description, money(input.cents / 100) + " · " + text(input.reason), bill.restricted)
}

export async function reschedule(tx: Tx, who: Operator, ids: number[], dueOn: string) {
  for (const id of ids) {
    const found = await tx.billInstallment.findUnique({ where: { id }, include: { bill: { select: { id: true } } } })
    check(found, "Parcela não encontrada.")
    const bill = await lockBill(tx, who, found.bill.id), row = bill.installments.find(i => i.id === id)!
    check(!bill.canceledAt && settledOf(row) < units(row.amount), "Só contas em aberto mudam de vencimento.")
    await tx.billInstallment.update({ where: { id }, data: { dueOn: date(dueOn) } })
    await tx.bill.update({ where: { id: bill.id }, data: { customized: true, version: { increment: 1 } } })
    await record(tx, who, "Vencimento alterado", "#" + bill.id + " · " + bill.description, br(dayOf(row.dueOn)) + " → " + br(dueOn), bill.restricted)
  }
}
/** A reminder that the bank already has the order. Never a payment. */
export async function schedule(tx: Tx, who: Operator, ids: number[], on: string | null, account: string | null) {
  if (account) check(await tx.paymentAccount.count({ where: { id: account, archivedAt: null } }), "Escolha uma conta.")
  if (on) check(on >= today(), "Agende para hoje ou uma data futura.")
  for (const id of ids) {
    const found = await tx.billInstallment.findUnique({ where: { id }, include: { bill: { select: { id: true } } } })
    check(found, "Parcela não encontrada.")
    const bill = await lockBill(tx, who, found.bill.id), row = bill.installments.find(i => i.id === id)!
    check(!bill.canceledAt && settledOf(row) < units(row.amount), "Só contas em aberto podem ser agendadas.")
    await tx.billInstallment.update({ where: { id }, data: { scheduledOn: on ? date(on) : null, scheduledId: on ? account : null } })
    await tx.bill.update({ where: { id: bill.id }, data: { customized: true, version: { increment: 1 } } })
    await record(tx, who, on ? "Pagamento agendado" : "Agendamento removido", "#" + bill.id + " · " + bill.description, on ? br(on) : "", bill.restricted)
  }
}
export async function payMany(tx: Tx, who: Operator, input: { ids: number[]; expectedCents: number; account: string; on: string; method: string }) {
  let total = 0
  for (const id of [...input.ids].sort((a, b) => a - b)) {
    const row = await tx.billInstallment.findUnique({ where: { id }, include: { payments: true } })
    check(row, "Parcela não encontrada.")
    const open = units(row.amount) - sum(row.payments.map(p => units(p.settled)))
    check(open > 0, "Uma das contas já foi paga. Atualize a lista.")
    total += open
    await payInstallment(tx, who, { installmentId: id, expectedCents: open, settled: open, discount: 0, interest: 0, fine: 0, on: input.on, account: input.account, method: input.method, note: "" })
  }
  check(total === input.expectedCents, "Os valores mudaram. Confira a lista.")
}

// ---- Reading

/** One row per installment with what was settled. Payments are added up first, so they never multiply a row. */
export const installments = Prisma.sql`SELECT i.id, i."billId", i.number, i."dueOn", i.amount, i."scheduledOn", i."scheduledId", b.receivable, b.description, b."supplierId", b."courierId", b."customerId", b."competenceOn", b.estimated, b.restricted, b."seriesId", b."loanId",
    b."canceledAt" IS NOT NULL AS canceled, coalesce(s.name, c.name, k.name, b.party) AS party, b.invoice, b.document, coalesce(p.settled, 0) AS settled
  FROM "BillInstallment" i JOIN "Bill" b ON b.id = i."billId" LEFT JOIN "Supplier" s ON s.id = b."supplierId" LEFT JOIN "Customer" c ON c.id = b."customerId" LEFT JOIN "Courier" k ON k.id = b."courierId"
    LEFT JOIN (SELECT "installmentId", sum(settled) AS settled FROM "BillPayment" GROUP BY 1) p ON p."installmentId" = i.id`

export const billViews = ["open", "overdue", "today", "week", "month", "scheduled", "paid", "canceled", "all"] as const
export type BillFilter = { receivable: boolean; view: typeof billViews[number]; search?: string; supplier?: number; category?: string; center?: string; account?: string; from?: string; to?: string; sort?: "due" | "amount"; personnel?: boolean }
export async function installmentPage(filter: BillFilter, sees: boolean, limit = 100, offset = 0, tx: Tx | typeof db = db): Promise<InstallmentPage> {
  const now = today()
  const like = (value: string) => "%" + value.replace(/[\\%_]/g, "\\$&") + "%"
  const split = (sql: Prisma.Sql) => Prisma.sql`EXISTS (SELECT FROM "BillSplit" t WHERE t."billId" = x."billId" AND ${sql})`
  const base = Prisma.join([Prisma.sql`x.receivable = ${filter.receivable}`, ...(sees ? [] : [Prisma.sql`NOT x.restricted`]),
    ...(filter.search ? [Prisma.sql`(x.description ILIKE ${like(filter.search)} OR x.party ILIKE ${like(filter.search)} OR x.invoice ILIKE ${like(filter.search)} OR x.document ILIKE ${like(filter.search)})`] : []),
    ...(filter.supplier ? [Prisma.sql`x."supplierId" = ${filter.supplier}`] : []), ...(filter.center ? [split(Prisma.sql`t."costCenterId" = ${filter.center}`)] : []),
    ...(filter.category ? [split(Prisma.sql`t."categoryId" IN (SELECT id FROM "FinanceCategory" WHERE id = ${filter.category} OR "parentId" = ${filter.category})`)] : []),
    ...(filter.personnel ? [split(Prisma.sql`t.line = 'personnel'`)] : []),
    ...(filter.account ? [Prisma.sql`(x."scheduledId" = ${filter.account} OR EXISTS (SELECT FROM "BillPayment" bp JOIN "FinanceEntry" e ON e.id = bp."entryId" WHERE bp."installmentId" = x.id AND ${filter.account} IN (e."fromId", e."toId")))`] : []),
    ...(filter.from ? [Prisma.sql`x."dueOn" >= ${filter.from}::date`] : []), ...(filter.to ? [Prisma.sql`x."dueOn" <= ${filter.to}::date`] : [])], " AND ")
  const open = Prisma.sql`NOT x.canceled AND x.settled < x.amount`
  const day = Prisma.sql`${now}::date`
  const views: Record<BillFilter["view"], Prisma.Sql> = { open, all: Prisma.sql`true`, overdue: Prisma.sql`${open} AND x."dueOn" < ${day}`, today: Prisma.sql`${open} AND x."dueOn" = ${day}`,
    week: Prisma.sql`${open} AND x."dueOn" BETWEEN ${day} AND ${day} + 7`, month: Prisma.sql`${open} AND x."dueOn" BETWEEN ${day} AND ${day} + 30`, scheduled: Prisma.sql`${open} AND x."scheduledOn" IS NOT NULL`,
    paid: Prisma.sql`NOT x.canceled AND x.settled >= x.amount`, canceled: Prisma.sql`x.canceled` }
  const rows = await tx.$queryRaw<(Omit<InstallmentRow, "state" | "count" | "files" | "category" | "costCenter"> & { canceled: boolean })[]>`
    SELECT x.id, x."billId", x.number, x.receivable, x.description, x.party, x."supplierId", to_char(x."dueOn", 'YYYY-MM-DD') AS "dueOn", round(x.amount * 100)::float8 AS amount, round(x.settled * 100)::float8 AS settled,
      to_char(x."scheduledOn", 'YYYY-MM-DD') AS "scheduledOn", x.estimated, x."seriesId", x.canceled FROM (${installments}) x WHERE ${base} AND ${views[filter.view]}
    ORDER BY ${filter.sort === "amount" ? Prisma.sql`x.amount - x.settled DESC, x."dueOn"` : ["paid", "canceled", "all"].includes(filter.view) ? Prisma.sql`x."dueOn" DESC` : Prisma.sql`x."dueOn"`}, x.id LIMIT ${limit + 1} OFFSET ${offset}`
  const ids = [...new Set(rows.map(r => r.billId))]
  const bills = new Map((await tx.bill.findMany({ where: { id: { in: ids } }, select: { id: true, splits: { orderBy: { position: "asc" }, select: { categoryName: true, costCenter: { select: { name: true } } } }, _count: { select: { installments: true, files: { where: { removedAt: null } } } } } })).map(b => [b.id, b]))
  const total = async (condition: Prisma.Sql) => (await tx.$queryRaw<{ count: number; open: number }[]>`
    SELECT count(*)::int AS count, round(coalesce(sum(CASE WHEN x.canceled THEN 0 ELSE x.amount - x.settled END), 0) * 100)::float8 AS open FROM (${installments}) x WHERE ${base} AND ${condition}`)[0]
  return { today: now, more: rows.length > limit, total: await total(views[filter.view]), hidden: !sees && !filter.receivable && !!await tx.bill.count({ where: { restricted: true, canceledAt: null } }),
    summary: { overdue: await total(views.overdue), today: await total(views.today), week: await total(views.week), month: await total(views.month) },
    rows: rows.slice(0, limit).map(({ canceled, ...row }) => {
      const bill = bills.get(row.billId)!
      const names = [...new Set(bill.splits.map(s => s.categoryName))], centers = [...new Set(bill.splits.flatMap(s => s.costCenter?.name ?? []))]
      return { ...row, count: bill._count.installments, files: bill._count.files, category: names.join(", "), costCenter: centers.join(", ") || null, state: installmentState({ ...row, canceled }, now) }
    }) }
}

export async function billView(who: Operator, id: number): Promise<BillView | null> {
  const bill = await db.bill.findUnique({ where: { id }, include: { supplier: { select: { name: true } }, customer: { select: { name: true } }, courier: { select: { name: true } }, receipt: { select: { orderId: true } },
    splits: { orderBy: { position: "asc" }, include: { costCenter: { select: { name: true } } } }, refunds: { orderBy: { id: "asc" }, include: { entry: { select: { reversal: { select: { id: true } } } } } },
    files: { where: { removedAt: null }, omit: { data: true }, orderBy: { createdAt: "asc" } },
    installments: { orderBy: { number: "asc" }, include: { scheduledAccount: { select: { name: true } }, payments: { orderBy: { id: "asc" }, include: { reversal: { select: { id: true } }, credit: { select: { id: true } }, entry: { select: { from: { select: { name: true } }, to: { select: { name: true } } } } } } } } } })
  if (!bill) return null
  check(!bill.restricted || who.access["finance.personnel"], "Sua função não permite ver despesas com pessoal.")
  const now = today()
  const rows = bill.installments.map(i => {
    const settled = sum(i.payments.map(p => units(p.settled))), row = { amount: units(i.amount), settled, dueOn: dayOf(i.dueOn) }
    return { ...row, id: i.id, number: i.number, state: installmentState({ ...row, canceled: !!bill.canceledAt }, now), scheduledOn: i.scheduledOn && dayOf(i.scheduledOn), scheduledAccount: i.scheduledAccount?.name ?? null,
      payments: i.payments.map(p => ({ id: p.id, on: dayOf(p.on), settled: units(p.settled), discount: units(p.discount), interest: units(p.interest), fine: units(p.fine), paid: cashOf(p), account: p.entry?.from?.name ?? p.entry?.to?.name ?? null,
        credit: !!p.credit, method: p.method, note: p.note, actor: p.actor, reversed: !!p.reversal, reversal: p.reversesId !== null })) }
  })
  return { ...inputOf(bill), id: bill.id, version: bill.version, total: units(bill.total), settled: sum(rows.map(r => r.settled)), partyName: bill.supplier?.name ?? bill.customer?.name ?? bill.courier?.name ?? bill.party, restricted: bill.restricted,
    splits: bill.splits.map(s => ({ categoryId: s.categoryId, costCenterId: s.costCenterId, cents: units(s.amount), category: s.categoryName, costCenter: s.costCenter?.name ?? null, line: s.line })), installments: rows,
    refunds: bill.refunds.map(r => ({ id: r.entryId, on: dayOf(r.on), cents: units(r.amount), reason: r.reason, actor: r.actor, reversed: !!r.entry.reversal })),
    seriesId: bill.seriesId, occurrence: bill.occurrence, loanId: bill.loanId, orderId: bill.receipt?.orderId ?? null, actor: bill.actor, at: bill.createdAt.toISOString(),
    canceled: bill.canceledAt ? { by: bill.canceledBy!, reason: bill.cancelReason!, at: bill.canceledAt.toISOString() } : null,
    files: bill.files.map(f => ({ id: f.id, name: f.name, type: f.type, size: f.size, at: f.createdAt.toISOString(), actor: f.actor })) }
}
export { equalParts }
