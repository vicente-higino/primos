import { createHash } from "node:crypto"
import { Prisma } from "../../generated/prisma/client.ts"
import { parseCsv } from "../../src/csv.ts"
import { drawerAccount } from "../../src/financial/model.ts"
import type { ColumnMap, MatchRow, ReconcileView, ReconciliationView, StatementPreview } from "../../src/financial/reports.ts"
import { fingerprints, guessColumns, readCsv, readOfx, suggest } from "../../src/financial/statements.ts"
import { addDays } from "../../src/payments.ts"
import { money } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { decode } from "../exports.ts"
import { br, by, check, date, dayOf, reais, record, text, today, units, type Operator, type Tx } from "./common.ts"
import { createBill, payInstallment } from "./bills.ts"
import { transfer } from "./entries.ts"
import { balances, counted } from "./movements.ts"

const maxLines = 20_000
function read(bytes: Buffer, map: ColumnMap | null) {
  check(!bytes.includes(0), "Este arquivo não é um extrato em CSV ou OFX.")
  const content = decode(bytes)
  if (/<OFX>/i.test(content.slice(0, 5000)) || /^\s*OFXHEADER/i.test(content)) return { format: "ofx" as const, columns: [], sample: [], map: null, ...readOfx(content) }
  const rows = parseCsv(content)
  check(rows.length && rows.length <= maxLines, `Use um arquivo com até ${maxLines.toLocaleString("pt-BR")} linhas.`)
  const width = Math.max(...rows.slice(0, 50).map(r => r.cells.length)), head = rows.find(r => r.cells.length === width)!
  const sample = rows.slice(0, 12).map(r => r.cells.map(c => c.slice(0, 80))), chosen = map ?? guessColumns(head.cells, rows.filter(r => r.cells.length === width).slice(0, 30).map(r => r.cells))
  const inside = (i: number | null) => i === null || (i >= 0 && i < width)
  check(!chosen || [chosen.date, chosen.description, chosen.amount, chosen.credit, chosen.debit].every(inside), "Confira as colunas.")
  return { format: "csv" as const, columns: head.cells.map((c, i) => chosen?.header && c ? c.slice(0, 40) : "Coluna " + (i + 1)), sample, map: chosen, ...(chosen ? readCsv(content, chosen) : { lines: [], problems: [], closing: null }) }
}
const marks = (lines: ReturnType<typeof readCsv>["lines"]) => fingerprints(lines).map(mark => createHash("sha256").update(mark).digest("hex").slice(0, 40))

export async function previewStatement(accountId: string, bytes: Buffer, map: ColumnMap | null): Promise<StatementPreview> {
  const file = read(bytes, map), prints = marks(file.lines)
  const known = new Set((await db.statementLine.findMany({ where: { accountId, fingerprint: { in: prints } }, select: { fingerprint: true } })).map(l => l.fingerprint))
  const days = file.lines.map(l => l.on).sort()
  return { format: file.format, columns: file.columns, sample: file.sample, map: file.map, total: file.lines.length, fresh: prints.filter(p => !known.has(p)).length, problems: file.problems.slice(0, 20), closing: file.closing, from: days[0] ?? null, to: days.at(-1) ?? null,
    lines: file.lines.slice(0, 100).map((l, i) => ({ on: l.on, amount: l.amount, description: l.description, repeated: known.has(prints[i]) })) }
}

