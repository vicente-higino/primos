import { type Account, type AccountsView, type AccountKind, type CategoryFields, type FinanceSettings, type Lists, drawerAccount, monthStart } from "../../src/financial/model.ts"
import { addDays } from "../../src/payments.ts"
import { money } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { br, check, date, dayOf, lockPeriods, newId, reais, record, settings, text, today, units, type Operator, type Tx } from "./common.ts"
import { installments } from "./bills.ts"
import { balances, counted, movements } from "./movements.ts"

export type AccountFields = { name: string; kind: AccountKind; institution: string; reference: string; notes: string; inFunds: boolean; openingCents: number | null; openingOn: string | null }
const stale = "O cadastro mudou em outra tela. Confira e tente novamente."

/** Later settings of payment methods read the same rows, so a new account can also receive cards and Pix. */
export async function saveAccount(tx: Tx, who: Operator, input: { id?: string; version?: number; fields: AccountFields }) {
  const { openingCents, openingOn, ...f } = input.fields, name = text(f.name)
  check(name && name.length <= 60, "Informe o nome da conta.")
  const same = await tx.paymentAccount.findFirst({ where: { name: { equals: name, mode: "insensitive" }, id: input.id ? { not: input.id } : undefined, archivedAt: null } })
  check(!same, "Já existe uma conta com este nome.")
  const row = input.id ? await tx.paymentAccount.findUnique({ where: { id: input.id } }) : null
  check(!input.id || (row && row.version === input.version), stale)
  const drawer = row?.kind === "drawer"
  check(drawer === (f.kind === "drawer"), "O caixa físico é uma conta só.")
  check(!openingOn || openingOn <= today(), "A data inicial não pode ser futura.")
  check(drawer ? openingOn && openingCents === null : (openingCents === null) === (openingOn === null), "Informe o saldo inicial e a data.")
  const old = row?.openingOn ? dayOf(row.openingOn) : null
  if (old !== openingOn || (old && units(row!.opening) !== (openingCents ?? 0))) {
    await lockPeriods(tx)
    const closed = await tx.financeClosing.findFirst({ where: { reopenedAt: null, month: { gte: date(monthStart([old, openingOn].filter(d => d !== null).sort()[0] ?? "9999-12-31")) } } })
    check(!closed, "Há meses fechados depois desta data. Use uma data de um mês aberto ou reabra os meses.")
    check(!row || openingOn || !await tx.financeEntry.count({ where: { OR: [{ fromId: row.id }, { toId: row.id }] } }), "Esta conta já tem lançamentos.")
  }
  const data = { name, kind: f.kind, institution: text(f.institution).slice(0, 80), reference: text(f.reference).slice(0, 80), notes: f.notes.trim().slice(0, 500), inFunds: f.inFunds, opening: openingCents === null ? null : reais(openingCents), openingOn: openingOn ? date(openingOn) : null }
  let id = input.id
  if (row) await tx.paymentAccount.update({ where: { id }, data: { ...data, version: { increment: 1 } } })
  else {
    const last = await tx.paymentAccount.aggregate({ _max: { position: true } })
    id = (await tx.paymentAccount.create({ data: { ...data, id: newId("pa").slice(0, 20), position: (last._max.position ?? 0) + 1 } })).id
  }
  await tx.paymentPolicy.update({ where: { id: 1 }, data: { version: { increment: 1 } } })
  const opening = openingOn && openingCents !== null ? `saldo inicial ${money(openingCents / 100)} em ${br(openingOn)}` : ""
  await record(tx, who, row ? "Conta financeira alterada" : "Conta financeira cadastrada", name, [row && row.opening && units(row.opening) !== openingCents && "era " + money(units(row.opening) / 100), opening].filter(Boolean).join(" · "))
  return id
}

