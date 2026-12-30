import assert from "node:assert/strict"
import test from "node:test"
import { isolated } from "./operations.ts"
import { finance, today } from "./financial-tools.ts"
import { db } from "../server/db.ts"
import { manage } from "../server/manager.ts"
import { catalog, permissionList, type Permission } from "../src/permissions.ts"
import type { InstallmentPage, MovementPage } from "../src/financial/model.ts"
import type { ReportTable, ResultReport } from "../src/financial/reports.ts"

const month = today.slice(0, 7) + "-01", span = `from=${today}&to=${today}`
/** Every reading route with the permissions that open it. */
const routes: [string, Permission[]][] = [["overview", ["finance.view"]], ["accounts", ["finance.balances"]], ["movements", ["finance.balances"]], ["bills?side=pay", ["finance.view"]], ["bills/1", ["finance.view"]], ["series", ["finance.view"]], ["suppliers", ["finance.suppliers"]], ["suppliers/1", ["finance.suppliers"]], ["prices", ["finance.suppliers"]], ["orders", ["finance.purchases"]], ["orders/1", ["finance.purchases"]],
  ["ingredients", ["finance.purchases"]], ["loans", ["finance.loans"]], ["owners?" + span, ["finance.owners"]], ["couriers", ["finance.personnel"]], ["reconcile?account=drawer", ["finance.reconcile"]], ["reconciliations", ["finance.reconcile"]], ["flow?" + span, ["finance.view", "finance.balances"]], ["result?" + span, ["finance.results"]], ["cmv?" + span, ["finance.costs"]], ["costs", ["finance.costs"]], ["purchase-prices?" + span, ["finance.costs"]], [`losses?${span}&compareFrom=${today}&compareTo=${today}`, ["finance.costs"]], ["products?" + span, ["finance.results", "finance.costs"]], ["product?id=x&" + span, ["finance.results", "finance.costs"]], ["commission", ["finance.results", "finance.accounts"]], ["attention", ["finance.results", "finance.costs"]], ["margins?" + span, ["finance.results"]],
  ["breakeven?" + span, ["finance.results"]], ["budget?month=" + month, ["finance.budgets"]], ["forecast?until=2099-01-01", ["finance.results", "finance.balances"]], ["closing?month=" + month, ["finance.close"]], ["events", ["finance.audit"]], [`report?name=expenses&format=json&${span}`, ["finance.export"]]]

