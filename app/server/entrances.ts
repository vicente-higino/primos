import { z } from "zod"
import { db } from "./db.ts"
import { normalize } from "../src/search.ts"
import { numberKey, type AddressMatch, type Street } from "../src/addresses.ts"

export const locality = z.object({
  street: z.string().trim().min(1).max(240), district: z.string().max(240), city: z.string().max(240),
})
export const addressParts = z.object({
  text: z.string().max(240), number: z.string().max(24), extra: z.string().max(80),
  match: locality.optional(), label: z.string().max(60).optional(),
})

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

export async function confirmed(rows: AddressMatch[], number: string) {
  if (!number.trim() || !rows.length) return rows
  const saved = await db.deliveryEntrance.findMany({
    where: { addressKey: { in: rows.map(r => key(r,number)) } },
    orderBy: { id: "desc" }, distinct: ["addressKey","label"],
    select: { addressKey:true, label:true, latitude:true, longitude:true },
  })
  return rows.flatMap((row): AddressMatch[] => {
    const matches = saved.filter(s => s.addressKey === key(row,number))
    return matches.length ? matches.map(s => ({ ...row, number, source:"staff", label:s.label,
      point:{ lat:s.latitude, lng:s.longitude } })) : [row]
  })
}
