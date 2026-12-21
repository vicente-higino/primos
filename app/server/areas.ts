import { isDeepStrictEqual } from "node:util"
import type { Prisma } from "../generated/prisma/client.ts"
import { initialPlan, validPolygon, type Area, type DeliveryPlan } from "../src/areas.ts"
import { normalize } from "../src/search.ts"
import { adoptIds } from "./copyIds.ts"
import { db } from "./db.ts"
import { DeliveryError } from "./delivery.ts"

export async function deliveryPlan(tx: Prisma.TransactionClient = db): Promise<DeliveryPlan> {
  const plan = await tx.deliveryPlan.findFirst({ orderBy: { version: "desc" } })
  return plan ? { version: plan.version, feeCents: plan.feeCents, minutes: plan.minutes, areas: plan.areas as Area[] } : initialPlan
}

function validFee(n: unknown): n is number { return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 999999 }
function validTime(n: unknown): n is number { return typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 1440 }

/** Fee, time and areas ready to publish as a new version of the plan. */
function checked({ feeCents, minutes, areas }: { feeCents?: unknown; minutes?: unknown; areas?: unknown }) {
  if (!validFee(feeCents) || !validTime(minutes) || !Array.isArray(areas) || areas.length > 100)
    throw new DeliveryError("Confira a taxa e o prazo padrão.")
  const names = new Set<string>()
  const ids = new Set<string>()
  const saved = areas.map((a: Area): Area => {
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
  return { feeCents, minutes, areas: saved }
}

const lockService = (tx: Prisma.TransactionClient) => tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`

export function publishAreas(body: Record<string, unknown>, audit: { actor: string; deviceId: string }) {
  return db.$transaction(async tx => {
    await lockService(tx)
    const plan = await deliveryPlan(tx)
    if (body.version !== plan.version) throw new DeliveryError("Outra tela alterou as áreas. Reabra o editor.")
    const next = checked(body)
    if (plan.areas.some(a => !next.areas.some(b => b.id === a.id))) throw new DeliveryError("Desative a área para retirar da venda.")
    await tx.deliveryPlan.create({ data: { version: plan.version + 1, ...next, ...audit } })
  })
}

/**
 * Publishes the plan of another copy of Primos as a new version. An area with the same name keeps the ID it has here,
 * and areas only this computer has stay, inactive.
 */
export async function importAreas(tx: Prisma.TransactionClient, copy: { feeCents: number; minutes: number; areas: unknown }, audit: { actor: string; deviceId: string }) {
  await lockService(tx)
  const plan = await deliveryPlan(tx)
  const incoming = checked(copy)
  const ids = adoptIds(incoming.areas, plan.areas, area => normalize(area.name))
  const areas = incoming.areas.map(area => ({ ...area, id: ids.get(area.id)! }))
  const absent = plan.areas.filter(area => !areas.some(a => a.id === area.id))
  if (areas.length + absent.length > 100) throw new DeliveryError("As áreas da cópia e as deste computador passam de 100.")
  const next = checked({ ...incoming, areas: [...areas, ...absent.map(area => ({ ...area, active: false }))] })
  const changed = !isDeepStrictEqual(next, { feeCents: plan.feeCents, minutes: plan.minutes, areas: plan.areas })
  if (changed) await tx.deliveryPlan.create({ data: { version: plan.version + 1, ...next, ...audit } })
  const active = (list: Area[]) => list.filter(area => area.active)
  return { current: active(plan.areas).length, copy: active(areas).length, changed,
    defaults: next.feeCents !== plan.feeCents || next.minutes !== plan.minutes,
    altered: areas.filter(area => plan.areas.some(a => a.id === area.id && !isDeepStrictEqual(a, area))).map(area => area.name),
    added: areas.filter(area => !plan.areas.some(a => a.id === area.id)).map(area => area.name),
    retired: active(absent).map(area => area.name) }
}