export async function archiveAccount(tx: Tx, who: Operator, input: { id: string; version: number; archived: boolean }) {
  const row = await tx.paymentAccount.findUnique({ where: { id: input.id }, include: { methods: { where: { archivedAt: null } }, terminals: { where: { archivedAt: null } } } })
  check(row && row.version === input.version, stale)
  check(row.id !== drawerAccount, "O caixa físico fica sempre em uso.")
  const uses = [...row.methods, ...row.terminals].map(r => r.name)
  check(!input.archived || !uses.length, "Conta usada por " + uses.join(", ") + ". Escolha outra em Gestão → Pagamentos antes.")
  await tx.paymentAccount.update({ where: { id: row.id }, data: { active: !input.archived, archivedAt: input.archived ? new Date() : null, version: { increment: 1 } } })
  await record(tx, who, input.archived ? "Conta financeira arquivada" : "Conta financeira reativada", row.name)
}
export async function orderAccounts(tx: Tx, ids: string[]) {
  for (const [position, id] of ids.entries()) await tx.paymentAccount.updateMany({ where: { id }, data: { position } })
}

const kinds = { category: "Categoria", center: "Centro de custo" } as const
export async function saveCategory(tx: Tx, who: Operator, input: { id?: string; version?: number; fields: CategoryFields }) {
  const { fields } = input, name = text(fields.name)
  check(name && name.length <= 60, "Informe o nome da categoria.")
  const row = input.id ? await tx.financeCategory.findUnique({ where: { id: input.id }, include: { _count: { select: { children: true } } } }) : null
  check(!input.id || (row && row.version === input.version), stale)
  const parent = fields.parentId ? await tx.financeCategory.findUnique({ where: { id: fields.parentId } }) : null
  check(!fields.parentId || (parent && !parent.parentId && parent.id !== input.id && !row?._count.children), "Uma subcategoria fica dentro de uma categoria principal.")
  check(!parent || parent.income === fields.income, "A subcategoria segue o tipo da categoria principal.")
  check(fields.income ? ["otherRevenue", "financialIncome", "outside"].includes(fields.line) : !["otherRevenue", "financialIncome", "stock"].includes(fields.line) || row?.automatic, "Confira a linha do resultado.")
  check(!row?.automatic || (row.line === fields.line && row.income === fields.income), "Esta categoria é preenchida pelo próprio Primos. Só o nome pode mudar.")
  check(!fields.restricted || who.access["finance.personnel"], "Sua função não permite definir categorias restritas.")
  check(!row?.restricted || fields.restricted || who.access["finance.personnel"], "Sua função não permite liberar categorias restritas.")
  const data = { ...fields, name }
  const id = row?.id ?? newId("cat")
  if (row) await tx.financeCategory.update({ where: { id }, data: { ...data, version: { increment: 1 } } })
  else {
    const last = await tx.financeCategory.aggregate({ _max: { position: true } })
    await tx.financeCategory.create({ data: { ...data, id, position: (last._max.position ?? 0) + 1 } })
  }
  await record(tx, who, row ? "Categoria alterada" : "Categoria criada", name, row && row.name !== name ? "era " + row.name : "")
  return id
}
export async function saveCenter(tx: Tx, who: Operator, input: { id?: string; version?: number; name: string }) {
  const name = text(input.name)
  check(name && name.length <= 60, "Informe o nome do centro de custo.")
  if (input.id) check((await tx.costCenter.updateMany({ where: { id: input.id, version: input.version }, data: { name, version: { increment: 1 } } })).count, stale)
  else await tx.costCenter.create({ data: { id: newId("cc"), name, position: await tx.costCenter.count() + 1 } })
  await record(tx, who, input.id ? "Centro de custo alterado" : "Centro de custo criado", name)
}
export async function archiveItem(tx: Tx, who: Operator, input: { type: keyof typeof kinds; id: string; version: number; archived: boolean }) {
  const data = { archivedAt: input.archived ? new Date() : null, version: { increment: 1 } }, where = { id: input.id, version: input.version }
  if (input.type === "category") {
    const row = await tx.financeCategory.findUnique({ where: { id: input.id }, include: { children: { where: { archivedAt: null } } } })
    check(row && !row.automatic, "Esta categoria é preenchida pelo próprio Primos.")
    check(!input.archived || !row.children.length, "Arquive antes as subcategorias.")
    check((await tx.financeCategory.updateMany({ where, data })).count, stale)
  } else check((await tx.costCenter.updateMany({ where, data })).count, stale)
  const { name } = input.type === "category" ? await tx.financeCategory.findUniqueOrThrow({ where: { id: input.id } }) : await tx.costCenter.findUniqueOrThrow({ where: { id: input.id } })
  await record(tx, who, kinds[input.type] + (input.archived ? " arquivada" : " reativada"), name)
}
export async function orderItems(tx: Tx, type: keyof typeof kinds, ids: string[]) {
  for (const [position, id] of ids.entries()) await (type === "category" ? tx.financeCategory.updateMany({ where: { id }, data: { position } }) : tx.costCenter.updateMany({ where: { id }, data: { position } }))
}
export async function setIngredientCategory(tx: Tx, who: Operator, ids: number[], categoryId: string | null) {
  const category = categoryId ? await tx.financeCategory.findUnique({ where: { id: categoryId } }) : null
  check(!categoryId || (category?.direct && !category.archivedAt), "Escolha uma categoria de mercadoria.")
  await tx.ingredient.updateMany({ where: { id: { in: ids } }, data: { categoryId } })
  await record(tx, who, "Categoria de ingredientes", category?.name ?? "Sem categoria", ids.length + " ingredientes")
}
export async function saveSettings(tx: Tx, who: Operator, values: FinanceSettings) {
  await tx.financeSettings.update({ where: { id: 1 }, data: { values, version: { increment: 1 } } })
  await record(tx, who, "Configurações do Financeiro", "Premissas e limites")
}

