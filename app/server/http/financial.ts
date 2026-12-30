import { z } from "zod"
import { accountKinds, cashClasses, dayAdjusts, frequencies, movementKinds, ownerKinds, resultLines, type MovementKind } from "../../src/financial/model.ts"
import { purchaseStates } from "../../src/financial/purchasing.ts"
import { orderTypes, sources } from "../../src/analysis.ts"
import { dimensions, reportNames, targetKinds, type Dimension, type ReportName } from "../../src/financial/reports.ts"
import { canOpenFinance, type Permission } from "../../src/permissions.ts"
import { refuseWhileCounting } from "../cash.ts"
import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { repeated } from "../once.ts"
import { check, FinanceError, record, settings, today, type Operator, type Tx } from "../financial/common.ts"
import * as bills from "../financial/bills.ts"
import { cashFlow } from "../financial/cashflow.ts"
import { cmvReport } from "../financial/cmv.ts"
import * as entries from "../financial/entries.ts"
import { reportFile, reportTable } from "../financial/exports.ts"
import { addFile, hardLimit, readFile, removeFile, storage } from "../financial/files.ts"
import * as lending from "../financial/loans.ts"
import { commissionRates, saveCommission } from "../financial/commission.ts"
import { marginReport } from "../financial/margins.ts"
import { attentionReport } from "../financial/attention.ts"
import { lossReport } from "../financial/losses.ts"
import { costItems, priceReport } from "../financial/prices.ts"
import { productDetail, productReport } from "../profit.ts"
import { balances, movementPage } from "../financial/movements.ts"
import { closeMonth, closingView, overview, reopenMonth } from "../financial/overview.ts"
import * as planning from "../financial/planning.ts"
import * as purchasing from "../financial/purchasing.ts"
import * as reconcile from "../financial/reconcile.ts"
import { inSnapshot, resultReport, statement } from "../financial/result.ts"
import * as series from "../financial/series.ts"
import * as setup from "../financial/setup.ts"
import * as suppliers from "../financial/suppliers.ts"
import { key, version } from "./common.ts"
import { InputError, operator, parse, readBounded, readJson, type Api, type RequestContext } from "./context.ts"

const day = z.iso.date().refine(d => d >= "2000-01-01" && d <= "2100-12-31"), month = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])-01$/)
const cents = z.int().min(0).max(99_999_999_999), positive = cents.min(1), signed = z.int().min(-99_999_999_999).max(99_999_999_999)
const id = z.string().regex(/^[\w-]{1,40}$/), words = (max = 240) => z.string().max(max), keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]]
/** A product of the menu, or "name:" and what an older order called it. */
const productId = z.string().min(1).max(200)
const cash = { cashMovementId: key.optional(), afterShiftId: key.optional() }, list = <T extends z.ZodType>(item: T, max = 200) => z.array(item).min(1).max(max)
const split = z.object({ categoryId: id, costCenterId: id.nullable(), cents: positive }), due = z.object({ dueOn: day, cents: positive })
const bill = z.object({ receivable: z.boolean(), description: words(160), supplierId: key.nullable(), customerId: key.nullable(), courierId: key.nullable(), party: words(120), issuedOn: day, competenceOn: day, document: words(60), invoice: words(60), notes: words(1000), estimated: z.boolean(),
  splits: list(split, 40), installments: list(due, 120) })
const rule = z.object({ frequency: z.enum(keys(frequencies)), interval: z.int().min(1).max(366), startsOn: day, endsOn: day.nullable(), count: z.int().min(1).max(600).nullable(), adjust: z.enum(keys(dayAdjusts)) })
const payment = { discount: cents, interest: cents, fine: cents, on: day, method: words(40), note: words() }
const category = z.object({ name: words(60), parentId: id.nullable(), income: z.boolean(), line: z.enum(keys(resultLines)), cashClass: z.enum(keys(cashClasses)), fixed: z.boolean(), direct: z.boolean(), operating: z.boolean(), recurring: z.boolean(), restricted: z.boolean() })
const quantity = z.string().regex(/^\d{1,9}([.,]\d{1,3})?$/)
const order = z.object({ id: key.optional(), version: version.optional(), state: z.enum(["request", "draft"]), supplierId: key.nullable(), expectedOn: day.nullable(), freightCents: cents, otherCents: cents, discountCents: cents, invoice: words(60), notes: words(1000), termDays: z.array(z.int().min(0).max(365)).max(24),
  lines: list(z.object({ ingredientId: key.nullable(), categoryId: id.nullable(), description: words(120), unit: words(30), packs: quantity, perPack: quantity, priceCents: cents }), 100) })
