import { z } from "zod"
import { cancelPayment, paymentState, recentOrders, startPayment, totemImage, totemView } from "../store/totem.ts"
import { version } from "./common.ts"
import { forbidden, parse, readJson, type Api, type RequestContext } from "./context.ts"

const text = z.string().max(200)
const payment = z.strictObject({
  id: z.uuid(), orderType: z.enum(["Dine in", "Pickup"]), card: z.boolean(), name: text, menuVersion: version, expectedCents: z.int().positive().max(100_000_000),
  lines: z.array(z.strictObject({ id: z.string().min(1).max(100), productId: z.string().min(1).max(100), quantity: z.int().min(1).max(99), changes: z.record(text, text), notes: z.string().max(140) })).min(1).max(60),
})
const path = z.object({ id: z.uuid() })

/** Only for a dedicated Totem, where nobody is signed in. It sees the public menu and its own payments. */
export function registerTotem(app: Api) {
  const device = (c: RequestContext) => c.var.device.terminal === "Kiosk" ? c.var.device.id : forbidden()
  const id = (c: RequestContext) => parse(path, c.req.param(), "Pagamento não encontrado.").id
  app.get("/api/totem", async c => { device(c); return c.json(await totemView()) })
  app.get("/api/totem/images/:id", async c => {
    device(c)
    const file = await totemImage(id(c), 640)
    return file ? c.body(new Uint8Array(file.data), 200, { "content-type": file.type, "cache-control": "private, max-age=86400" }) : c.notFound()
  })
  app.get("/api/totem/orders", async c => { device(c); return c.json(await recentOrders()) })
  app.post("/api/totem/payments", async c => { const by = device(c); return c.json(await startPayment(parse(payment, await readJson(c), "Confira os itens do pedido."), by), 201) })
  app.get("/api/totem/payments/:id", async c => c.json(await paymentState(id(c), device(c))))
  app.post("/api/totem/payments/:id/cancel", async c => c.json(await cancelPayment(id(c), device(c))))
}
