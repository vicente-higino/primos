import { z } from "zod"
import { exampleKinds, type ExampleKind } from "../../src/marketplace.ts"
import { accept, answer, cancel, dismiss, inbox, redo, release } from "../ifood/intake.ts"
import { customerCancels, customerChanges, example, isOffline, openDispute, place, refuseCancel, refusesCancel, setOffline, simulator } from "../ifood/simulator.ts"
import { isOnline, sync } from "../ifood/worker.ts"
import { ordersChanged } from "../live.ts"
import { version } from "./common.ts"
import { forbidden, InputError, operator, parse, readJson, type Api, type RequestContext } from "./context.ts"

const id = z.string().min(1).max(100)
const action = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("accept"), id, menuVersion: version, revision: z.int().nonnegative(), picks: z.array(z.strictObject({
    productId: id.optional(), choices: z.record(z.string().max(200), z.string().max(200)) })).max(100) }),
  z.strictObject({ action: z.literal("cancel"), id, code: z.string().min(1).max(40) }),
  z.strictObject({ action: z.literal("dismiss"), id }),
  z.strictObject({ action: z.literal("answer"), id, accept: z.boolean() }),
  z.strictObject({ action: z.literal("redo"), id }),
  z.strictObject({ action: z.literal("release"), id }),
  z.strictObject({ action: z.literal("example"), kind: z.enum(Object.keys(exampleKinds) as [ExampleKind, ...ExampleKind[]]) }),
  z.strictObject({ action: z.literal("offline"), offline: z.boolean() }),
  z.strictObject({ action: z.literal("customerCancel"), id }),
  z.strictObject({ action: z.literal("customerAsks"), id }),
  z.strictObject({ action: z.literal("customerChanges"), id }),
  z.strictObject({ action: z.literal("refuseCancel"), refuse: z.boolean() }),
])

function marketAccess(c: RequestContext) {
  const session = operator(c, "orders.view", true)
  if (c.var.device.station) forbidden()
  return session
}

async function reasons(orderId: string) {
  try { return await simulator.reasons(orderId) }
  catch { throw new InputError("Sem conexão com o iFood. Tente novamente quando ela voltar.", 409) }
}

/** Send, then read the simulated reply. Already saved, so a failure here is retried by the worker. */
const exchange = () => sync(simulator).then(() => sync(simulator)).catch(() => {})

/** Demo only: the provider behind these routes is the local simulator. */
export function registerMarketplace(app: Api) {
  app.get("/api/ifood", async c => {
    marketAccess(c)
    return c.json(await inbox({ online: isOnline(), simulatedOffline: isOffline(), simulatedRefusal: refusesCancel() }))
  })
  app.get("/api/ifood/:id/reasons", async c => {
    if (!marketAccess(c).access["orders.cancel"]) forbidden()
    return c.json(await reasons(parse(id, c.req.param("id"))))
  })
  app.post("/api/ifood", async c => {
    const { actor, access, deviceId } = marketAccess(c)
    const input = parse(action, await readJson(c), "Confira o pedido do iFood.")
    if (!access[["cancel", "answer", "redo"].includes(input.action) ? "orders.cancel" : "orders.create"]) forbidden()
    const audit = { actor, deviceId }
    let result: object = { ok: true }
    if (input.action === "accept") result = await accept(input.id, input, audit)
    else if (input.action === "cancel") {
      const reason = (await reasons(input.id)).find(r => r.code === input.code)
      if (!reason) throw new InputError("Escolha um motivo da lista.")
      await cancel(input.id, reason, audit)
      await exchange()
    } else if (input.action === "answer") {
      await answer(input.id, input.accept, audit)
      await exchange()
    } else if (input.action === "redo") await redo(input.id, audit)
    else if (input.action === "release") {
      if (!await release(input.id, audit)) throw new InputError("Este pedido já está na cozinha ou foi cancelado.", 409)
    } else if (input.action === "dismiss") await dismiss(input.id)
    else {
      if (input.action === "example") place(example(input.kind))
      else if (input.action === "offline") setOffline(input.offline)
      else if (input.action === "refuseCancel") refuseCancel(input.refuse)
      else if (input.action === "customerAsks") {
        if (!openDispute(input.id)) throw new InputError("Pedido simulado sem confirmação, encerrado ou já em negociação.", 409)
      } else if (input.action === "customerChanges") {
        if (!customerChanges(input.id)) throw new InputError("Pedido simulado encerrado.", 409)
      }
      else if (!customerCancels(input.id)) throw new InputError("Pedido simulado encerrado.", 409)
      // Only the simulation reads events early. A real connection keeps its 30-second interval.
      await sync(simulator)
    }
    ordersChanged()
    return c.json(result)
  })
}