const supplier = z.object({ id: key.optional(), version: version.optional(), fields: z.object({ name: words(100), legalName: words(140), document: words(24), contact: words(120), phone: words(30), whatsapp: words(30), email: words(120), address: words(), termDays: z.array(z.int().min(0).max(365)).max(24), leadDays: z.int().min(0).max(365).nullable(), minimumCents: cents.nullable(), notes: words(1000), active: z.boolean() }),
  items: z.array(z.object({ ingredientId: key, reference: words(60), unit: words(30), perPack: quantity })).max(300) })
const columns = z.object({ date: z.int().min(0).max(60), description: z.int().min(0).max(60), amount: z.int().min(0).max(60).nullable(), credit: z.int().min(0).max(60).nullable(), debit: z.int().min(0).max(60).nullable(), header: z.boolean() })

class Duplicated extends Error { readonly found: unknown; constructor(found: unknown) { super("duplicated"); this.found = found } }
type Command = { needs: Permission[]; schema: z.ZodType; run: (tx: Tx, who: Operator, body: never) => Promise<unknown>; stock?: boolean }
const command = <T>(needs: Permission | Permission[], schema: z.ZodType<T>, run: (tx: Tx, who: Operator, body: T) => Promise<unknown>, stock = false): Command => ({ needs: [needs].flat(), schema, run: run as Command["run"], stock })
/** Paying in the same step needs the permission to pay, whatever recorded the bill. */
const alsoPays = (who: Operator) => check(who.access["finance.pay"], "Sua função não permite registrar pagamentos.")

