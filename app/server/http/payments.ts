import { z } from "zod"
import { toCsv } from "../../src/csv.ts"
import { financialDate, validPeriod } from "../../src/finance.ts"
import { groups, kinds, origins, type Group, type Kind, type Origin } from "../../src/onlinePayments.ts"
import { icons, openCategories, placeList, type IconName, type Place } from "../../src/payments.ts"
import { approve } from "../approval.ts"
import { ordersChanged } from "../live.ts"
import { changePayments, paymentConfig, paymentSettings } from "../payments/config.ts"
import { connectMachine, machines } from "../payments/machines.ts"
import { changeCourtesy } from "../payments/courtesy.ts"
import { changeCredit, creditAccounts, creditStatement } from "../payments/credit.ts"
import { allReceivables, changeSettlement, receivables, settlements } from "../payments/receivables.ts"
import { checkOnlinePayment, onlinePayment, onlinePayments } from "../store/ledger.ts"
import { key, method, money, version } from "./common.ts"
import { forbidden, operator, parse, readJson, type Api } from "./context.ts"

const line = (max: number) => z.string().max(max).transform(value => value.trim().replace(/\s+/g, " "))
const name = (max = 40) => line(max).pipe(z.string().min(2))
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,39}$/)
const ids = z.array(id).max(60).refine(list => new Set(list).size === list.length)
const state = z.enum(["active", "inactive", "archived"])
const notes = z.string().trim().max(500)
const day = z.iso.date().refine(value => value >= "2020-01-01" && value <= "2100-01-01")
const row = { id: id.optional(), version: version.optional() }
const change = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("saveMethod"), ...row, fields: z.strictObject({
    name: name(), receiptName: name(20), icon: z.enum(Object.keys(icons) as IconName[]), category: z.enum([...openCategories, "cash", "customerCredit"]),
    accountId: id.nullable(), terminalRequired: z.boolean(), confirm: z.boolean(), roleIds: z.array(key).max(100), notes, terminalIds: ids,
    ...Object.fromEntries(placeList.map(place => [place, z.boolean()])) as Record<Place, z.ZodBoolean> }) }),
  z.strictObject({ action: z.literal("methodState"), id, version, state }),
  z.strictObject({ action: z.literal("duplicateMethod"), id, name: name() }),
  z.strictObject({ action: z.literal("orderMethods"), ids }),
  z.strictObject({ action: z.literal("saveTerminal"), ...row, fields: z.strictObject({ name: name(), provider: line(40), identifier: line(60), notes, accountId: id.nullable(), methodIds: ids }) }),
  z.strictObject({ action: z.literal("terminalState"), id, version, state }),
  z.strictObject({ action: z.literal("saveAccount"), ...row, fields: z.strictObject({ name: name(), institution: line(40), notes }) }),
  z.strictObject({ action: z.literal("accountState"), id, version, state }),
  z.strictObject({ action: z.literal("addFee"), methodId: id, terminalId: id.nullable(), effectiveFrom: day, rule: z.strictObject({
    percent: z.string().max(10), fixed: money, settlementDays: z.int().min(0).max(365), businessDays: z.boolean(), refundable: z.boolean() }).nullable() }),
  z.strictObject({ action: z.literal("removeFee"), id: key }),
  z.strictObject({ action: z.literal("courtesies"), enabled: z.boolean() }),
])