export async function importStatement(who: Operator, accountId: string, fileName: string, bytes: Buffer, map: ColumnMap | null) {
  const file = read(bytes, map), prints = marks(file.lines)
  check(file.lines.length, "Nenhum lançamento encontrado. Confira as colunas.")
  return db.$transaction(async tx => {
    const [account] = await tx.$queryRaw<{ name: string }[]>`SELECT name FROM "PaymentAccount" WHERE id = ${accountId} FOR UPDATE`
    check(account, "Escolha uma conta.")
    const days = file.lines.map(l => l.on).sort()
    const row = await tx.bankStatement.create({ data: { ...by(who), accountId, fileName: fileName.replace(/[\p{Cc}\\/]/gu, "").slice(-120) || "extrato", fromOn: date(days[0]), toOn: date(days.at(-1)!), closing: file.closing === null ? null : reais(file.closing) } })
    const { count } = await tx.statementLine.createMany({ skipDuplicates: true, data: file.lines.map((l, i) => ({ statementId: row.id, accountId, on: date(l.on), amount: reais(l.amount), description: l.description, fingerprint: prints[i] })) })
    check(count, "Todos os lançamentos deste arquivo já foram importados.")
    await tx.bankStatement.update({ where: { id: row.id }, data: { repeated: file.lines.length - count } })
    await record(tx, who, "Extrato importado", account.name, `${count} lançamentos novos · ${file.lines.length - count} repetidos · ${br(days[0])} a ${br(days.at(-1)!)}`)
    return count
  }, { timeout: 30_000 })
}

/** Movements of an account nobody matched. The words of payroll stay hidden from whoever may not read them. */
async function open(tx: Tx | typeof db, account: string, sees: boolean, refs?: string[]) {
  return tx.$queryRaw<MatchRow[]>`SELECT m.ref, to_char(m."on", 'YYYY-MM-DD') AS "on", round(m.amount * 100)::float8 AS amount, CASE WHEN m.restricted AND NOT ${sees} THEN 'Despesa com pessoal' ELSE m.description END AS description
    FROM (${counted}) m WHERE m.account = ${account} AND ${refs ? Prisma.sql`m.ref = ANY(${refs})` : Prisma.sql`true`} AND NOT EXISTS (SELECT FROM "ReconciliationItem" r WHERE r.active AND r."accountId" = m.account AND r.ref = m.ref) ORDER BY m."on" DESC, m.ref LIMIT 501`
}

export async function reconcileView(account: string, who: Operator): Promise<ReconcileView> {
  const where = { accountId: account, ignoredAt: null, items: { none: { active: true } } }
  const lines = (await db.statementLine.findMany({ where, orderBy: [{ on: "desc" }, { id: "desc" }], take: 301 })).map(l => ({ id: l.id, on: dayOf(l.on), amount: units(l.amount), description: l.description, ignored: null }))
  const movements = await open(db, account, who.access["finance.personnel"]), held = (await balances(today())).get(account)
  const last = await db.bankStatement.findFirst({ where: { accountId: account, closing: { not: null } }, orderBy: [{ toOn: "desc" }, { id: "desc" }] })
  const then = last && (await balances(dayOf(last.toOn))).get(account)
  return { account, lines: lines.slice(0, 300), movements: movements.slice(0, 500), more: lines.length > 300 || movements.length > 500, suggestions: suggest(lines.slice(0, 300), movements.slice(0, 500)), balance: held?.balance ?? null, reconciled: held?.reconciled ?? null,
    statement: last && then ? { closing: units(last.closing), on: dayOf(last.toOn), difference: units(last.closing) - then.balance } : null }
}

