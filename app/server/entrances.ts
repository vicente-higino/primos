import { z } from "zod"
import { db } from "./db.ts"
import { normalize } from "../src/search.ts"
import { cepPattern, numberKey, savedDraft, type AddressDraft, type AddressMatch, type Street } from "../src/addresses.ts"
import type { Point } from "../src/areas.ts"
import type { Prisma } from "../generated/prisma/client.ts"

export const locality = z.object({
  street: z.string().trim().min(1).max(240), district: z.string().max(240), city: z.string().max(240),
})
export const addressParts = z.object({
  text: z.string().max(240), number: z.string().max(24), extra: z.string().max(80),
  match: locality.optional(), label: z.string().max(60).optional(),
  cep: z.string().regex(cepPattern).optional(),
})
export type AddressParts = z.infer<typeof addressParts>

/**
 * The parts of a delivery address. A saved customer address or repeated order used without
 * editing arrives with text and a pin only, so read the street, number and CEP back from its text.
 */
export function partsOf(input: { draft?: AddressDraft; address: string; point?: Point }): AddressParts | undefined {
  if (input.draft) return addressParts.safeParse(input.draft).data
  const parsed = savedDraft(input.address.trim(), input.point)
  return parsed.match ? addressParts.safeParse(parsed).data : undefined
}

function key(match: Street, number: string) {
  return JSON.stringify([match.street, match.district, match.city].map(normalize).concat(numberKey(number)))
}

export async function remember(match: Street, number: string, label: string,
  point: AddressMatch["point"], actor: string, deviceId: string) {
  // Newest revision per named entrance wins. Retain every prior position for audit.
  await db.deliveryEntrance.create({ data: {
    addressKey: key(match,number), label, latitude: point.lat, longitude: point.lng, actor, deviceId,
  } })
}

/**
 * Learns a house number's position from a delivery whose pin staff confirmed, so the
 * next order to that number starts there. Positions stay in the restaurant database.
 * Entrances saved by staff take precedence, and an unchanged position adds no row.
 */
export async function learn(tx: Prisma.TransactionClient, draft: Pick<AddressDraft, "match"|"number"|"label"> | undefined,
  point: Point | undefined, actor: string, deviceId: string) {
  const match = draft?.match
  if (!match || !point || draft.label || !match.district.trim() || !match.city.trim()
    || !draft.number.trim() || numberKey(draft.number) === "S/N") return
  const addressKey = key(match, draft.number)
  if (await tx.deliveryEntrance.findFirst({ where: { addressKey, origin: "staff" }, select: { id: true } })) return
  const last = await tx.deliveryEntrance.findFirst({ where: { addressKey, origin: "order" }, orderBy: { id: "desc" },
    select: { latitude: true, longitude: true } })
  if (last?.latitude === point.lat && last.longitude === point.lng) return
  await tx.deliveryEntrance.create({ data: {
    addressKey, label: "", origin: "order", latitude: point.lat, longitude: point.lng, actor, deviceId,
  } })
}

/** The CEP saved on the newest delivery to this street and number, if any. */
async function knownCep(match: Street, number: string) {
  const rows = await db.delivery.findMany({
    where: { AND: [
      { addressParts: { path: ["match", "street"], equals: match.street } },
      { addressParts: { path: ["match", "district"], equals: match.district } },
      { addressParts: { path: ["match", "city"], equals: match.city } },
      { addressParts: { path: ["number"], equals: number.trim() } },
    ] },
    orderBy: { order: { createdAt: "desc" } }, take: 5, select: { addressParts: true },
  })
  return rows.map(row => addressParts.safeParse(row.addressParts).data?.cep).find(cep => !!cep)
}

/** Adds the CEP of an earlier delivery to the first row of a number lookup. */
export async function withKnownCep(rows: AddressMatch[], number: string) {
  const [first] = rows
  if (!first || first.cep || !/^\d/.test(numberKey(number))) return rows
  const cep = await knownCep(first, number)
  return cep ? [{ ...first, cep }, ...rows.slice(1)] : rows
}

export async function confirmed(rows: AddressMatch[], number: string) {
  if (!number.trim() || !rows.length) return rows
  const saved = await db.deliveryEntrance.findMany({
    where: { addressKey: { in: rows.map(r => key(r,number)) } },
    orderBy: { id: "desc" }, distinct: ["addressKey","origin","label"],
    select: { addressKey:true, origin:true, label:true, latitude:true, longitude:true },
  })
  return rows.flatMap((row): AddressMatch[] => {
    const matches = saved.filter(s => s.addressKey === key(row,number))
    const staff = matches.filter(s => s.origin === "staff")
    if (staff.length) return staff.map(s => ({ ...row, number, source:"staff", label:s.label,
      point:{ lat:s.latitude, lng:s.longitude } }))
    const learned = matches.find(s => s.origin === "order")
    return learned ? [{ ...row, number, source:"order", label:undefined,
      point:{ lat:learned.latitude, lng:learned.longitude } }] : [row]
  })
}