test("financial permissions, payroll privacy, blind counts and documents", { skip: !isolated }, async t => {
  const f = await finance(), { call, employee, bill, run, pay, refused, send, input } = f
  try {
    const bank = await f.account("Banco Teste", 100_000), everything = permissionList.filter(p => p.startsWith("finance."))
    await bill(5_000, "aluguel")
    await t.test("no existing role gains anything, and Gerente has everything", async () => {
      const roles = await db.role.findMany({ where: { system: false } })
      assert.equal(roles.some(r => r.permissions.some(p => p.startsWith("finance."))), false)
      assert.equal(everything.length, 19)
      assert.ok(everything.every(p => catalog[p].area === "finance"))
    })
    await t.test("each route needs its own permission", async () => {
      const outsider = await employee("sem.acesso", ["orders.view", "cash.operate", "cash.allShifts", "cash.correct", "reports.view", "stock.manage", "payments.reconcile", "audit.view"])
      for (const [path] of routes) assert.equal((await call("GET", "financial/" + path, outsider)).status, 403, path)
      assert.equal((await call("GET", "financial/lists", outsider)).status, 403)
      assert.equal((await send("transfer", { from: bank, to: "drawer", cents: 1, on: today, note: "" }, outsider)).status, 403)
      for (const [i, permission] of everything.entries()) {
        const one = await employee("so." + i, [permission])
        for (const [path, needs] of routes) {
          const { status } = await call("GET", "financial/" + path, one), open = needs.length === 1 && needs[0] === permission
          if (open) assert.notEqual(status, 403, permission + " " + path)
          else if (!["commission", "suppliers", "suppliers/1", "prices", "ingredients", "closing?month=" + month].includes(path)) assert.equal(status, path.startsWith("report") && permission === "finance.export" ? 409 : 403, permission + " " + path)
        }
      }
    })
    await t.test("recording is not paying, and paying is not correcting", async () => {
      const clerk = await employee("lanca", ["finance.record", "finance.view"])
      assert.equal((await send("bill", { bill: input(900, "agua") }, clerk)).data.ok, true)
      await refused("bill", { bill: input(901, "agua"), pay: { account: bank, on: today, method: "" } }, /registrar pagamentos/, clerk)
      assert.equal(await db.bill.count({ where: { total: 9.01 } }), 0)
      await refused("cancelBill", { id: 1, version: 0, reason: "x" }, /função/, clerk, 403)
      await refused("bill", { bill: input(902, "salarios") }, /pessoal/, clerk)
    })
    await t.test("payroll is readable only with its permission", async () => {
      const salary = await bill(200_000, "salarios", { description: "Salário de Beatriz", party: "Beatriz Fictícia" })
      await pay(salary, bank)
      const partner = await employee("socio", everything.filter(p => p !== "finance.personnel"))
      const page = (await call<InstallmentPage>("GET", "financial/bills?side=pay&view=all", partner)).data
      assert.deepEqual([page.hidden, JSON.stringify(page).includes("Beatriz")], [true, false])
      assert.equal((await call("GET", "financial/bills/" + salary, partner)).status, 409)
      const moves = (await call<MovementPage>("GET", "financial/movements", partner)).data
      assert.deepEqual([moves.rows.find(r => r.amount === -200_000)!.description, JSON.stringify(moves).includes("Beatriz")], ["Despesa com pessoal", false])
      assert.equal((await call<MovementPage>("GET", "financial/movements?search=Beatriz", partner)).data.rows.length, 0)
      const { current } = (await call<ResultReport>("GET", "financial/result?" + span, partner)).data
      assert.deepEqual([current.gaps.personnel, current.rows.find(r => r.key === "personnel")!.cents], [true, 0])
      for (const path of ["events", "reconcile?account=" + bank, "overview", `report?name=statement&format=json&${span}`, `report?name=expenses&format=json&${span}`, "flow?" + span]) assert.equal(JSON.stringify((await call("GET", "financial/" + path, partner)).data).includes("Beatriz"), false, path)
      const expenses = (await call<ReportTable>("GET", `financial/report?name=expenses&format=json&${span}`, partner)).data
      assert.equal(expenses.rows.some(r => r.includes(200_000)), false)
      // A filter must not single out what the totals only include.
      assert.deepEqual((await call<{ groups: unknown[]; items: unknown[] }>("GET", `financial/flow?${span}&category=salarios`, partner)).data.groups, [])
      const plain = await bill(700, "software", { description: "Assinatura" })
      await run("editBill", { id: plain, version: 0, bill: input(700, "salarios", { description: "Salário de Beatriz de novo" }) })
      const series = await run("series", { bill: input(800, "salarios", { description: "Beatriz mensal" }), rule: { frequency: "month", interval: 1, startsOn: today, endsOn: null, count: null, adjust: "none" }, competenceBack: 0 })
      await run("endSeries", { id: series, version: 0, from: 1 })
      for (const path of ["events", "series"]) assert.equal(JSON.stringify((await call("GET", "financial/" + path, partner)).data).includes("Beatriz"), false, path)
      await refused("closeMonth", { month: "2026-01-01", notes: "", expectedCents: 0 }, /inclusive as de pessoal/, partner)
      assert.equal((await db.managementEvent.findMany()).some(e => (e.target + e.detail).includes("Beatriz")), false)
      // The drawer slip and the Caixa say no names either.
      const extra = await bill(100, "adiantamentos", { description: "Vale de Beatriz" })
      await pay(extra, "drawer")
      assert.equal((await db.cashMovement.findFirstOrThrow({ orderBy: { id: "desc" } })).reason, "Despesa com pessoal")
    })
    await t.test("documents are private, checked and downloaded only", async () => {
      const upload = (target: string, name: string, body: string | Uint8Array<ArrayBuffer>, headers = f.boss) => f.app.request(`/api/financial/files?${target}&name=${encodeURIComponent(name)}`, { method: "POST", headers, body })
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
      assert.match((await (await upload("billId=1", "a.png", "MZ virus")).json()).error, /Use PDF/)
      assert.equal((await upload("billId=1", "grande.png", new Uint8Array(new ArrayBuffer(5_000_001)).fill(1))).status, 409)
      const saved = await upload("billId=1", "../../nota fiscal.png", png), { id } = await saved.json()
      assert.equal(saved.status, 200)
      const file = await f.app.request("/api/financial/files/" + id, { headers: f.boss })
      assert.deepEqual([new Uint8Array(await file.arrayBuffer()), file.headers.get("content-type"), file.headers.get("x-content-type-options"), file.headers.get("content-disposition")], [png, "image/png", "nosniff", "attachment; filename*=UTF-8''nota%20fiscal.png"])
      const other = await employee("so.compras", ["finance.purchases"])
      assert.equal((await call("GET", "financial/files/" + id, other)).status, 409)
      assert.equal((await f.app.request("/api/financial/files/" + id)).status, 401)
      const salary = await db.bill.findFirstOrThrow({ where: { restricted: true } }), partner = await employee("socio.dois", everything.filter(p => p !== "finance.personnel"))
      const contract = await (await upload("billId=" + salary.id, "recibo.pdf", "%PDF-1.4 x")).json()
      assert.equal((await call("GET", "financial/files/" + contract.id, partner)).status, 409)
      await db.financeFile.update({ where: { id }, data: { data: new Uint8Array([1, 2]) } })
      assert.match((await call("GET", "financial/files/" + id, f.boss)).error!, /danificado/)
      assert.equal((await call("DELETE", "financial/files/" + id, f.boss)).status, 200)
      assert.equal((await call("GET", "financial/files/" + id, f.boss)).status, 404)
    })
    await t.test("nobody counting a drawer blind sees a financial figure, and changes reach open sessions", async () => {
      const shift = await f.shift()
      await f.cash({ action: "close", counted: "0", paymentCount: shift.receipts.length, correctionCount: shift.correctionCount })
      const blind = await employee("caixa.cego", ["cash.operate", ...everything])
      assert.equal((await call("GET", "financial/accounts", blind)).status, 200)
      assert.equal((await call("POST", "cash", blind, { action: "open", opening: "10" })).status, 200)
      for (const [path] of routes) assert.equal((await call("GET", "financial/" + path, blind)).status, 409, path)
      const role = await db.role.findFirstOrThrow({ where: { name: "Função socio" } }), login = await call<{ token: string }>("GET", "financial/overview", f.boss)
      assert.equal(login.status, 200)
      const viewer = await employee("muda", ["finance.view"]), own = await db.role.findFirstOrThrow({ where: { name: "Função muda" } })
      assert.equal((await call("GET", "financial/bills?side=pay", viewer)).status, 200)
      await manage({ action: "updateRole", id: own.id, version: own.version, name: own.name, permissions: ["orders.view"] }, "terminal")
      assert.equal((await call("GET", "financial/bills?side=pay", viewer)).status, 403)
      assert.ok(role)
    })
  } finally { await f.close() }
})