/** Every change in Financeiro. All of `needs` is required, and the request ID makes repeating a request harmless. */
const commands: Record<string, Command> = {
  saveAccount: command("finance.accounts", z.object({ id: id.optional(), version: version.optional(), fields: z.object({ name: words(60), kind: z.enum(keys(accountKinds)), institution: words(80), reference: words(80), notes: words(500), inFunds: z.boolean(), openingCents: signed.nullable(), openingOn: day.nullable() }) }), setup.saveAccount),
  archiveAccount: command("finance.accounts", z.object({ id, version, archived: z.boolean() }), setup.archiveAccount),
  orderAccounts: command("finance.accounts", z.object({ ids: list(id) }), (tx, _who, b) => setup.orderAccounts(tx, b.ids)),
  transfer: command("finance.accounts", z.object({ from: id, to: id, cents: positive, on: day, note: words(), ...cash }), entries.transfer),
  adjustBalance: command("finance.accounts", z.object({ account: id, expectedCents: signed, actualCents: signed, on: day, note: words() }), async (tx, who, b) => {
    await tx.$queryRaw`SELECT id FROM "PaymentAccount" WHERE id = ${b.account} FOR UPDATE`
    const held = (await balances(b.on, tx)).get(b.account)
    check(held, "Informe o saldo inicial desta conta.")
    await entries.adjustBalance(tx, who, b, held.balance)
  }),
  owner: command("finance.owners", z.object({ kind: z.enum(keys(ownerKinds)), account: id, cents: positive, on: day, note: words(), ...cash }), entries.ownerMovement),
  reverse: command(["finance.edit"], z.object({ id: key, reason: words() }), async (tx, who, b) => {
    const row = await tx.financeEntry.findUnique({ where: { id: b.id }, include: { payment: true, credit: true, loan: true } })
    check(row, "Lançamento não encontrado.")
    check(!row.payment, "Estorne o pagamento na própria conta.")
    check(!row.loan, "Cancele o empréstimo em Empréstimos e sócios.")
    const need = ({ owner: "finance.owners", courier: "finance.personnel", transfer: "finance.accounts", adjustment: "finance.accounts" } as Record<string, Permission>)[row.kind] ?? "finance.pay"
    check(who.access[need] && (!row.restricted || who.access["finance.personnel"]), "Sua função não permite estornar este lançamento.")
    const undo = await entries.reverseEntry(tx, who, b.id, b.reason)
    if (row.credit && undo.id) await tx.supplierCredit.create({ data: { actor: who.actor, deviceId: who.deviceId, supplierId: row.credit.supplierId, amount: row.credit.amount.negated(), on: undo.on, reason: "Estorno · " + b.reason.trim(), entryId: undo.id } })
    await record(tx, who, "Lançamento estornado", row.description, b.reason.trim(), row.restricted)
  }),
  saveCategory: command("finance.accounts", z.object({ id: id.optional(), version: version.optional(), fields: category }), setup.saveCategory),
  saveCenter: command("finance.accounts", z.object({ id: id.optional(), version: version.optional(), name: words(60) }), setup.saveCenter),
  archiveItem: command("finance.accounts", z.object({ type: z.enum(["category", "center"]), id, version, archived: z.boolean() }), setup.archiveItem),
  orderItems: command("finance.accounts", z.object({ type: z.enum(["category", "center"]), ids: list(id, 400) }), (tx, _who, b) => setup.orderItems(tx, b.type, b.ids)),
  ingredientCategory: command("finance.costs", z.object({ ids: list(key, 1000), categoryId: id.nullable() }), (tx, who, b) => setup.setIngredientCategory(tx, who, b.ids, b.categoryId)),
  commission: command("finance.accounts", z.object({ basis: z.int().min(0).max(6000), delivery: z.boolean(), from: day }), saveCommission),
  settings: command("finance.budgets", z.object({ historyWeeks: z.int().min(4).max(26), low: z.int().min(0).max(80), high: z.int().min(0).max(200), closedWeekdays: z.array(z.int().min(0).max(6)).max(6), closedDays: z.array(day).max(60), marginTarget: z.int().min(1).max(95), fileMb: z.int().min(1).max(15), storageMb: z.int().min(50).max(1000), alertDays: z.int().min(1).max(60), costRise: z.int().min(1).max(200) }), setup.saveSettings),

  bill: command("finance.record", z.object({ bill, sure: z.boolean().optional(), pay: z.object({ account: id, on: day, method: words(40), ...cash }).optional() }), async (tx, who, b) => {
    const found = b.sure ? [] : await bills.duplicates(tx, b.bill)
    if (found.length) throw new Duplicated(found)
    const row = await bills.createBill(tx, who, b.bill)
    if (b.pay) { alsoPays(who); await bills.payInstallment(tx, who, { ...b.pay, installmentId: row.installments[0].id, expectedCents: b.bill.installments[0].cents, settled: b.bill.installments[0].cents, discount: 0, interest: 0, fine: 0, note: "" }) }
    return row.id
  }),
  editBill: command("finance.edit", z.object({ id: key, version, bill }), (tx, who, b) => bills.editBill(tx, who, b.id, b.version, b.bill)),
  confirmAmount: command("finance.record", z.object({ id: key, version, cents: positive, dueOn: day, invoice: words(60) }), bills.confirmAmount),
  cancelBill: command("finance.edit", z.object({ id: key, version, reason: words() }), (tx, who, b) => bills.cancelBill(tx, who, b.id, b.version, b.reason)),
  pay: command("finance.pay", z.object({ installmentId: key, expectedCents: positive, settled: positive, account: id.nullable(), credit: z.boolean().optional(), ...payment, ...cash }), bills.payInstallment),
  payMany: command("finance.pay", z.object({ ids: list(key, 100), expectedCents: positive, account: id, on: day, method: words(40) }), bills.payMany),
  reversePayment: command("finance.pay", z.object({ id: key, reason: words() }), (tx, who, b) => bills.reversePayment(tx, who, b.id, b.reason)),
  refundBill: command("finance.pay", z.object({ id: key, version, cents: positive, account: id, on: day, reason: words() }), bills.refundBill),
  reschedule: command("finance.edit", z.object({ ids: list(key, 100), dueOn: day }), (tx, who, b) => bills.reschedule(tx, who, b.ids, b.dueOn)),
  schedule: command("finance.pay", z.object({ ids: list(key, 100), on: day.nullable(), account: id.nullable() }), (tx, who, b) => bills.schedule(tx, who, b.ids, b.on, b.account)),
  series: command("finance.record", z.object({ bill, rule, competenceBack: z.int().min(0).max(3) }), series.createSeries),
  editSeries: command("finance.edit", z.object({ id: key, version, from: key.nullable(), dueOn: day.nullable(), bill, rule: rule.omit({ startsOn: true }), competenceBack: z.int().min(0).max(3) }), series.changeSeries),
  endSeries: command("finance.edit", z.object({ id: key, version, from: key.nullable() }), (tx, who, b) => series.endSeries(tx, who, b.id, b.version, b.from)),

  supplier: command("finance.suppliers", supplier, suppliers.saveSupplier, true),
  order: command("finance.purchases", order, purchasing.saveOrder),
  placeOrder: command("finance.purchases", z.object({ id: key, version, on: day }), (tx, who, b) => purchasing.placeOrder(tx, who, b.id, b.version, b.on), true),
  receive: command("finance.purchases", z.object({ orderId: key, receivedOn: day, invoice: words(60), note: words(), lines: list(z.object({ lineId: key, quantity, refused: quantity, reason: words(), expiresOn: day.optional() }), 100),
    bill: z.discriminatedUnion("mode", [z.object({ mode: z.literal("create"), installments: list(due, 60).optional() }), z.object({ mode: z.literal("link"), billId: key }), z.object({ mode: z.literal("none") })]) }), purchasing.receiveGoods, true),
  closeOrder: command("finance.purchases", z.object({ id: key, version, reason: words() }), (tx, who, b) => purchasing.closeOrder(tx, who, b.id, b.version, b.reason), true),
  returnGoods: command("finance.purchases", z.object({ purchaseId: key, quantity, on: day, reason: words() }), purchasing.returnGoods, true),
  cashCredit: command(["finance.purchases", "finance.pay"], z.object({ supplierId: key, cents: positive, account: id, on: day, note: words() }), purchasing.cashCredit),
  addCredit: command("finance.purchases", z.object({ supplierId: key, cents: positive, on: day, reason: words() }), purchasing.addCredit),
  billLoose: command("finance.purchases", z.object({ purchaseId: key, invoice: words(60), installments: list(due, 60).nullable() }), purchasing.billLoose),

  loan: command("finance.loans", z.object({ name: words(100), lender: words(100), principal: positive, startedOn: day, account: id.nullable(), notes: words(1000), installments: list(z.object({ dueOn: day, principal: cents, interest: cents }), 480) }), lending.createLoan),
  cancelLoan: command("finance.loans", z.object({ id: key, reason: words() }), (tx, who, b) => lending.cancelLoan(tx, who, b.id, b.reason)),
  payCourier: command(["finance.pay", "finance.personnel"], z.object({ courierId: key, cents: positive, expectedCents: positive, account: id, on: day, note: words(), ...cash }), lending.payCourier),

  match: command("finance.reconcile", z.object({ account: id, lineIds: z.array(key).max(200), refs: list(z.string().regex(/^[a-zA-Z]+:\d+$/), 300), note: words() }), reconcile.match),
  matchMany: command("finance.reconcile", z.object({ account: id, pairs: list(z.object({ lineIds: list(key, 50), refs: list(z.string().regex(/^[a-zA-Z]+:\d+$/), 50) }), 300) }), (tx, who, b) => reconcile.matchMany(tx, who, b.account, b.pairs)),
  unmatch: command("finance.reconcile", z.object({ id: key, reason: words() }), (tx, who, b) => reconcile.unmatch(tx, who, b.id, b.reason)),
  ignoreLine: command("finance.reconcile", z.object({ id: key, reason: words().nullable() }), (tx, who, b) => reconcile.ignoreLine(tx, who, b.id, b.reason)),
  recordLine: command(["finance.reconcile", "finance.pay"], z.object({ id: key, as: z.discriminatedUnion("type", [z.object({ type: z.literal("bill"), description: words(160), supplierId: key.nullable(), party: words(120), categoryId: id, costCenterId: id.nullable() }), z.object({ type: z.literal("transfer"), account: id })]) }), reconcile.recordLine),

  targets: command("finance.budgets", z.object({ month, rows: list(z.object({ kind: z.enum(keys(targetKinds)), ref: words(40), cents: cents.nullable() })) }), (tx, who, b) => planning.saveTargets(tx, who, b.month, b.rows)),
  copyTargets: command("finance.budgets", z.object({ from: month, to: month }), (tx, who, b) => planning.copyTargets(tx, who, b.from, b.to)),
  closeMonth: command("finance.close", z.object({ month, notes: words(1000), expectedCents: signed }), closeMonth),
  reopenMonth: command("finance.reopen", z.object({ month, reason: words() }), (tx, who, b) => reopenMonth(tx, who, b.month, b.reason)),
}
const envelope = z.looseObject({ action: z.string().refine(a => Object.hasOwn(commands, a)), requestId: z.uuid() })