const filter = { method: method.optional(), terminal: id.optional(), account: id.optional(), from: day.optional(), to: day.optional() }
const offset = z.coerce.number().int().nonnegative().max(1_000_000).default(0)
const receivableQuery = z.strictObject({ view: z.enum(["overdue", "today", "upcoming"]), ...filter, offset })
const settlementQuery = z.strictObject({ account: filter.account, from: filter.from, to: filter.to, offset })
const cents = z.int().min(0).max(9_999_999_999)
const signed = z.int().min(-9_999_999_999).max(9_999_999_999)
const nonzero = signed.refine(value => value !== 0)
const request = { requestId: z.uuid().optional() }
const settlement = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("settle"), ...request, paymentIds: z.array(key).min(1).max(500), expectedCents: signed, receivedCents: cents, receivedOn: day, note: z.string().max(400) }),
  z.strictObject({ action: z.literal("adjust"), ...request, id: key, amountCents: nonzero, on: day, reason: z.string().max(400) }),
  z.strictObject({ action: z.literal("cancel"), ...request, id: key, reason: z.string().max(400) }),
])
const keys = <T extends string>(list: Record<T, string>) => Object.keys(list) as [T, ...T[]]
const onlineFilter = z.strictObject({ from: day, to: day, group: z.enum(keys<Group>(groups)), origin: z.enum(["all", ...keys<Origin>(origins)]), kind: z.enum(["all", ...keys<Kind>(kinds)]), search: z.string().max(80), offset: z.int().min(0).max(1_000_000) })
  .refine(f => validPeriod(f.from, f.to, financialDate(Date.now())))
const chargePath = z.strictObject({ id: z.uuid() })
const customerPath = z.object({ id: z.coerce.number().pipe(key) })
const credit = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("terms"), customerId: key, version: version.optional(), limit: money, dueDays: z.int().min(0).max(365) }),
  z.strictObject({ action: z.literal("block"), customerId: key, version, blocked: z.boolean() }),
  z.strictObject({ action: z.literal("adjust"), ...request, customerId: key, amountCents: nonzero, expectedDebtCents: signed, reason: z.string().max(400) }),
])
const order = { ...request, orderId: z.string().min(1).max(100), revision: version, reason: z.string().max(400),
  approval: z.object({ login: z.string().max(32), pin: z.string().regex(/^\d{4,8}$/) }).optional() }
const courtesy = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("grant"), ...order, amountCents: cents.min(1), expectedDueCents: cents }),
  z.strictObject({ action: z.literal("revoke"), ...order }),
])

