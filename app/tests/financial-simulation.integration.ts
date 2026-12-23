import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated, sale } from "./operations.ts"
import { finance, lineOf } from "./financial-tools.ts"
import { db } from "../server/db.ts"
import { changeInventory, inventory } from "../server/inventory.ts"
import { currentMenu } from "../server/menu.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { changeOrder, correctOrder, saveOrder } from "../server/orders.ts"
import { extendAll } from "../server/financial/series.ts"
import type { AccountsView, BillInput, InstallmentPage } from "../src/financial/model.ts"
import { addMonths, equalParts, monthEnd } from "../src/financial/model.ts"
import type { OrderView } from "../src/financial/purchasing.ts"
import type { CashFlow, ClosingView, CmvReport, CourierDebt, LoanView, MarginReport, ResultReport } from "../src/financial/reports.ts"
import type { ReceivablePage } from "../src/receivables.ts"
import { addDays, settlementDay } from "../src/payments.ts"

/*
 * Ninety-six fictional days, 1 December 2027 to 5 March 2028: a year end, a 29 February and Carnival. The clock is
 * simulated and every step goes through the same commands the screens use. The right-hand side of each comparison is
 * kept here, from the scenario alone, in whole centavos (and millionths of a real for average costs).
 */
const first = "2027-12-01", length = 96
type Month = { gross: number; refunds: number; fees: number; couriers: number; goods: bigint; waste: bigint; fixed: number; personnel: number; interest: number; short: number; purchases: number }
const empty = (): Month => ({ gross: 0, refunds: 0, fees: 0, couriers: 0, goods: 0n, waste: 0n, fixed: 0, personnel: 0, interest: 0, short: 0, purchases: 0 })
/** Quantities have three places and costs six, so their product has nine. */
const nano = (value: bigint) => Number((value + 5_000_000n) / 10_000_000n)
const fee = (cents: number, tenThousandths: number) => Math.floor((cents * tenThousandths + 500_000) / 1_000_000)