export async function lists(who: Operator): Promise<Lists> {
  const sees = who.access["finance.personnel"]
  const [accounts, categories, centers, suppliers, couriers, shift, values] = await Promise.all([
    db.paymentAccount.findMany({ where: { archivedAt: null, active: true }, orderBy: [{ position: "asc" }, { id: "asc" }] }), db.financeCategory.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }] }),
    db.costCenter.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }] }), db.supplier.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, termDays: true } }),
    db.courier.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }), db.cashShift.findFirst({ where: { closedAt: null }, select: { id: true } }), settings()])
  return { today: today(), accounts: accounts.map(a => ({ id: a.id, name: a.name, kind: a.kind, ready: !!a.openingOn })), suppliers, couriers, drawerOpen: !!shift, settings: values,
    categories: categories.filter(c => sees || !c.restricted).map(({ position: _p, archivedAt, ...c }) => ({ ...c, archived: !!archivedAt })), centers: centers.map(({ position: _p, archivedAt, ...c }) => ({ ...c, archived: !!archivedAt })) }
}

/** Cash movements nobody explained: they changed the drawer, and no expense or account knows about it. */
export async function looseCash(): Promise<Pick<AccountsView, "gaps" | "loose">> {
  const start = await db.paymentAccount.findUniqueOrThrow({ where: { id: drawerAccount }, select: { openingOn: true } })
  const gaps = await db.$queryRaw<AccountsView["gaps"]>`
    SELECT s.id AS "shiftId", (SELECT max(b.id) FROM "CashShift" b WHERE b.id < s.id) AS after, to_char(m."on", 'YYYY-MM-DD') AS "on", round(m.amount * 100)::float8 AS amount
    FROM (${movements}) m JOIN "CashShift" s ON 'float:' || s.id = m.ref WHERE m.kind = 'float' AND m."on" >= ${start.openingOn}::date AND EXISTS (SELECT FROM "CashShift" b WHERE b.id < s.id) ORDER BY s.id DESC LIMIT 30`
  const loose = await db.$queryRaw<AccountsView["loose"]>`
    SELECT m.id, to_char(m."createdAt" AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "on", round(CASE WHEN m.kind = 'deposit' THEN m.amount ELSE -m.amount END * 100)::float8 AS amount, m.reason, m.actor
    FROM "CashMovement" m WHERE (m."createdAt" AT TIME ZONE 'America/Sao_Paulo')::date >= ${start.openingOn}::date AND NOT EXISTS (SELECT FROM "FinanceEntry" e WHERE e."cashMovementId" = m.id) ORDER BY m.id DESC LIMIT 60`
  return { gaps, loose }
}