export async function match(tx: Tx, who: Operator, input: { account: string; lineIds: number[]; refs: string[]; note: string }) {
  const { account } = input, lineIds = [...new Set(input.lineIds)], refs = [...new Set(input.refs)]
  await tx.$queryRaw`SELECT id FROM "PaymentAccount" WHERE id = ${account} FOR UPDATE`
  check(refs.length, "Escolha as movimentações.")
  const lines = await tx.statementLine.findMany({ where: { id: { in: lineIds }, accountId: account, ignoredAt: null, items: { none: { active: true } } } }), movements = await open(tx, account, true, refs)
  check(lines.length === lineIds.length && movements.length === refs.length, "Alguns itens já foram conciliados ou mudaram. Atualize a lista.")
  const bank = lines.reduce((sum, l) => sum + units(l.amount), 0), own = movements.reduce((sum, m) => sum + m.amount, 0), difference = lineIds.length ? bank - own : 0
  check(!difference || text(input.note), "Explique a diferença de " + money(difference / 100) + ".")
  const row = await tx.reconciliation.create({ data: { ...by(who), accountId: account, difference: reais(difference), note: text(input.note).slice(0, 240), items: { create: [...lines.map(l => ({ accountId: account, lineId: l.id, amount: l.amount })), ...movements.map(m => ({ accountId: account, ref: m.ref, amount: reais(m.amount) }))] } } })
  await record(tx, who, lineIds.length ? "Conciliação" : "Conferência", "Conciliação " + row.id, [`${lines.length} do extrato`, `${movements.length} movimentações`, money(own / 100), difference && "diferença " + money(difference / 100), text(input.note)].filter(Boolean).join(" · "))
  return row.id
}
export async function matchMany(tx: Tx, who: Operator, account: string, pairs: { lineIds: number[]; refs: string[] }[]) {
  for (const pair of pairs) await match(tx, who, { account, ...pair, note: "" })
}
export async function unmatch(tx: Tx, who: Operator, id: number, reason: string) {
  check(text(reason), "Informe o motivo.")
  const { count } = await tx.reconciliation.updateMany({ where: { id, undoneAt: null }, data: { undoneAt: new Date(), undoneBy: who.actor, undoReason: text(reason).slice(0, 240) } })
  check(count, "Conciliação já desfeita.")
  await tx.reconciliationItem.updateMany({ where: { reconciliationId: id }, data: { active: false } })
  await record(tx, who, "Conciliação desfeita", "Conciliação " + id, text(reason))
}
export async function ignoreLine(tx: Tx, who: Operator, id: number, reason: string | null) {
  check(reason === null || text(reason), "Informe o motivo.")
  const { count } = await tx.statementLine.updateMany({ where: { id, items: { none: { active: true } } }, data: reason === null ? { ignoredAt: null, ignoredBy: null, ignoreReason: null } : { ignoredAt: new Date(), ignoredBy: who.actor, ignoreReason: text(reason).slice(0, 240) } })
  check(count, "Lançamento já conciliado.")
  await record(tx, who, reason === null ? "Lançamento do extrato reaberto" : "Lançamento do extrato ignorado", "Extrato " + id, reason ?? "")
}

/** Something the bank knows and Primos did not: recorded from the statement line and matched to it in the same step. */
export async function recordLine(tx: Tx, who: Operator, input: { id: number; as: { type: "bill"; description: string; supplierId: number | null; party: string; categoryId: string; costCenterId: string | null } | { type: "transfer"; account: string } }) {
  const line = await tx.statementLine.findUnique({ where: { id: input.id }, include: { items: { where: { active: true } } } })
  check(line && !line.items.length && !line.ignoredAt, "Lançamento já conciliado.")
  const cents = Math.abs(units(line.amount)), on = dayOf(line.on), incoming = line.amount.gt(0), { as } = input
  let entry: number
  if (as.type === "transfer") {
    check(as.account !== drawerAccount, "Registre a movimentação da gaveta em Contas.")
    entry = await transfer(tx, who, { from: incoming ? as.account : line.accountId, to: incoming ? line.accountId : as.account, cents, on, note: line.description })
  } else {
    const bill = await createBill(tx, who, { receivable: incoming, description: as.description, supplierId: as.supplierId, customerId: null, courierId: null, party: as.party, issuedOn: on, competenceOn: on, document: "", invoice: "", notes: "Do extrato: " + line.description, estimated: false,
      splits: [{ categoryId: as.categoryId, costCenterId: as.costCenterId, cents }], installments: [{ dueOn: on, cents }] })
    const id = await payInstallment(tx, who, { installmentId: bill.installments[0].id, expectedCents: cents, settled: cents, discount: 0, interest: 0, fine: 0, on, account: line.accountId, method: "", note: "" })
    entry = (await tx.billPayment.findUniqueOrThrow({ where: { id } })).entryId!
  }
  await match(tx, who, { account: line.accountId, lineIds: [line.id], refs: ["entry:" + entry], note: "" })
}