test("ninety days of a fictional restaurant agree with independent totals", { skip: !isolated }, async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(first + "T14:00:00Z") })
  await db.$executeRaw`UPDATE "PaymentAccount" SET "openingOn" = ${first}::date WHERE id = 'drawer'`
  const f = await finance(), { run, get, cash, set, shift, view } = f
  let day = first
  const at = (time: string) => t.mock.timers.setTime(Date.parse(`${day}T${time}:00Z`))
  const accountForm = (name: string, openingCents: number, kind: string) => run("saveAccount", { fields: { name, kind, institution: "", reference: "", notes: "", inFunds: true, openingCents, openingOn: first } }) as unknown as Promise<string>
  try {
    const bank = await accountForm("Banco", 1_000_000, "checking"), safe = await accountForm("Cofre", 0, "safe")
    // Pix with no rule lands at once; cards have a fee and a date.
    const { data: settings } = await f.call<{ methods: { id: string; version: number; state: string; used: boolean }[]; terminals: unknown[] }>("GET", "payments", f.boss)
    for (const id of ["pix", "credit", "debit"]) { const { version, state: _s, used: _u, id: _i, ...fields } = settings.methods.find(m => m.id === id)!; await set({ action: "saveMethod", id, version, fields: { ...fields, accountId: bank } }) }
    await set({ action: "methodState", id: "fiado", version: settings.methods.find(m => m.id === "fiado")!.version, state: "active" })
    const cards = { credit: { percent: 31_900, days: 30 }, debit: { percent: 14_900, days: 1 } }
    for (const [methodId, c] of Object.entries(cards)) await set({ action: "addFee", methodId, terminalId: null, effectiveFrom: first, rule: { percent: String(c.percent / 10_000).replace(".", ","), fixed: "0", settlementDays: c.days, businessDays: true, refundable: false } })
    const customer = await db.customer.create({ data: { name: "Cliente Fictício", searchName: "cliente ficticio", phone: "21988880000", addresses: [], actor: "teste" } })
    await db.creditAccount.create({ data: { customerId: customer.id, limit: 5000, dueDays: 30 } })
    await manageCourier({ action: "add", name: "Motoboy Fictício" }, audit)
    const courier = await db.courier.findFirstOrThrow()
    await manageCourier({ action: "pay", courierId: courier.id, amount: "6,00" }, audit)

    // One ingredient is bought every week at a changing price. The others keep one cost.
    const stock = async (body: Record<string, unknown>) => changeInventory({ version: (await inventory()).version, ...body }, audit)
    const burger = (await currentMenu()).items.find(i => i.station === "Grill" && !i.groups.length)!, price = Math.round((burger.prices.Counter ?? burger.base) * 100)
    const amounts = new Map<number, number>()
    for (const p of burger.parts) if (p.amount) amounts.set(p.ingredientId!, (amounts.get(p.ingredientId!) ?? 0) + Math.round(p.amount * 1000))
    const [bought, perBurger] = [...amounts][0]
    for (const id of amounts.keys()) await stock({ action: "opening", id, quantity: id === bought ? "400" : "500000", minimum: "0", cost: id === bought ? "2" : "0.01" })
    const others = [...amounts].reduce((sum, [id, q]) => id === bought ? sum : sum + BigInt(q), 0n)
    let held = 400_000n, average = 2_000_000n, othersHeld = 500_000_000n * BigInt(amounts.size - 1)
    const openingStock = held * average + othersHeld * 10_000n
    const supplier = await run("supplier", { items: [{ ingredientId: bought, reference: "", unit: "Caixa", perPack: "50" }], fields: { name: "Distribuidora Fictícia", legalName: "", document: "", contact: "", phone: "", whatsapp: "", email: "", address: "", termDays: [14], leadDays: null, minimumCents: null, notes: "", active: true } })
    const input = (description: string, cents: number, categoryId: string, dueOn: string, part: Partial<BillInput> = {}): BillInput => ({ receivable: false, description, supplierId: null, customerId: null, courierId: null, party: "Fictício", issuedOn: day, competenceOn: dueOn, document: "", invoice: "", notes: "", estimated: false, splits: [{ categoryId, costCenterId: null, cents }], installments: [{ dueOn, cents }], ...part })
    const monthly = { frequency: "month", interval: 1, endsOn: null, count: null, adjust: "none" }
    await run("series", { bill: input("Aluguel", 250_000, "aluguel", "2027-12-31"), rule: { ...monthly, startsOn: "2027-12-31" }, competenceBack: 0 })
    await run("series", { bill: input("Energia", 40_000, "energia", "2027-12-10", { estimated: true }), rule: { ...monthly, startsOn: "2027-12-10" }, competenceBack: 0 })
    await run("series", { bill: input("Salário de Ana", 180_000, "salarios", "2027-12-05"), rule: { ...monthly, startsOn: "2027-12-05" }, competenceBack: 0 })

    const months = new Map<string, Month>(), of = (d = day) => { const key = d.slice(0, 7) + "-01"; if (!months.has(key)) months.set(key, empty()); return months.get(key)! }
    const money = { [bank]: 1_000_000, [safe]: 0, drawer: 10_000 }, waiting: { on: string; net: number }[] = [], owed: { on: string; cents: number }[] = []
    let fiado = 0, courierOwed = 0, orders = 0, units = 0, closedMonths = 0, purchaseTotal = 0, loanLeft = 0
    const snapshots = new Map<string, ClosingView["totals"]>()
    const taken = (cents: number, method: "cash" | "pix" | "credit" | "debit" | "fiado") => {
      const m = of()
      m.gross += cents
      if (method === "cash") money.drawer += cents
      else if (method === "pix") money[bank] += cents
      else if (method === "fiado") fiado += cents
      else { const cut = fee(cents, cards[method].percent); m.fees += cut; waiting.push({ on: settlementDay(day, cards[method].days, true), net: cents - cut }) }
    }
    const consume = (burgers: number) => { const own = BigInt(perBurger * burgers), rest = others * BigInt(burgers); of().goods += own * average + rest * 10_000n; held -= own; othersHeld -= rest; units += burgers }
    const cook = async (order: { id: string; stationTasks: { station: string }[] }) => { for (const { station } of order.stationTasks) for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(order.id, { station, status }, audit)) }
    const payment = async (order: { id: string; total: number }, method: string, more: Record<string, unknown> = {}) => { const s = await shift(), total = Math.round(order.total * 100), reply = await cash({ action: "pay", shiftId: s.id, orderId: order.id, method, expectedDueCents: total, ...(method === "cash" ? { tendered: "2000" } : {}), ...more }); assert.equal(reply.status, 200, reply.error) }
    const payBill = async (id: number, from: string) => { const row = (await view(id)).installments[0], open = row.amount - row.settled; await run("pay", { installmentId: row.id, expectedCents: open, settled: open, discount: 0, interest: 0, fine: 0, account: from, on: day, method: "", note: "" }); money[from] -= open }

    for (let n = 0; n < length; n++) {
      day = addDays(first, n)
      at("14:00")
      await db.staffSession.updateMany({ data: { expiresAt: new Date(Date.now() + 86_400_000) } })
      if (n) { await cash({ action: "open", opening: "100" }); await extendAll() }
      const m = of()

      // ---- Goods
      if (n % 7 === 0) {
        const cents = 200 * (200 + (n / 7 % 4) * 15), id = await run("order", { state: "draft", supplierId: supplier, expectedOn: day, freightCents: 0, otherCents: 0, discountCents: 0, invoice: "NF " + n, notes: "", termDays: [14], lines: [{ ingredientId: bought, categoryId: null, description: "", unit: "Caixa", packs: "4", perPack: "50", priceCents: cents }] })
        await run("placeOrder", { id, version: 0, on: day })
        const order = await get<OrderView>("orders/" + id), lines = (quantity: string) => [{ lineId: order.lines[0].id, quantity, refused: "0", reason: "" }], body = { orderId: id, receivedOn: day, invoice: "NF " + n, note: "", bill: { mode: "create" } }
        // Every other week it comes in two trips.
        for (const quantity of n % 14 ? [50, 150] : [200]) {
          await run("receive", { ...body, lines: lines(String(quantity)) })
          const q = BigInt(quantity) * 1000n, unit = BigInt(cents) * 10_000n / 200n, sum = held * average + q * unit
          average = (sum * 2n + (held + q)) / ((held + q) * 2n)
          held += q
          owed.push({ on: addDays(day, 14), cents: cents * quantity / 200 })
        }
        m.purchases += cents
        purchaseTotal += cents
      }
      if (n % 9 === 4) { await stock({ action: "waste", id: bought, quantity: "2", reason: "Queda" }); m.waste += 2_000n * average; held -= 2_000n }

      // ---- Sales
      for (let k = 0; k < 4; k++) {
        const quantity = 1 + (n + k) % 3, kind = (n + k) % 6, base = await sale(quantity)
        orders++
        if (k === 3 && n % 3 === 0) {
          const order = await saveOrder({ ...base, orderType: "Delivery", source: "Phone", total: base.total, delivery: { phone: "(21) 97777-0003", address: "Rua Fictícia, 30", reference: "", fee: "5.00", minutes: 30, collection: "cash", tendered: "" } }, audit, false), total = Math.round(order.total * 100)
          await cook(order)
          consume(quantity)
          for (const [version, action] of ["assign", "depart", "deliver"].entries()) await dispatch({ action, orderId: order.id, version, courierId: courier.id, ...(action === "deliver" ? { tendered: (total / 100).toFixed(2) } : {}) }, audit)
          m.couriers += 600
          courierOwed += 600
          assert.equal((await cash({ action: "settle", shiftId: (await shift()).id, courierId: courier.id, orders: [{ orderId: order.id, revision: 0 }] })).status, 200)
          taken(total, "cash")
          continue
        }
        const order = await saveOrder(base, audit, false), total = price * quantity
        assert.equal(Math.round(order.total * 100), total)
        if (kind === 5 && fiado + total <= 400_000) {
          await db.order.update({ where: { id: order.id }, data: { customerId: customer.id } })
          await payment(order, "fiado")
          taken(total, "fiado")
        } else if (kind === 4) {
          const [a, b] = equalParts(total, 2)
          await payment(order, "cash", { amountCents: a })
          await payment(order, "credit", { amountCents: b, expectedDueCents: b })
          taken(a, "cash")
          taken(b, "credit")
        } else { const method = (["cash", "pix", "credit", "debit", "pix", "pix"] as const)[kind]; await payment(order, method); taken(total, method) }
        await cook(order)
        consume(quantity)
        assert.ok("order" in await changeOrder(order.id, { status: "completed" }, audit))
        const receipt = await db.payment.findFirstOrThrow({ where: { orderId: order.id }, orderBy: { id: "desc" } })
        if (k === 1 && n % 11 === 3 && receipt.method === "pix") {
          await correctOrder({ action: "refund", orderId: order.id, revision: 0, status: "completed", deliveryVersion: null, paymentId: receipt.id, amount: "5,00", reason: "Item frio", shiftId: (await shift()).id, confirmed: true }, audit, true)
          m.refunds += 500
          money[bank] -= 500
        }
      }
      if (n % 13 === 6) {
        // Charged in the wrong order, reversed, and charged again.
        const order = await saveOrder(await sale(1), audit, false)
        await payment(order, "pix")
        const s = await shift(), wrong = s.receipts.find(r => r.orderId === order.id)!
        assert.equal((await cash({ action: "reverse", shiftId: s.id, paymentId: wrong.id, completed: false, reason: "Cobrança errada", correctionCount: s.correctionCount })).status, 200)
        await payment(order, "cash")
        taken(price, "cash")
        await cook(order)
        consume(1)
        assert.ok("order" in await changeOrder(order.id, { status: "completed" }, audit))
        orders++
      }
      if (n === 45 || n === 80) {
        const s = await shift(), part = Math.floor(fiado / 2), reply = await cash({ action: "repay", shiftId: s.id, customerId: customer.id, method: "pix", amountCents: part, expectedDebtCents: fiado })
        assert.equal(reply.status, 200, reply.error)
        fiado -= part
        money[bank] += part
      }

      // ---- Money
      const due = await db.payment.findMany({ where: { settlesOn: { lte: new Date(day) }, reversedAt: null, settlements: { none: { active: true } } } })
      if (due.length) {
        const mine = waiting.filter(w => w.on <= day), net = mine.reduce((sum, w) => sum + w.net, 0)
        assert.equal(due.reduce((sum, p) => sum + p.net!.times(100).toNumber(), 0), net, day)
        const reply = await f.call("POST", "payments/settlements", f.boss, { action: "settle", requestId: randomUUID(), paymentIds: due.map(p => p.id), expectedCents: net, receivedCents: net, receivedOn: day, note: "" })
        assert.equal(reply.status, 200, reply.error)
        money[bank] += net
        waiting.splice(0, waiting.length, ...waiting.filter(w => w.on > day))
      }
      if (n === 4) { await run("owner", { kind: "contribution", account: bank, cents: 500_000, on: day, note: "" }); money[bank] += 500_000 }
      if (n === 40 || n === 70) { await run("owner", { kind: "withdrawal", account: bank, cents: 120_000, on: day, note: "" }); money[bank] -= 120_000 }
      if (n === 10) { await run("loan", { name: "Forno", lender: "Loja Fictícia", principal: 90_000, startedOn: day, account: null, notes: "", installments: [1, 2, 3].map(i => ({ dueOn: addMonths("2027-12-20", i - 1), principal: 30_000, interest: 1_500 })) }); loanLeft += 90_000; for (let i = 0; i < 3; i++) of(addMonths("2027-12-20", i)).interest += 1_500 }
      if (n === 20) { await run("loan", { name: "Capital de giro", lender: "Banco Fictício", principal: 200_000, startedOn: day, account: bank, notes: "", installments: [{ dueOn: "2028-01-20", principal: 100_000, interest: 6_000 }, { dueOn: "2028-02-20", principal: 100_000, interest: 3_000 }] }); money[bank] += 200_000; loanLeft += 200_000; of("2028-01-20").interest += 6_000; of("2028-02-20").interest += 3_000 }
      for (const row of (await get<InstallmentPage>("bills?side=pay&view=today")).rows) {
        if (row.description === "Energia") { const b = await view(row.billId), cents = 38_000 + n * 10; await run("confirmAmount", { id: b.id, version: b.version, cents, dueOn: day, invoice: "L" + n }); m.fixed += cents }
        if (row.description === "Aluguel") m.fixed += 250_000
        if (row.description.startsWith("Salário")) m.personnel += 180_000
        if (["Forno", "Capital de giro"].includes(row.description)) loanLeft -= row.description === "Forno" ? 30_000 : 100_000
        const batch = owed.filter(o => o.on === day)
        if (row.description.startsWith("Compra #")) { assert.ok(batch.some(o => o.cents === row.amount), row.description); owed.splice(owed.findIndex(o => o.on === day && o.cents === row.amount), 1) }
        await payBill(row.billId, bank)
      }
      if (n % 6 === 2) { const id = await run("bill", { sure: true, bill: input("Produtos de limpeza", 2_000, "limpeza", day) }); await payBill(id, "drawer"); m.fixed += 2_000 }
      if (n % 14 === 13) { const [debt] = await get<CourierDebt[]>("couriers"); assert.equal(debt.open, courierOwed); await run("payCourier", { courierId: courier.id, cents: courierOwed, expectedCents: courierOwed, account: "drawer", on: day, note: "" }); money.drawer -= courierOwed; courierOwed = 0 }

      // ---- Night: the count, one real short now and then, and the day's cash to the safe.
      at("23:30")
      const open = await shift(), expected = Math.round(open.expected! * 100), counted = expected - (n % 20 === 19 ? 100 : 0)
      assert.equal(expected, money.drawer, day + " drawer")
      assert.equal((await cash({ action: "close", shiftId: open.id, counted: (counted / 100).toFixed(2), paymentCount: open.receipts.length, correctionCount: open.correctionCount })).status, 200)
      m.short += expected - counted
      // After a weak day the safe completes tomorrow's float instead.
      if (counted !== 10_000) await run("transfer", { from: counted > 10_000 ? "drawer" : safe, to: counted > 10_000 ? safe : "drawer", cents: Math.abs(counted - 10_000), on: day, note: "" })
      money[safe] += counted - 10_000
      money.drawer = 10_000
      if (n % 7 === 6 && money[safe] > 0) { await run("transfer", { from: safe, to: bank, cents: money[safe], on: day, note: "" }); money[bank] += money[safe]; money[safe] = 0 }
      if (n % 8 === 7 || day === monthEnd(day) || n === length - 1) {
        const v = await get<AccountsView>("accounts")
        assert.deepEqual(Object.fromEntries(v.accounts.map(a => [a.id, a.balance])), money, day + " balances")
        assert.deepEqual([v.gaps.length, v.loose.length], [0, 0], day)
      }
      if (day.endsWith("-01") && n) {
        // The month that just ended is answered for, and its figures are kept to compare at the end.
        const month = addMonths(day, -1), closing = await get<ClosingView>("closing?month=" + month)
        await run("closeMonth", { month, notes: "Simulação", expectedCents: closing.totals.result })
        snapshots.set(month, closing.totals)
        closedMonths++
      }
    }
    assert.equal(closedMonths, 3)

    // ---- The result of each month, line by line
    for (const [month, e] of months) {
      const end = [monthEnd(month), day].sort()[0], { current: r } = await get<ResultReport>(`result?from=${month}&to=${end}`), goods = nano(e.goods), waste = nano(e.waste), abs = (key: string) => 0 - lineOf(r.rows, key)
      assert.deepEqual({ gross: r.totals.gross, deductions: r.totals.deductions, fees: abs("taxas-cartao"), couriers: abs("motoboys-entrega"), short: abs("diferencas-caixa"), personnel: -r.rows.find(x => x.key === "personnel")!.cents, interest: abs("juros"), fixed: -r.rows.find(x => x.key === "fixed")!.cents, purchases: 0 - lineOf(r.outside, "estoque") },
        { gross: e.gross, deductions: e.refunds, fees: e.fees, couriers: e.couriers, short: e.short, personnel: e.personnel, interest: e.interest, fixed: e.fixed + e.short, purchases: e.purchases }, month)
      assert.ok(Math.abs(r.totals.cmv - goods - waste) <= 1, `${month} CMV ${r.totals.cmv} ${goods + waste}`)
      assert.ok(Math.abs(r.totals.result - (e.gross - e.refunds - goods - waste - e.fees - e.couriers - e.fixed - e.short - e.personnel - e.interest)) <= 1, month + " result")
      if (snapshots.has(month)) assert.deepEqual((await get<ClosingView>("closing?month=" + month)).totals, snapshots.get(month), month + " changed after closing")
    }

    // ---- Everything adds up across the whole period
    const all = [...months.values()], total = (key: keyof Month) => all.reduce((sum, m) => sum + Number(m[key]), 0), whole = (await get<ResultReport>(`result?from=${first}&to=${day}`)).current
    assert.equal(whole.totals.gross, total("gross"))
    const cmv = await get<CmvReport>(`cmv?from=${first}&to=${day}`), stockLeft = nano(held * average + othersHeld * 10_000n)
    assert.ok(Math.abs(cmv.totals.closing - stockLeft) <= 2, `stock ${cmv.totals.closing} ${stockLeft}`)
    assert.ok(Math.abs(cmv.totals.purchases - purchaseTotal - nano(openingStock)) <= 2)
    // Averages keep six places, so a few centavos may stay in the balance over a hundred receipts.
    assert.ok(Math.abs(cmv.totals.revaluation) <= 5, "revaluation " + cmv.totals.revaluation)
    const flow = await get<CashFlow>(`flow?from=${first}&to=${day}`)
    assert.equal(flow.opening + flow.started + flow.days.reduce((sum, d) => sum + d.in - d.out, 0), money[bank] + money[safe] + money.drawer)
    assert.equal(flow.groups.some(g => g.key === "transfer"), false)
    const ahead = await get<CashFlow>(`flow?from=${day}&to=${addDays(day, 60)}`)
    assert.equal(ahead.items.filter(i => i.kind === "receivable").reduce((sum, i) => sum + i.cents, 0), waiting.reduce((sum, w) => sum + w.net, 0))
    const { data: page } = await f.call<ReceivablePage>("GET", "payments/receivables?view=upcoming", f.boss)
    assert.equal(page.totals.upcoming.net + page.totals.today.net + page.totals.overdue.net, waiting.reduce((sum, w) => sum + w.net, 0))
    const payable = (await get<InstallmentPage>("bills?side=pay&view=open&search=Compra")).total.open
    assert.equal(payable, owed.reduce((sum, o) => sum + o.cents, 0))
    assert.equal((await get<LoanView[]>("loans")).reduce((sum, l) => sum + l.balance, 0), loanLeft)
    assert.equal((await get<{ credit: { total: number } }>("overview")).credit.total, fiado)
    const margins = await get<MarginReport>(`margins?from=${first}&to=${day}`)
    assert.deepEqual([margins.total.orders, margins.total.gross, margins.total.fees, margins.total.couriers], [orders, total("gross"), total("fees"), total("couriers")])
    assert.ok(Math.abs(margins.total.ingredients - nano(all.reduce((sum, m) => sum + m.goods, 0n))) <= 1)
    assert.equal(await db.cashRequest.count(), new Set((await db.cashRequest.findMany({ select: { id: true } })).map(r => r.id)).size)
    t.diagnostic(`${length} days, ${orders} orders, ${units} burgers · gross ${total("gross") / 100} · result ${whole.totals.result / 100} · bank ${money[bank] / 100} · stock ${stockLeft / 100} · to receive ${waiting.reduce((s, w) => s + w.net, 0) / 100} · to pay ${payable / 100} · fiado ${fiado / 100}`)
  } finally { await f.close() }
})