export function registerPayments(app: Api) {
  app.get("/api/payments", async c => {
    const { access } = operator(c, "payments.manage", true)
    return c.json(await paymentSettings(access["payments.fees"]))
  })
  app.post("/api/payments", async c => {
    const { actor, deviceId, access } = operator(c, "payments.manage", true)
    const command = parse(change, await readJson(c), "Confira os campos.")
    if ((command.action === "addFee" || command.action === "removeFee") && !access["payments.fees"]) forbidden()
    const result = await changePayments(command, { actor, deviceId })
    ordersChanged()
    return c.json({ ...result, settings: await paymentSettings(access["payments.fees"]) })
  })

  // Asks Mercado Pago which machines the account has.
  app.get("/api/payments/machines", async c => {
    operator(c, "payments.manage", true)
    return c.json({ machines: await machines() })
  })
  app.post("/api/payments/machines", async c => {
    const { actor, deviceId, access } = operator(c, "payments.manage", true)
    const result = await connectMachine(parse(z.strictObject({ terminalId: id, version, machineId: z.string().min(1).max(100).nullable() }), await readJson(c), "Escolha a maquininha."), { actor, deviceId })
    ordersChanged()
    return c.json({ ...result, settings: await paymentSettings(access["payments.fees"]) })
  })

  app.get("/api/payments/receivables", async c => {
    operator(c, "payments.reconcile", true)
    const { view, offset, ...rest } = parse(receivableQuery, c.req.query(), "Confira os filtros.")
    return c.json(await receivables(view, rest, offset))
  })
  app.get("/api/payments/receivables/csv", async c => {
    operator(c, "payments.reconcile", true)
    const rows = await allReceivables(parse(z.strictObject(filter), c.req.query(), "Confira os filtros."))
    const br = (value: string) => value.split("-").reverse().join("/")
    const csv = toCsv([["Previsão", "Data da venda", "Pedido", "Forma", "Maquininha", "Conta", "Bruto", "Devolvido", "Taxa", "Líquido esperado"],
      ...rows.map(r => [br(r.settlesOn), br(financialDate(Date.parse(r.paidAt))), r.order ?? "Fiado", r.name, r.terminal, r.account, r.gross / 100, r.refunded / 100, r.fee / 100, r.net / 100])])
    return c.body(csv, 200, { "content-type": "text/csv; charset=utf-8" })
  })
  app.get("/api/payments/settlements", async c => {
    operator(c, "payments.reconcile", true)
    const { offset, ...rest } = parse(settlementQuery, c.req.query(), "Confira os filtros.")
    return c.json(await settlements(rest, offset))
  })
  app.post("/api/payments/settlements", async c => {
    const { actor, deviceId } = operator(c, "payments.reconcile", true)
    await changeSettlement(parse(settlement, await readJson(c), "Confira os valores e as datas."), { actor, deviceId })
    ordersChanged()
    return c.json({ ok: true })
  })

  // By POST, since the search may hold a customer's name. It only reads.
  app.post("/api/payments/online", async c => {
    const { access } = operator(c, ["payments.manage", "payments.reconcile"], true)
    const { offset, ...filter } = parse(onlineFilter, await readJson(c), "Confira o período e os filtros.")
    return c.json(await onlinePayments(filter, offset, access["orders.refund"]))
  })
  app.get("/api/payments/online/:id", async c => {
    const { access } = operator(c, ["payments.manage", "payments.reconcile"], true)
    const found = await onlinePayment(parse(chargePath, c.req.param(), "Pagamento inválido.").id, access["payments.fees"] || access["payments.reconcile"])
    return found ? c.json(found) : c.json({ error: "Pagamento não encontrado." }, 404)
  })
  app.post("/api/payments/online/:id/check", async c => {
    operator(c, ["payments.manage", "payments.reconcile"], true)
    const found = await checkOnlinePayment(parse(chargePath, c.req.param(), "Pagamento inválido.").id)
    return found ? c.json(found) : c.json({ error: "Pagamento não encontrado." }, 404)
  })

  app.get("/api/credit", async c => {
    operator(c, ["credit.view", "credit.manage"])
    return c.json({ enabled: (await paymentConfig()).methods.some(m => m.category === "customerCredit" && m.active), accounts: await creditAccounts() })
  })
  app.get("/api/credit/:id", async c => {
    operator(c, ["credit.view", "credit.manage"])
    // Null for a customer without an account yet, so the screen can offer to open one.
    return c.json({ account: await creditStatement(parse(customerPath, c.req.param(), "Cliente inválido.").id) })
  })
  // Whoever receives in the Caixa sees only what this sale needs.
  app.get("/api/credit/:id/available", async c => {
    operator(c, ["cash.operate", "cash.allShifts", "credit.view"])
    const account = await creditStatement(parse(customerPath, c.req.param(), "Cliente inválido.").id)
    return c.json({ account: account && { name: account.name, limit: account.limit, balance: account.balance, available: account.available, overdue: account.overdue, blocked: account.blocked, dueDays: account.dueDays } })
  })
  app.post("/api/credit", async c => {
    const { actor, deviceId } = operator(c, "credit.manage", true)
    await changeCredit(parse(credit, await readJson(c), "Confira o limite, o prazo e o motivo."), { actor, deviceId })
    ordersChanged()
    return c.json({ ok: true })
  })

  app.post("/api/courtesies", async c => {
    const { actor, deviceId, access } = operator(c, ["orders.courtesy", "cash.operate", "cash.allShifts"])
    const { approval, ...command } = parse(courtesy, await readJson(c), "Confira o valor e o motivo.")
    let approvedBy: string | undefined
    if (!access["orders.courtesy"]) {
      if (!approval) forbidden()
      approvedBy = await approve(approval, "orders.courtesy", actor, deviceId)
    }
    await changeCourtesy(command, { actor, deviceId }, approvedBy)
    ordersChanged()
    return c.json({ ok: true })
  })
}