export async function accountsView(): Promise<AccountsView> {
  const now = today(), start = monthStart(now)
  const rows = await db.paymentAccount.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }] })
  const held = await balances(now)
  const month = new Map((await db.$queryRaw<{ id: string; in: number; out: number }[]>`SELECT m.account AS id, round(coalesce(sum(m.amount) FILTER (WHERE m.amount > 0), 0) * 100)::float8 AS in, round(coalesce(-sum(m.amount) FILTER (WHERE m.amount < 0), 0) * 100)::float8 AS out
    FROM (${counted}) m WHERE m."on" BETWEEN ${start}::date AND ${now}::date GROUP BY 1`).map(r => [r.id, r]))
  const planned = new Map((await db.$queryRaw<{ id: string; amount: number }[]>`SELECT id, round(sum(amount) * 100)::float8 AS amount FROM (
      SELECT "scheduledId" AS id, CASE WHEN receivable THEN amount - settled ELSE settled - amount END AS amount FROM (${installments}) x WHERE "scheduledId" IS NOT NULL AND NOT canceled AND settled < amount AND "scheduledOn" <= ${addDays(now, 30)}::date
      UNION ALL SELECT p."accountId", p.net - coalesce((SELECT sum(c.refund - coalesce(c."feeRefund", 0)) FROM "OrderCorrection" c WHERE c."paymentId" = p.id), 0) FROM "Payment" p WHERE p."accountId" IS NOT NULL AND p."reversedAt" IS NULL AND p."settlesOn" <= ${addDays(now, 30)}::date
        AND NOT EXISTS (SELECT FROM "SettlementItem" i WHERE i."paymentId" = p.id AND i.active)) z GROUP BY 1`).map(r => [r.id, r.amount]))
  const last = new Map((await db.reconciliation.groupBy({ by: ["accountId"], where: { undoneAt: null }, _max: { createdAt: true } })).map(r => [r.accountId, r._max.createdAt]))
  const [unassigned] = await db.$queryRaw<{ count: number; total: number }[]>`SELECT count(*)::int AS count, round(coalesce(sum(amount), 0) * 100)::float8 AS total FROM "Payment"
    WHERE "reversedAt" IS NULL AND "accountId" IS NULL AND category NOT IN ('cash', 'customerCredit') AND ("paidAt" AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN ${start}::date AND ${now}::date`
  const accounts: Account[] = rows.map(a => {
    const b = held.get(a.id)
    return { id: a.id, name: a.name, kind: a.kind, institution: a.institution, reference: a.reference, notes: a.notes, position: a.position, version: a.version, active: a.active, archived: !!a.archivedAt, inFunds: a.inFunds,
      opening: b?.opening ?? null, openingOn: a.openingOn && dayOf(a.openingOn), balance: b?.balance ?? null, reconciled: b?.reconciled ?? null, pending: { count: b?.pending ?? 0, in: b?.pendingIn ?? 0, out: b?.pendingOut ?? 0 },
      month: { in: month.get(a.id)?.in ?? 0, out: month.get(a.id)?.out ?? 0 }, projected: b ? b.balance + (planned.get(a.id) ?? 0) : null, reconciledAt: last.get(a.id)?.toISOString() ?? null }
  })
  const counting = accounts.filter(a => a.inFunds && !a.archived)
  return { today: now, accounts, funds: counting.reduce((sum, a) => sum + (a.balance ?? 0), 0), missing: counting.filter(a => a.balance === null).length, unassigned, ...await looseCash() }
}