export async function reconciliations(account: string | undefined, offset: number, sees: boolean, between?: { from: string; to: string }): Promise<{ rows: ReconciliationView[]; more: boolean; ignored: { id: number; on: string; amount: number; description: string; reason: string; by: string }[] }> {
  const rows = await db.reconciliation.findMany({ where: { accountId: account, ...(between ? { createdAt: { gte: new Date(between.from + "T00:00:00-03:00"), lt: new Date(addDays(between.to, 1) + "T00:00:00-03:00") } } : {}) }, orderBy: { id: "desc" }, skip: offset, take: between ? 5000 : 51, include: { account: { select: { name: true } }, items: { include: { line: true } } } })
  const refs = rows.flatMap(r => r.items.flatMap(i => i.ref ?? []))
  // What each record is worth now. A payment reversed or a deposit undone after the match shows up here.
  const now = new Map((await db.$queryRaw<{ ref: string; account: string; amount: number; description: string; restricted: boolean }[]>`SELECT m.ref, m.account, round(m.amount * 100)::float8 AS amount, m.description, m.restricted FROM (${counted}) m WHERE m.ref = ANY(${refs})`).map(m => [m.account + m.ref, m]))
  const ignored = await db.statementLine.findMany({ where: { accountId: account, ignoredAt: { not: null } }, orderBy: { id: "desc" }, take: 50 })
  return { more: !between && rows.length > 50, ignored: ignored.map(l => ({ id: l.id, on: dayOf(l.on), amount: units(l.amount), description: l.description, reason: l.ignoreReason!, by: l.ignoredBy! })), rows: rows.slice(0, between ? 5000 : 50).map(r => {
    const movements = r.items.filter(i => i.ref).map(i => { const m = now.get(r.accountId + i.ref!); return { ref: i.ref!, amount: units(i.amount), now: m?.amount ?? null, description: m ? m.restricted && !sees ? "Despesa com pessoal" : m.description : "Registro desfeito" } })
    return { id: r.id, account: r.account.name, at: r.createdAt.toISOString(), actor: r.actor, note: r.note, difference: units(r.difference), movements, broken: !r.undoneAt && movements.some(m => m.now !== m.amount), lines: r.items.flatMap(i => i.line ? { on: dayOf(i.line.on), amount: units(i.line.amount), description: i.line.description } : []),
      undone: r.undoneAt ? { by: r.undoneBy!, reason: r.undoReason!, at: r.undoneAt.toISOString() } : null }
  }) }
}
/** How much each bank account still has to match, for warnings. The drawer is checked by its count. */
export async function waiting(tx: Tx | typeof db, until: string) {
  const [lines] = await tx.$queryRaw<{ count: number; cents: number }[]>`SELECT count(*)::int AS count, round(coalesce(sum(abs(l.amount)), 0) * 100)::float8 AS cents FROM "StatementLine" l WHERE l."ignoredAt" IS NULL AND l."on" <= ${until}::date AND NOT EXISTS (SELECT FROM "ReconciliationItem" r WHERE r.active AND r."lineId" = l.id)`
  const [movements] = await tx.$queryRaw<{ count: number; cents: number }[]>`SELECT count(*)::int AS count, round(coalesce(sum(abs(m.amount)), 0) * 100)::float8 AS cents FROM (${counted}) m WHERE m.account <> 'drawer' AND m."on" <= ${until}::date
    AND NOT EXISTS (SELECT FROM "ReconciliationItem" r WHERE r.active AND r."accountId" = m.account AND r.ref = m.ref)`
  return { lines, movements }
}
export { addDays }
