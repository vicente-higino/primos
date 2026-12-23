import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { isolated } from "./operations.ts"
import { finance, lineOf, today } from "./financial-tools.ts"
import { db } from "../server/db.ts"
import { extendAll } from "../server/financial/series.ts"
import type { AccountsView, MovementPage, SeriesView } from "../src/financial/model.ts"
import type { BudgetView, CashFlow, ClosingView, LoanView, ReconcileView } from "../src/financial/reports.ts"
import { addMonths, monthStart } from "../src/financial/model.ts"
import { addDays } from "../src/payments.ts"

test("accounts, bills, recurrence, reconciliation and closing", { skip: !isolated }, async t => {
  const f = await finance(), { run, refused, send, get, balance, bill, view, pay, list, result, input, cash, place, due, shift } = f
  try {
    const bank = await f.account("Banco Teste", 100_000), safe = await f.account("Cofre", 0, "safe")
    await t.test("transfers move money and are never income or expense", async () => {
      const before = await result()
      await run("transfer", { from: bank, to: safe, cents: 25_050, on: today, note: "" })
      assert.deepEqual([await balance(bank), await balance(safe)], [74_950, 25_050])
      const once = randomUUID(), body = { from: safe, to: bank, cents: 5_000, on: today, note: "" }
      const replies = await Promise.all([1, 2, 3].map(() => send("transfer", body, f.boss, once)))
      assert.deepEqual(replies.map(r => r.status), [200, 200, 200])
      assert.equal(await balance(safe), 20_050)
      assert.equal((await send("transfer", { ...body, cents: 1 }, f.boss, once)).status, 409)
      const after = await result()
      assert.deepEqual(after.totals, before.totals)
      const flow = await get<CashFlow>(`flow?from=${today}&to=${today}`)
      assert.equal(flow.groups.some(g => g.key === "transfer"), false)
      const own = await get<CashFlow>(`flow?from=${today}&to=${today}&account=${bank}`)
      assert.deepEqual([own.groups.find(g => g.key === "transfer")!.out, own.closing], [25_050, 79_950])
      await refused("transfer", { ...body, on: addDays(today, 1) }, /agende/)
      await refused("transfer", { ...body, on: addDays(today, -1) }, /começou em/)
      await refused("transfer", { ...body, to: safe }, /diferentes/)
    })
    await t.test("the drawer follows the shift, and a bill paid from it counts once", async () => {
      assert.equal(await balance("drawer"), 10_000)
      const order = await place(), total = due(order)
      await cash({ action: "pay", orderId: order.id, method: "cash", tendered: "1000", expectedDueCents: total })
      assert.equal(await balance("drawer"), 10_000 + total)
      const id = await bill(3_000, "limpeza")
      await pay(id, "drawer")
      const drawer = await shift()
      assert.equal(Math.round(drawer.expected! * 100), 7_000 + total)
      assert.equal(await balance("drawer"), 7_000 + total)
      assert.equal(lineOf((await result()).rows, "limpeza"), -3_000)
      // A sangria first, classified afterwards.
      await cash({ action: "move", kind: "withdrawal", amount: "20,00", reason: "Gás", correctionCount: drawer.correctionCount })
      const loose = (await get<AccountsView>("accounts")).loose
      assert.deepEqual(loose.map(l => l.amount), [-2_000])
      const gas = await bill(2_000, "gas")
      const row = (await view(gas)).installments[0]
      await refused("pay", { installmentId: row.id, expectedCents: 2_000, settled: 1_000, discount: 0, interest: 0, fine: 0, account: "drawer", on: today, method: "", note: "", cashMovementId: loose[0].id }, /igual ao da movimentação/)
      await pay(gas, "drawer", { cashMovementId: loose[0].id })
      assert.equal(await balance("drawer"), 5_000 + total)
      assert.equal((await get<AccountsView>("accounts")).loose.length, 0)
      await refused("transfer", { from: "drawer", to: safe, cents: 9_999_999, on: today, note: "" }, /Dinheiro insuficiente/)
      // Closed one real short, then most of it goes to the safe before the next shift.
      const now = await shift(), counted = Math.round(now.expected! * 100) - 100
      await cash({ action: "close", counted: (counted / 100).toFixed(2), paymentCount: now.receipts.length, correctionCount: now.correctionCount })
      assert.equal(await balance("drawer"), counted)
      assert.equal(lineOf((await result()).rows, "diferencas-caixa"), -100)
      const kept = await balance(safe)
      await run("transfer", { from: "drawer", to: safe, cents: counted - 5_000, on: today, note: "" })
      await cash({ action: "open", opening: "45" })
      const view1 = await get<AccountsView>("accounts")
      assert.deepEqual([view1.gaps.map(g => g.amount), await balance("drawer"), await balance(safe)], [[-500], 4_500, kept! + counted - 5_000])
      // The missing R$ 5,00 is explained later, on the shift it belongs to.
      await run("transfer", { from: "drawer", to: safe, cents: 500, on: today, note: "", afterShiftId: view1.gaps[0].after! })
      const settled = await get<AccountsView>("accounts")
      assert.deepEqual([settled.gaps.length, settled.accounts.find(a => a.id === "drawer")!.balance], [0, 4_500])
    })
    await t.test("partial payments, interest, discounts and reversals keep the balance exact", async () => {
      const start = (await balance(bank))!, id = await bill(10_001, "energia", { installments: [{ dueOn: today, cents: 5_001 }, { dueOn: addDays(today, 30), cents: 5_000 }] })
      const [first] = (await view(id)).installments, part = { installmentId: first.id, discount: 0, interest: 0, fine: 0, account: bank, on: today, method: "Pix", note: "" }
      await refused("pay", { ...part, expectedCents: 5_001, settled: 5_002 }, /passa do saldo/)
      const race = await Promise.all([1, 2].map(() => send("pay", { ...part, expectedCents: 5_001, settled: 3_000 })))
      assert.deepEqual(race.map(r => r.status).sort(), [200, 409])
      await run("pay", { ...part, expectedCents: 2_001, settled: 2_001, discount: 101, interest: 50, fine: 25 })
      assert.equal(await balance(bank), start - 3_000 - 1_975)
      let row = await view(id)
      assert.deepEqual([row.settled, row.installments[0].state, row.installments[1].state], [5_001, "paid", "pending"])
      const rows = (await result()).rows
      assert.deepEqual([lineOf(rows, "energia"), lineOf(rows, "juros-pagos"), lineOf(rows, "multas-pagas"), lineOf(rows, "descontos-obtidos")], [-10_001, -50, -25, 101])
      await refused("cancelBill", { id, version: row.version, reason: "x" }, /Estorne os pagamentos/)
      await run("reversePayment", { id: row.installments[0].payments[1].id, reason: "Conta errada" })
      await refused("reversePayment", { id: row.installments[0].payments[1].id, reason: "De novo" }, /já estornado/)
      assert.equal(await balance(bank), start - 3_000)
      row = await view(id)
      assert.deepEqual([row.settled, row.installments[0].payments.length, lineOf((await result()).rows, "juros-pagos")], [3_000, 3, 0])
      // A discount alone needs no account.
      await run("pay", { ...part, account: null, expectedCents: 2_001, settled: 2_001, discount: 2_001 })
      assert.equal(await balance(bank), start - 3_000)
      await run("pay", { ...part, installmentId: row.installments[1].id, expectedCents: 5_000, settled: 5_000 })
      await refused("refundBill", { id, version: (await view(id)).version, cents: 99_999, account: bank, on: today, reason: "x" }, /passa do valor pago/)
      await run("refundBill", { id, version: (await view(id)).version, cents: 1_000, account: bank, on: today, reason: "Cobrança a mais" })
      assert.deepEqual([await balance(bank), lineOf((await result()).rows, "energia")], [start - 7_000, -9_001])
    })
    await t.test("duplicates warn and do not block", async () => {
      const body = { bill: input(7_777, "internet", { invoice: "NF 10", party: "Rede Teste" }) }
      const first = await send("bill", body)
      assert.equal(first.data.ok, true)
      const again = await send("bill", body)
      assert.deepEqual([again.data.ok, again.data.duplicates!.length], [false, 1])
      assert.equal((await send("bill", { ...body, sure: true })).data.ok, true)
      assert.equal(await db.bill.count({ where: { invoice: "NF 10" } }), 2)
    })
    await t.test("one bill, several categories, exact parts, and history that renames do not touch", async () => {
      await refused("bill", { bill: input(1_000, "agua", { installments: [{ dueOn: today, cents: 999 }] }), sure: true }, /não somam/)
      const id = await run("bill", { sure: true, bill: input(0, "agua", { splits: [{ categoryId: "agua", costCenterId: "cozinha", cents: 333 }, { categoryId: "marketing", costCenterId: "salao", cents: 667 }], installments: [{ dueOn: today, cents: 1_000 }] }) })
      const category = await db.financeCategory.findUniqueOrThrow({ where: { id: "marketing" } })
      const { position: _p, archivedAt: _a, version, id: _id, automatic: _x, ...fields } = category
      await run("saveCategory", { id: "marketing", version, fields: { ...fields, name: "Divulgação", line: "variable" } })
      const rows = await result(), split = (await view(id)).splits[1]
      assert.deepEqual([split.category, split.line, lineOf(rows.rows, "marketing")], ["Marketing", "fixed", -667])
      assert.ok(rows.rows.find(r => r.key === "fixed")!.children!.some(c => c.label === "Divulgação"))
      const kitchen = (await get<{ current: typeof rows }>(`result?from=${today}&to=${today}&center=cozinha`)).current
      assert.equal(kitchen.totals.result, -333)
      await run("archiveItem", { type: "category", id: "marketing", version: version + 1, archived: true })
      assert.equal(lineOf((await result()).rows, "marketing"), -667)
      await refused("bill", { bill: input(100, "marketing"), sure: true }, /categoria em uso/)
      await refused("bill", { bill: input(100, "estoque"), sure: true }, /preenchida pelo próprio Primos/)
    })
    await t.test("recurring bills are written once and edits never reach paid ones", async () => {
      const id = await run("series", { bill: input(50_000, "aluguel", { description: "Aluguel do salão" }), rule: { frequency: "month", interval: 1, startsOn: today, endsOn: null, count: null, adjust: "none" }, competenceBack: 0 })
      const count = () => db.bill.count({ where: { seriesId: id } }), before = await count()
      assert.ok(before >= 13, String(before))
      await Promise.all([extendAll(true), extendAll(true)])
      assert.equal(await count(), before)
      const [one, two, three] = await db.bill.findMany({ where: { seriesId: id }, orderBy: { occurrence: "asc" } })
      await pay(one.id, bank)
      // Only this occurrence.
      const second = await view(two.id)
      await run("editBill", { id: two.id, version: second.version, bill: { ...input(55_000, "aluguel", { description: "Aluguel com reforma" }), competenceOn: second.competenceOn, installments: [{ dueOn: second.installments[0].dueOn, cents: 55_000 }] } })
      // This and the next ones.
      const series = (await get<SeriesView[]>("series")).find(s => s.id === id)!
      await run("editSeries", { id, version: series.version, from: 3, bill: input(60_000, "aluguel", { description: "Aluguel novo" }), rule: series.rule, dueOn: null, competenceBack: 0 })
      const rows = await db.bill.findMany({ where: { seriesId: id }, orderBy: { occurrence: "asc" } })
      assert.deepEqual(rows.slice(0, 4).map(r => r.total.toNumber()), [500, 550, 600, 600])
      assert.deepEqual([rows.length, rows.some(r => r.id === three.id)], [before, false])
      await refused("editSeries", { id, version: series.version, from: 4, dueOn: null, bill: input(1), rule: series.rule, competenceBack: 0 }, /mudou/)
      await run("endSeries", { id, version: series.version + 1, from: null })
      assert.equal(await db.bill.count({ where: { seriesId: id, total: 600 } }), 0)
      assert.equal(await db.bill.count({ where: { seriesId: id } }), 2)
      await extendAll(true)
      assert.equal(await count(), 2)
    })
    await t.test("scheduled is not paid, and several can be paid together", async () => {
      const ids = [await bill(1_100, "software"), await bill(2_200, "software")], rows = await Promise.all(ids.map(async id => (await view(id)).installments[0].id)), start = (await balance(bank))!
      await run("schedule", { ids: rows, on: addDays(today, 3), account: bank })
      assert.equal(await balance(bank), start)
      assert.equal((await list("side=pay&view=scheduled")).rows.length, 2)
      await run("reschedule", { ids: rows, dueOn: addDays(today, 5) })
      await refused("payMany", { ids: rows, expectedCents: 3_301, account: bank, on: today, method: "" }, /valores mudaram/)
      assert.equal(await balance(bank), start)
      await run("payMany", { ids: rows, expectedCents: 3_300, account: bank, on: today, method: "" })
      assert.deepEqual([await balance(bank), (await list("side=pay&view=scheduled")).rows.length], [start - 3_300, 0])
    })
    await t.test("receivables outside the Caixa are income once", async () => {
      const id = await bill(12_000, "outras-receitas", { receivable: true, description: "Aluguel de mesas" }), income = lineOf((await result()).rows, "outras-receitas"), start = (await balance(bank))!
      await pay(id, bank)
      assert.deepEqual([lineOf((await result()).rows, "outras-receitas"), income, await balance(bank)], [12_000, 12_000, start + 12_000])
      await refused("bill", { bill: input(100, "aluguel", { receivable: true }), sure: true }, /categoria de receita/)
    })
    await t.test("loans and owners never touch the operating result", async () => {
      const before = (await result()).totals, start = (await balance(bank))!
      await refused("loan", { name: "x", lender: "y", principal: 100, startedOn: today, account: bank, notes: "", installments: [{ dueOn: today, principal: 99, interest: 1 }] }, /não soma/)
      const id = await run("loan", { name: "Capital de giro", lender: "Banco Teste", principal: 100_000, startedOn: today, account: bank, notes: "", installments: [{ dueOn: today, principal: 50_000, interest: 2_000 }, { dueOn: addMonths(today, 1), principal: 50_000, interest: 1_000 }] })
      assert.equal(await balance(bank), start + 100_000)
      const [first] = (await get<LoanView[]>("loans")).find(l => l.id === id)!.installments
      await pay(first.billId, bank)
      const loan = (await get<LoanView[]>("loans")).find(l => l.id === id)!
      assert.deepEqual([loan.balance, await balance(bank)], [50_000, start + 48_000])
      await run("owner", { kind: "contribution", account: bank, cents: 30_000, on: today, note: "" })
      await run("owner", { kind: "withdrawal", account: bank, cents: 10_000, on: today, note: "" })
      const after = await result()
      assert.deepEqual([after.totals.gross, after.totals.operating, after.totals.result], [before.gross, before.operating, before.result - 2_000])
      assert.deepEqual(["aportes", "retiradas", "emprestimos", "emprestimos-recebidos"].map(k => lineOf(after.outside, k)), [30_000, -10_000, -50_000, 100_000])
      const equipment = await run("loan", { name: "Forno", lender: "Loja", principal: 20_000, startedOn: today, account: null, notes: "", installments: [{ dueOn: addMonths(today, 1), principal: 20_000, interest: 0 }] })
      assert.equal(await balance(bank), start + 68_000)
      assert.equal((await get<LoanView[]>("loans")).find(l => l.id === equipment)!.financing, true)
    })
    await t.test("undoing what a sangria was called returns no cash, and it can be called something else", async () => {
      const s = await shift(), start = (await balance("drawer"))!, safeStart = (await balance(safe))!
      await cash({ action: "move", shiftId: s.id, kind: "withdrawal", amount: "10,00", reason: "Sem nota", correctionCount: s.correctionCount })
      const loose = async () => (await get<AccountsView>("accounts")).loose, [l] = await loose()
      await run("transfer", { from: "drawer", to: safe, cents: 1_000, on: today, note: "", cashMovementId: l.id })
      assert.deepEqual([await balance("drawer"), await balance(safe), (await loose()).length], [start - 1_000, safeStart + 1_000, 0])
      const entry = await db.financeEntry.findFirstOrThrow({ where: { cashMovementId: l.id } })
      await run("reverse", { id: entry.id, reason: "Foi despesa" })
      assert.deepEqual([await balance("drawer"), await balance(safe), (await loose()).map(x => x.id), await db.cashMovement.count({ where: { shiftId: s.id } })], [start - 1_000, safeStart, [l.id], 1])
      const id = await bill(1_000, "gas")
      await pay(id, "drawer", { cashMovementId: l.id })
      await run("reversePayment", { id: (await view(id)).installments[0].payments[0].id, reason: "Era outra conta" })
      assert.deepEqual([(await view(id)).settled, await balance("drawer"), (await loose()).length], [0, start - 1_000, 1])
      await run("owner", { kind: "withdrawal", account: "drawer", cents: 1_000, on: today, note: "", cashMovementId: l.id })
      assert.deepEqual([await balance("drawer"), (await loose()).length], [start - 1_000, 0])
    })
    await t.test("a recurrence on day 31 stays on day 31 whichever occurrence is changed", async () => {
      const rule = { frequency: "month", interval: 1, endsOn: null, count: null, adjust: "none" }, startsOn = "2027-01-31"
      const id = await run("series", { bill: input(1_000, "seguros"), rule: { ...rule, startsOn }, competenceBack: 1 }), days = async () => (await db.billInstallment.findMany({ where: { bill: { seriesId: id } }, orderBy: { dueOn: "asc" } })).map(i => i.dueOn.toISOString().slice(0, 10))
      const before = await days(), of = async () => (await get<SeriesView[]>("series")).find(s => s.id === id)!
      assert.deepEqual(before.slice(0, 3), ["2027-01-31", "2027-02-28", "2027-03-31"])
      assert.equal((await of()).competenceBack, 1)
      await run("editSeries", { id, version: 0, from: 2, dueOn: null, bill: input(2_000, "seguros"), rule, competenceBack: 1 })
      assert.deepEqual(await days(), before)
      await run("editSeries", { id, version: 1, from: 4, dueOn: "2027-04-10", bill: input(3_000, "seguros"), rule, competenceBack: 1 })
      assert.deepEqual((await days()).slice(0, 6), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-10", "2027-05-10", "2027-06-10"])
      assert.deepEqual((await db.bill.findMany({ where: { seriesId: id }, orderBy: { occurrence: "asc" }, take: 4 })).map(b => b.total.toNumber()), [10, 20, 20, 30])
      await run("endSeries", { id, version: 2, from: 1 })
    })
    await t.test("a loan recorded by mistake is undone whole", async () => {
      const start = (await balance(bank))!, before = (await get<LoanView[]>("loans")).length
      const id = await run("loan", { name: "Engano", lender: "x", principal: 5_000, startedOn: today, account: bank, notes: "", installments: [{ dueOn: addMonths(today, 1), principal: 5_000, interest: 100 }] })
      const row = (await get<LoanView[]>("loans")).find(l => l.id === id)!.installments[0]
      await refused("cancelBill", { id: row.billId, version: 0, reason: "x" }, /empréstimo inteiro/)
      await run("cancelLoan", { id, reason: "Contrato não saiu" })
      assert.deepEqual([await balance(bank), (await get<LoanView[]>("loans")).length, (await view(row.billId)).canceled !== null], [start, before, true])
    })
    await t.test("adjustments are entries, never overwrites", async () => {
      const now = (await balance(safe))!
      await refused("adjustBalance", { account: safe, expectedCents: now + 1, actualCents: 0, on: today, note: "x" }, /saldo mudou/)
      await refused("adjustBalance", { account: safe, expectedCents: now, actualCents: now + 5, on: today, note: " " }, /motivo/)
      await refused("adjustBalance", { account: "drawer", expectedCents: 0, actualCents: 5, on: today, note: "x" }, /contagem do turno/)
      const result0 = (await result()).totals.result
      await run("adjustBalance", { account: safe, expectedCents: now, actualCents: now - 7, on: today, note: "Contagem" })
      assert.deepEqual([await balance(safe), (await result()).totals.result], [now - 7, result0])
      const row = (await get<MovementPage>("movements?kind=adjustment")).rows[0]
      await run("reverse", { id: row.entryId!, reason: "Contei errado" })
      assert.equal(await balance(safe), now)
      await refused("reverse", { id: row.entryId!, reason: "x" }, /já estornado/)
    })
    await t.test("statements import once and every match is confirmed and can be undone", async () => {
      const br = today.split("-").reverse().join("/"), csv = `Data;Descrição;Valor\n${br};PAGAMENTO SOFTWARE;-11,00\n${br};PAGAMENTO SOFTWARE 2;-22,00\n${br};TARIFA MENSAL;-9,90\n${br};PIX SOZINHO;5,00\n`
      const upload = async (query = "") => { const response = await f.app.request(`/api/financial/statement?account=${bank}&name=extrato.csv${query}`, { method: "POST", headers: f.boss, body: csv }); return { status: response.status, data: await response.json() } }
      const preview = await upload()
      assert.deepEqual([preview.data.fresh, preview.data.map.amount], [4, 2])
      assert.equal(await db.statementLine.count(), 0)
      assert.equal((await upload("&save=1")).data.count, 4)
      assert.match((await upload("&save=1")).data.error, /já foram importados/)
      let page = await get<ReconcileView>("reconcile?account=" + bank)
      const sure = page.suggestions.filter(s => s.sure)
      assert.equal(sure.length, 2)
      const reconciled = page.reconciled!
      await run("matchMany", { account: bank, pairs: sure.map(({ lineIds, refs }) => ({ lineIds, refs })) })
      page = await get<ReconcileView>("reconcile?account=" + bank)
      assert.deepEqual([page.lines.length, page.reconciled], [2, reconciled - 3_300])
      const fee = page.lines.find(l => l.amount === -990)!, other = page.lines.find(l => l.amount === 500)!
      await run("recordLine", { id: fee.id, as: { type: "bill", description: "Tarifa mensal", supplierId: null, party: "Banco", categoryId: "taxas-bancarias", costCenterId: null } })
      assert.equal(lineOf((await result()).rows, "taxas-bancarias"), -990)
      await refused("match", { account: bank, lineIds: [other.id], refs: [page.movements[0].ref], note: "" }, /Explique a diferença/)
      await run("ignoreLine", { id: other.id, reason: "Teste do banco" })
      const matched = await db.reconciliationItem.findFirstOrThrow({ where: { active: true, ref: sure[0].refs[0] } })
      const entry = Number(sure[0].refs[0].split(":")[1]), payment = await db.billPayment.findFirstOrThrow({ where: { entryId: entry } })
      await refused("reversePayment", { id: payment.id, reason: "x" }, /conciliado/)
      await run("unmatch", { id: matched.reconciliationId, reason: "Par errado" })
      await refused("unmatch", { id: matched.reconciliationId, reason: "x" }, /já desfeita/)
      assert.equal((await get<ReconcileView>("reconcile?account=" + bank)).lines.length, 1)
    })
    await t.test("cash flow ends at the balance and warns before the money ends", async () => {
      const view1 = await get<AccountsView>("accounts"), flow = await get<CashFlow>(`flow?from=${today}&to=${today}`)
      const committed = flow.items.reduce((sum, i) => sum + i.cents, 0)
      assert.equal(flow.closing, view1.funds + committed)
      assert.equal(flow.opening, 0)
      await bill(900_000_00, "manutencao", { installments: [{ dueOn: addDays(today, 5), cents: 900_000_00 }] })
      const ahead = await get<CashFlow>(`flow?from=${today}&to=${addDays(today, 30)}`)
      assert.equal(ahead.negativeOn, addDays(today, 5))
      assert.ok(ahead.lowest!.balance < 0)
      const only = await get<CashFlow>(`flow?from=${today}&to=${addDays(today, 30)}&category=manutencao`)
      assert.deepEqual([only.items.length, only.opening], [1, 0])
    })
    await t.test("goals follow the month", async () => {
      const month = monthStart(today)
      await run("targets", { month, rows: [{ kind: "revenue", ref: "", cents: 1_000_000 }, { kind: "category", ref: "software", cents: 1_000 }, { kind: "cmvPercent", ref: "", cents: 3_000 }] })
      const { rows } = await get<BudgetView>("budget?month=" + month)
      assert.deepEqual([rows.find(r => r.kind === "category")!.actual, rows.find(r => r.kind === "category")!.state], [3_300, "over"])
      await run("copyTargets", { from: month, to: addMonths(month, 1) })
      assert.equal((await get<BudgetView>("budget?month=" + addMonths(month, 1))).rows.length, 3)
    })
    await t.test("a closed month refuses new records and keeps its figures", async () => {
      const last = addMonths(monthStart(today), -1), day = addDays(last, 9)
      await run("saveAccount", { id: bank, version: (await db.paymentAccount.findUniqueOrThrow({ where: { id: bank } })).version, fields: { name: "Banco Teste", kind: "checking", institution: "", reference: "", notes: "", inFunds: true, openingCents: 100_000, openingOn: last } })
      const id = await bill(4_000, "agua", { competenceOn: day, issuedOn: day, installments: [{ dueOn: day, cents: 4_000 }] })
      await pay(id, bank, { on: day })
      await refused("closeMonth", { month: monthStart(today), notes: "", expectedCents: 0 }, /depois que ele terminar/)
      const before = await get<ClosingView>("closing?month=" + last)
      assert.equal(before.totals.fixed, 4_000)
      await refused("closeMonth", { month: last, notes: "", expectedCents: before.totals.result + 1 }, /valores do mês mudaram/)
      await run("closeMonth", { month: last, notes: "Conferido", expectedCents: before.totals.result })
      await refused("bill", { sure: true, bill: input(100, "agua", { competenceOn: day }) }, /está fechado/)
      const late = await bill(500, "agua")
      const row = (await view(late)).installments[0]
      await refused("pay", { installmentId: row.id, expectedCents: 500, settled: 500, discount: 0, interest: 0, fine: 0, account: bank, on: day, method: "", note: "" }, /está fechado/)
      // An old payment can still be undone. The correction belongs to today.
      await run("reversePayment", { id: (await view(id)).installments[0].payments[0].id, reason: "Não foi pago" })
      assert.equal((await view(id)).installments[0].payments[1].on, today)
      const closed = (await get<ClosingView>("closing?month=" + last)).closed!
      assert.deepEqual([closed.totals, closed.notes], [before.totals, "Conferido"])
      await refused("saveAccount", { id: bank, version: (await db.paymentAccount.findUniqueOrThrow({ where: { id: bank } })).version, fields: { name: "Banco Teste", kind: "checking", institution: "", reference: "", notes: "", inFunds: true, openingCents: 1, openingOn: last } }, /meses fechados/)
      await run("reopenMonth", { month: last, reason: "Faltou uma nota" })
      await run("bill", { sure: true, bill: input(100, "agua", { competenceOn: day }) })
      // Closed again: neither a new account nor a recurrence reaches it, and a refund undone now belongs to today.
      const service = await bill(900, "agua", { competenceOn: day, installments: [{ dueOn: day, cents: 900 }] })
      await pay(service, bank, { on: day })
      await run("refundBill", { id: service, version: (await view(service)).version, cents: 300, account: bank, on: day, reason: "x" })
      const again = await get<ClosingView>("closing?month=" + last)
      await run("closeMonth", { month: last, notes: "", expectedCents: again.totals.result })
      await run("reverse", { id: (await view(service)).refunds[0].id, reason: "Não devolveram" })
      const late1 = await get<ClosingView>("closing?month=" + last)
      assert.deepEqual([late1.totals.fixed, late1.totals.funds], [again.totals.fixed, again.totals.funds])
      const extra = { name: "Outra", kind: "checking", institution: "", reference: "", notes: "", inFunds: true, openingCents: 500, openingOn: day }
      await refused("saveAccount", { fields: extra }, /meses fechados/)
      await refused("confirmAmount", { id: late, version: (await view(late)).version, cents: 1, dueOn: today, invoice: "" }, /já foi confirmado/)
      assert.ok((await get<ClosingView>("closing?month=" + last)).history.some(h => h.reopened))
    })
  } finally { await f.close() }
})
