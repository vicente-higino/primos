import { z } from "zod"
import { history, receiptItems, recordCash } from "../cash.ts"
import { charges, decideCharge, machineModes, startCharge } from "../payments/machines.ts"
import { requestRecorded } from "../once.ts"
import { courierStep, DeliveryConflict, dispatch, dispatchMany, freeCourierLogins, manageCourier } from "../delivery.ts"
import { ordersChanged } from "../live.ts"
import { chargeDecisions } from "../../src/machineCharge.ts"
import { cursor, key, method, money, paidWith, version } from "./common.ts"
import { forbidden, InputError, operator, parse, readJson, type Api } from "./context.ts"

const day = z.iso.date().refine(value => value >= "2000-01-01" && value <= "2100-12-31").optional()
const historyQuery = z.object({ before: cursor, who: z.string().min(1).max(60).optional(), from: day, to: day, difference: z.literal("1").optional() })
const receiptPath = z.object({ id: z.string().regex(/^\d{1,10}$/).transform(Number).pipe(key) })
const requestPath = z.object({ id: z.uuid() })
// Sent again with the same id, a committed operation is acknowledged and not repeated.
const request = { requestId: z.uuid().optional() }
const shift = { ...request, shiftId: key, correctionCount: version.optional() }
const cash = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open"), ...request, opening: money }),
  z.object({ action: z.literal("close"), ...shift, counted: money, paymentCount: version }),
  z.object({ action: z.literal("follow"), ...request, shiftId: key, kept: money.optional(), reason: z.string().max(400).optional() }),
  z.object({ action: z.literal("move"), ...shift, kind: z.enum(["deposit", "withdrawal"]), amount: money, reason: z.string() }),
  z.object({ action: z.literal("reverse"), ...shift, paymentId: key, completed: z.boolean(), reason: z.string() }),
  z.object({ action: z.literal("replace"), ...shift, paymentId: key, ...paidWith, tendered: money.optional(), reason: z.string() }),
  z.object({
    action: z.literal("pay"), ...request, shiftId: key, orderId: z.string(), ...paidWith, amountCents: z.int().positive().optional(), planned: method.optional(),
    revision: version.optional(), tendered: money.optional(), courierId: key.optional(), expectedDueCents: version.optional(),
  }),
  z.object({
    action: z.literal("settle"), ...request, shiftId: key, courierId: key,
    orders: z.array(z.object({ orderId: z.string(), revision: version })).min(1).max(50),
    terminals: z.record(method, z.string().max(40)).optional(), confirmed: z.boolean().optional(),
  }),
  z.object({ action: z.literal("repay"), ...request, shiftId: key, customerId: key, ...paidWith, tendered: money.optional(),
    amountCents: z.int().positive().max(99_999_999), expectedDebtCents: version }),
])
const machineCharge = z.strictObject({ id: z.uuid(), shiftId: key, orderId: z.string().min(1).max(100), ...paidWith, terminalId: z.string().min(1).max(40),
  amountCents: z.int().positive().optional(), revision: version.optional(), expectedDueCents: version })
const job = { orderId: z.string(), version }
const delivery = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), name: z.string() }),
  z.object({ action: z.literal("availability"), courierId: key, active: z.boolean() }),
  z.object({ action: z.literal("rename"), courierId: key, name: z.string() }),
  z.object({ action: z.literal("archive"), courierId: key, archived: z.boolean() }),
  z.object({ action: z.literal("assign"), ...job, courierId: key }),
  z.object({ action: z.literal("depart"), ...job, changeFloat: z.union([money, z.literal("")]).optional() }),
  z.object({ action: z.literal("pay"), courierId: key, amount: z.union([money, z.literal("")]) }),
  z.object({ action: z.literal("login"), courierId: key, login: z.string().max(60) }),
  z.object({ action: z.literal("deliver"), ...job, tendered: z.union([money, z.literal("")]).optional() }),
  z.object({ action: z.enum(["fail", "return"]), ...job, reason: z.string() }),
  z.object({ action: z.literal("batch"), step: z.enum(["assign", "depart", "undo", "unassign"]), courierId: key.optional(),
    orders: z.array(z.object({ ...job, changeFloat: z.union([money, z.literal("")]).optional() })).min(1).max(20) }),
])

const sent = { id: z.uuid(), owner: z.object({ login: z.string(), device: z.string() }), ...job,
  // Only tells when it happened, so an odd one is ignored instead of refusing the step.
  age: z.number().nonnegative().optional().catch(undefined) }
const courierInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("deliver"), ...sent, tendered: money.optional() }),
  z.object({ action: z.enum(["fail", "return"]), ...sent, reason: z.string().trim().min(1).max(240) }),
])

