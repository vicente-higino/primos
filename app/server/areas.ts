import type { Prisma } from "../generated/prisma/client.ts"
import { initialPlan, validPolygon, type Area, type DeliveryPlan } from "../src/areas.ts"
import { normalize } from "../src/search.ts"
import { db } from "./db.ts"
import { DeliveryError } from "./delivery.ts"

export async function deliveryPlan(tx: Prisma.TransactionClient = db): Promise<DeliveryPlan> {
  const plan = await tx.deliveryPlan.findFirst({ orderBy: { version: "desc" } })
  return plan ? { version: plan.version, feeCents: plan.feeCents, minutes: plan.minutes, areas: plan.areas as Area[] } : initialPlan
}

function validFee(n: unknown): n is number { return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 999999 }
function validTime(n: unknown): n is number { return typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 1440 }

export function publishAreas(body: Record<string, unknown>, audit: { actor: string; deviceId: string }) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
    const plan = await deliveryPlan(tx)
    if (body.version !== plan.version) throw new DeliveryError("Outra tela alterou as áreas. Reabra o editor.")
    const { feeCents, minutes, areas } = body
    if (!validFee(feeCents) || !validTime(minutes) || !Array.isArray(areas) || areas.length > 100)
      throw new DeliveryError("Confira a taxa e o prazo padrão.")
    const names = new Set<string>()
    const ids = new Set<string>()
    const saved = areas.map((a: Area) => {
      if (!a || typeof a.name !== "string" || !a.name.trim() || a.name.length > 80 || typeof a.id !== "string" ||
          !/^[\w-]{1,100}$/.test(a.id) || a.id === "default" || typeof a.active !== "boolean" ||
          names.has(normalize(a.name)) || ids.has(a.id) || !validPolygon(a.points) ||
          (a.feeCents !== null && !validFee(a.feeCents)) || (a.minutes !== null && !validTime(a.minutes)))
        throw new DeliveryError("Confira nomes únicos, limites do mapa, taxas e prazos.")
      names.add(normalize(a.name))
      ids.add(a.id)
      return { id: a.id, name: a.name.trim(), active: a.active, feeCents: a.feeCents, minutes: a.minutes,
        points: a.points.map(({lat,lng}) => ({lat,lng})) }
    })
    if (plan.areas.some(a => !ids.has(a.id))) throw new DeliveryError("Desative a área para retirar da venda.")
    await tx.deliveryPlan.create({ data: { version: plan.version + 1, feeCents, minutes, areas: saved, ...audit } })
  })
}