const page = { offset: z.string().regex(/^\d{1,6}$/).transform(Number).optional() }
const span = (from: string, to: string) => from <= to && Date.parse(to) - Date.parse(from) <= 1100 * 86_400_000
const period = z.object({ from: day, to: day }), ranged = period.refine(p => span(p.from, p.to))
const range = "Escolha um período de até três anos, em ordem."

export function registerFinancial(app: Api) {
  /** Whoever counts a drawer blind gets no figure that could tell what it should hold. */
  const reader = async (c: RequestContext, needs: Permission | Permission[]) => {
    const { staff, access, actor, deviceId } = operator(c, needs, true)
    await refuseWhileCounting(staff, "9999-12-31")
    return { staff, access, actor, deviceId } satisfies Operator
  }
  const any = (c: RequestContext) => operator(c, ["finance.view", "finance.balances", "finance.accounts", "finance.record", "finance.edit", "finance.pay", "finance.suppliers", "finance.purchases", "finance.costs", "finance.personnel", "finance.results", "finance.reconcile", "finance.budgets", "finance.loans", "finance.owners", "finance.close", "finance.reopen", "finance.export", "finance.audit"], true)

  app.post("/api/financial", async c => {
    const { staff, access, actor, deviceId } = any(c), who: Operator = { staff, access, actor, deviceId }
    const input = await readJson(c), { action, requestId } = parse(envelope, input), { needs, schema, run, stock } = commands[action]
    if (!needs.every(p => access[p])) throw new InputError("Sua função não permite esta operação.", 403)
    const body = parse(schema, input, "Confira os campos e os valores.")
    try {
      const result = await db.$transaction(async tx => await repeated(tx, requestId, who, { action, body }) ? undefined : run(tx, who, body as never), { timeout: 30_000 })
      if (stock) ordersChanged()
      return c.json({ ok: true, ...(typeof result === "number" || typeof result === "string" ? { id: result } : {}) })
    } catch (error) {
      if (error instanceof Duplicated) return c.json({ ok: false, duplicates: error.found })
      throw error
    }
  })

  app.get("/api/financial/lists", async c => { any(c); return c.json(await setup.lists(operatorOf(c))) })
  app.get("/api/financial/overview", async c => { const who = await reader(c, "finance.view"); await series.extendAll(); return c.json(await overview(who)) })
  app.get("/api/financial/accounts", async c => { await reader(c, "finance.balances"); return c.json(await setup.accountsView()) })
  app.get("/api/financial/movements", async c => {
    const who = await reader(c, "finance.balances"), q = parse(z.object({ account: id.optional(), from: day.optional(), to: day.optional(), kind: z.enum(keys(movementKinds)).optional(), search: words(80).optional(), pending: z.literal("1").optional(), ...page }), c.req.query())
    return c.json(await movementPage({ ...q, kind: q.kind as MovementKind | undefined, pending: !!q.pending }, who.access["finance.personnel"], 100, q.offset))
  })
  app.get("/api/financial/bills", async c => {
    const who = await reader(c, "finance.view"); await series.extendAll()
    const q = parse(z.object({ side: z.enum(["pay", "receive"]), view: z.enum(bills.billViews).default("open"), search: words(80).optional(), supplier: z.string().transform(Number).pipe(key).optional(), category: id.optional(), center: id.optional(), account: id.optional(), from: day.optional(), to: day.optional(), sort: z.enum(["due", "amount"]).optional(), personnel: z.literal("1").optional(), limit: z.literal("500").optional(), ...page }), c.req.query())
    return c.json(await bills.installmentPage({ ...q, receivable: q.side === "receive", personnel: !!q.personnel }, who.access["finance.personnel"], q.limit ? 500 : 100, q.offset))
  })
  const number = (c: RequestContext) => parse(z.object({ id: z.string().regex(/^\d{1,10}$/).transform(Number).pipe(key) }), c.req.param()).id
  const found = <T>(c: RequestContext, value: T | null) => value === null ? c.json({ error: "Registro não encontrado." }, 404) : c.json(value)
  app.get("/api/financial/bills/:id", async c => found(c, await bills.billView(await reader(c, "finance.view"), number(c))))
  app.get("/api/financial/series", async c => c.json(await series.seriesList(await reader(c, "finance.view"))))
  app.get("/api/financial/suppliers", async c => c.json(await suppliers.supplierRows((await reader(c, ["finance.suppliers", "finance.purchases"])).access["finance.personnel"])))
  app.get("/api/financial/suppliers/:id", async c => found(c, await suppliers.supplierView(number(c), (await reader(c, ["finance.suppliers", "finance.purchases"])).access["finance.personnel"])))
  app.get("/api/financial/prices", async c => { await reader(c, ["finance.suppliers", "finance.purchases"]); return c.json(await suppliers.comparePrices()) })
  app.get("/api/financial/orders", async c => {
    await reader(c, "finance.purchases")
    const q = parse(z.object({ state: z.enum(keys(purchaseStates)).default("ordered"), ...page }), c.req.query())
    return c.json(await purchasing.purchasesView(q.state, q.offset ?? 0))
  })
  app.get("/api/financial/orders/:id", async c => { await reader(c, "finance.purchases"); return found(c, await purchasing.orderView(number(c))) })
  // What may be ordered: names and units, without balances or costs.
  app.get("/api/financial/ingredients", async c => { await reader(c, ["finance.purchases", "finance.suppliers", "finance.costs"]); return c.json(await db.ingredient.findMany({ where: { mergedIntoId: null, archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, unit: true, tracked: true, categoryId: true } })) })
  app.get("/api/financial/loans", async c => { await reader(c, "finance.loans"); return c.json(await lending.loans()) })
  app.get("/api/financial/loan-files", async c => {
    await reader(c, "finance.loans")
    const files: Record<number, unknown[]> = {}
    for (const f of await db.financeFile.findMany({ where: { loanId: { not: null }, removedAt: null }, omit: { data: true }, orderBy: { createdAt: "asc" } }))
      (files[f.loanId!] ??= []).push({ id: f.id, name: f.name, type: f.type, size: f.size, at: f.createdAt.toISOString(), actor: f.actor })
    return c.json(files)
  })
  app.get("/api/financial/owners", async c => { await reader(c, "finance.owners"); const { from, to } = parse(ranged, c.req.query(), range); return c.json(await lending.ownerSummary(from, to)) })
  app.get("/api/financial/couriers", async c => { await reader(c, "finance.personnel"); return c.json(await lending.courierDebts()) })
  app.get("/api/financial/reconcile", async c => { const who = await reader(c, "finance.reconcile"); return c.json(await reconcile.reconcileView(parse(z.object({ account: id }), c.req.query()).account, who)) })
  app.get("/api/financial/reconciliations", async c => { const who = await reader(c, "finance.reconcile"), q = parse(z.object({ account: id.optional(), ...page }), c.req.query()); return c.json(await reconcile.reconciliations(q.account, q.offset ?? 0, who.access["finance.personnel"])) })
  // The file is the body. Without save it only shows what would be read.
  app.post("/api/financial/statement", async c => {
    const who = await reader(c, "finance.reconcile"), q = parse(z.object({ account: id, name: words(200), map: z.string().max(400).optional(), save: z.literal("1").optional() }), c.req.query())
    let map = null
    if (q.map) { try { map = parse(columns, JSON.parse(q.map), "Confira as colunas.") } catch { throw new InputError("Confira as colunas.") } }
    const bytes = await readBounded(c.req.raw.body, 5_000_000, "Use um extrato de até 5 MB.")
    return c.json(q.save ? { count: await reconcile.importStatement(who, q.account, q.name, bytes, map) } : await reconcile.previewStatement(q.account, bytes, map))
  })
  app.get("/api/financial/flow", async c => {
    const who = await reader(c, "finance.view"), q = parse(z.object({ ...period.shape, account: id.optional(), category: id.optional(), center: id.optional(), forecast: z.literal("1").optional() }).refine(p => span(p.from, p.to)), c.req.query(), range)
    if (!who.access["finance.balances"]) throw new InputError("Sua função não permite ver saldos.", 403)
    await series.extendAll()
    return c.json(await inSnapshot(async tx => {
      const { historyWeeks } = await settings(tx), now = today(), base = q.forecast ? (await statement(new Date(Date.parse(now) - historyWeeks * 7 * 86_400_000).toISOString().slice(0, 10), now, who.access, null, tx)).totals : null
      return cashFlow(q.from, q.to, { ...q, forecast: !!q.forecast, variableRate: base && base.net > 0 ? (base.cmv + base.variable) / base.net : null }, tx, who.access["finance.personnel"])
    }))
  })
  const compared = z.object({ ...period.shape, compareFrom: day.optional(), compareTo: day.optional(), center: id.optional(), by: z.enum(keys(dimensions)).optional() }).refine(p => span(p.from, p.to) && (p.compareFrom && p.compareTo ? span(p.compareFrom, p.compareTo) : p.compareFrom === p.compareTo))
  app.get("/api/financial/result", async c => {
    const who = await reader(c, "finance.results"), q = parse(compared, c.req.query(), range)
    return c.json(await resultReport(q.from, q.to, q.compareFrom ? { from: q.compareFrom, to: q.compareTo! } : null, who.access, q.center ?? null))
  })
  app.get("/api/financial/cmv", async c => { const who = await reader(c, "finance.costs"), { from, to } = parse(ranged, c.req.query(), range); return c.json(await inSnapshot(tx => cmvReport(from, to, who.access, tx))) })
  app.get("/api/financial/margins", async c => {
    await reader(c, "finance.results")
    const q = parse(compared, c.req.query(), range)
    return c.json(await inSnapshot(tx => marginReport(q.from, q.to, q.compareFrom ? { from: q.compareFrom, to: q.compareTo! } : null, (q.by ?? "source") as Dimension, tx)))
  })
  // What each product left, what it costs and what to look at. Costs and results together, so both permissions are needed.
  const priced = async (c: RequestContext) => {
    const who = await reader(c, "finance.costs")
    if (!who.access["finance.results"]) throw new InputError("Sua função não permite ver resultados.", 403)
    return who
  }
  const before = (q: z.infer<typeof compared>) => q.compareFrom ? { from: q.compareFrom, to: q.compareTo! } : null
  app.get("/api/financial/products", async c => { await priced(c); const q = parse(compared, c.req.query(), range); return c.json(await productReport(q.from, q.to, before(q))) })
  app.get("/api/financial/product", async c => {
    await priced(c)
    const { id } = parse(z.object({ id: productId }), c.req.query()), q = parse(compared, c.req.query(), range)
    return found(c, await productDetail(id, q, before(q)))
  })
  app.get("/api/financial/attention", async c => { await priced(c); return c.json(await inSnapshot(attentionReport)) })
  app.get("/api/financial/commission", async c => { await reader(c, ["finance.results", "finance.accounts"]); return c.json(await commissionRates()) })
  app.get("/api/financial/costs", async c => { await reader(c, "finance.costs"); return c.json((await inSnapshot(costItems)).stock) })
  app.get("/api/financial/purchase-prices", async c => { await reader(c, "finance.costs"); const { from, to } = parse(ranged, c.req.query(), range); return c.json(await inSnapshot(tx => priceReport(tx, from, to))) })
  app.get("/api/financial/losses", async c => {
    await reader(c, "finance.costs")
    const q = parse(compared, c.req.query(), range), old = before(q)
    if (!old) throw new InputError("Escolha o período de comparação.")
    return c.json(await inSnapshot(tx => lossReport(tx, q.from, q.to, old)))
  })
  app.get("/api/financial/breakeven", async c => { const who = await reader(c, "finance.results"), { from, to } = parse(ranged, c.req.query(), range); return c.json(await inSnapshot(tx => planning.breakEvenBase(from, to, who.access, tx))) })
  app.get("/api/financial/budget", async c => {
    const who = await reader(c, "finance.budgets"), q = parse(z.object({ month }), c.req.query())
    return c.json(await inSnapshot(tx => planning.budget(q.month, who.access, tx)))
  })
  app.get("/api/financial/forecast", async c => {
    const who = await reader(c, "finance.results"), q = parse(z.object({ until: day }), c.req.query())
    if (!who.access["finance.balances"]) throw new InputError("Sua função não permite ver saldos.", 403)
    if (q.until <= today() || !span(today(), q.until)) throw new InputError("Escolha uma data futura.")
    await series.extendAll()
    return c.json(await inSnapshot(tx => planning.forecastReport(q.until, who.access, tx)))
  })
  app.get("/api/financial/closing", async c => { const who = await reader(c, ["finance.close", "finance.reopen"]), q = parse(z.object({ month }), c.req.query()); return c.json(await closingView(q.month, who)) })
  app.get("/api/financial/events", async c => {
    const who = await reader(c, "finance.audit"), q = parse(z.object({ before: z.string().transform(Number).pipe(key).optional(), search: words(80).optional() }), c.req.query())
    const rows = await db.financeEvent.findMany({ where: { id: q.before ? { lt: q.before } : undefined, ...(who.access["finance.personnel"] ? {} : { restricted: false }), ...(q.search ? { OR: ["action", "target", "detail", "actor"].map(field => ({ [field]: { contains: q.search, mode: "insensitive" } })) } : {}) }, orderBy: { id: "desc" }, take: 51 })
    return c.json({ more: rows.length > 50, rows: rows.slice(0, 50).map(({ createdAt, restricted: _r, deviceId: _d, ...r }) => ({ ...r, at: createdAt.toISOString() })) })
  })
  app.get("/api/financial/report", async c => {
    const who = await reader(c, "finance.export"), q = parse(z.object({ ...period.shape, name: z.enum(keys(reportNames)), by: z.enum(keys(dimensions)).optional(), account: id.optional(), format: z.enum(["json", "csv", "xlsx"]), source: z.enum(sources).optional(), type: z.enum(orderTypes).optional(), category: words(80).optional(), product: productId.optional(), compareFrom: day.optional(), compareTo: day.optional() })
      .refine(p => span(p.from, p.to) && (p.compareFrom && p.compareTo ? span(p.compareFrom, p.compareTo) : p.compareFrom === p.compareTo)), c.req.query(), range)
    const table = await reportTable(q.name as ReportName, q.from, q.to, who, q.by as Dimension | undefined, q.account, { source: q.source, type: q.type, category: q.category, product: q.product, ...(q.compareFrom ? { compare: { from: q.compareFrom, to: q.compareTo! } } : {}) })
    if (q.format === "json") return c.json({ ...table, rows: table.rows.slice(0, 2000) })
    await db.$transaction(tx => record(tx, who, "Relatório exportado", table.title, `${q.from} a ${q.to} · ${q.format.toUpperCase()}`))
    return c.body(new Uint8Array(await reportFile(table, q.format)), 200, { "content-type": q.format === "csv" ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
  })

  app.get("/api/financial/storage", async c => { any(c); const used = await storage(), limits = await settings(); return c.json({ count: used._count, bytes: used._sum.size ?? 0, limitMb: limits.storageMb, fileMb: limits.fileMb }) })
  app.post("/api/financial/files", async c => {
    const who = await reader(c, ["finance.record", "finance.pay", "finance.purchases", "finance.loans"]), number = z.string().transform(Number).pipe(key).optional()
    const { name, ...target } = parse(z.object({ name: words(200), billId: number, orderId: number, loanId: number }).refine(q => [q.billId, q.orderId, q.loanId].filter(Boolean).length === 1), c.req.query())
    return c.json({ id: await addFile(who, target, name, await readBounded(c.req.raw.body, hardLimit, "Use um arquivo de até 15 MB.")) })
  })
  const fileId = (c: RequestContext) => parse(z.object({ id: z.uuid() }), c.req.param()).id
  app.get("/api/financial/files/:id", async c => {
    const file = await readFile(await reader(c, ["finance.view", "finance.record", "finance.purchases", "finance.loans"]), fileId(c))
    // Always a download, never a page of this address.
    return file ? c.body(new Uint8Array(file.data), 200, { "content-type": file.type, "content-disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(file.name), "content-security-policy": "sandbox; default-src 'none'" }) : c.json({ error: "Arquivo não encontrado." }, 404)
  })
  app.delete("/api/financial/files/:id", async c => { await removeFile(await reader(c, "finance.edit"), fileId(c)); return c.json({ ok: true }) })
}
function operatorOf(c: RequestContext): Operator {
  const { staff, access, device } = c.var
  return { staff: staff!, access: access!, actor: staff!.login, deviceId: device.id }
}
export { canOpenFinance, FinanceError }