export function registerSettlement(app: Api) {
  app.get("/api/delivery/logins", async c => {
    operator(c, "delivery.couriers")
    return c.json(await freeCourierLogins())
  })
  app.post("/api/delivery", async c => {
    const { actor, deviceId, access } = operator(c, ["delivery.dispatch", "delivery.couriers", "delivery.own"])
    const input = await readJson(c)
    if (input && typeof input === "object" && "id" in input) {
      // From the courier's screen, which may repeat it. Always limited to their own deliveries.
      if (!access["delivery.own"]) forbidden()
      const step = courierInput.safeParse(input)
      if (!step.success) throw new DeliveryConflict("refused", "Registro inválido.")
      const { id, owner, ...rest } = step.data
      // Someone else signed in on this browser meanwhile. Not a conflict: the step waits for its owner.
      if (owner.login !== actor || owner.device !== deviceId) throw new InputError("Registro de outro acesso.", 403)
      const state = await courierStep(id, rest, { actor, deviceId })
      ordersChanged()
      return c.json({ ok: true, id, state })
    }
    const body = parse(delivery, input)
    if (body.action === "add" || body.action === "availability" || body.action === "rename" || body.action === "archive" || body.action === "pay" || body.action === "login") {
      if (!access["delivery.couriers"]) forbidden()
      await manageCourier(body, { actor, deviceId })
    } else if (access["delivery.dispatch"]) await (body.action === "batch" ? dispatchMany : dispatch)(body, { actor, deviceId })
    else if (access["delivery.own"] && body.action !== "batch") await dispatch(body, { actor, deviceId }, actor)
    else forbidden()
    ordersChanged()
    return c.json({ ok: true })
  })
  app.get("/api/cash/history", async c => {
    // Gestão reads closed shifts with reports.view; history() limits everyone else to their own.
    const { staff, access } = operator(c, ["cash.operate", "reports.view"])
    const { difference, ...filter } = parse(historyQuery, c.req.query(), "Confira os filtros.")
    return c.json(await history(staff, { ...filter, difference: !!difference }, access["reports.view"]))
  })
  app.get("/api/cash/receipts/:id/items", async c => {
    const { staff, access } = operator(c, ["cash.operate", "reports.view"])
    const { id } = parse(receiptPath, c.req.param(), "Recebimento inválido.")
    const items = await receiptItems(staff, id, access["reports.view"])
    return items ? c.json(items) : c.json({ error: "Recebimento indisponível." }, 404)
  })
  // A screen that lost the answer asks here before anyone is charged again.
  app.get("/api/cash/requests/:id", async c => {
    // Stock, purchases and the kitchen ask too. Each person learns only about their own records.
    if (!c.var.staff) forbidden()
    const actor = c.var.staff.login
    const { id } = parse(requestPath, c.req.param(), "Registro inválido.")
    return c.json({ recorded: await requestRecorded(id, actor) })
  })
  // Charges on a card machine. Whoever may receive may start, cancel and answer for one.
  app.get("/api/cash/machine-modes", async c => {
    operator(c, ["cash.operate", "cash.allShifts"])
    return c.json({ modes: await machineModes() })
  })
  app.get("/api/cash/machines", async c => {
    operator(c, ["cash.operate", "cash.allShifts"])
    return c.json({ charges: await charges(c.var.device.terminal === "Delivery") })
  })
  app.post("/api/cash/machines", async c => {
    const { staff, deviceId } = operator(c, ["cash.operate", "cash.allShifts"])
    const { id, ...body } = parse(machineCharge, await readJson(c), "Confira o valor da cobrança.", 409)
    await startCharge(id, { action: "pay", ...body }, staff, deviceId, c.var.device.terminal)
    ordersChanged()
    return c.json({ ok: true }, 201)
  })
  app.post("/api/cash/machines/:id", async c => {
    const { staff, deviceId } = operator(c, ["cash.operate", "cash.allShifts"])
    const { id } = parse(requestPath, c.req.param(), "Cobrança inválida."), { action } = parse(z.strictObject({ action: z.enum(chargeDecisions) }), await readJson(c))
    await decideCharge(id, action, staff, deviceId, c.var.device.terminal)
    ordersChanged()
    return c.json({ ok: true })
  })
  app.post("/api/cash", async c => {
    const { staff, deviceId, access } = operator(c, ["cash.operate", "cash.allShifts"])
    const body = parse(cash, await readJson(c), "Confira a operação e os valores em reais.", 409)
    if ((body.action === "move" || body.action === "reverse" || body.action === "replace") && !access["cash.correct"]) forbidden()
    if (body.action === "repay" && !access["credit.view"]) forbidden()
    const { terminal } = c.var.device
    if (terminal === "Delivery" && body.action !== "pay" && body.action !== "settle") forbidden()
    await recordCash(body, staff, deviceId, terminal)
    ordersChanged()
    return c.json({ ok: true })
  })
}
