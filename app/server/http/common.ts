import { z } from "zod"
import { cents } from "../../src/cash.ts"
import { stations } from "../../src/domain.ts"

export const key = z.int().positive().max(2147483647)
export const version = z.int().nonnegative()
export const cursor = z.string().transform(Number).pipe(key).optional()
export const money = z.string().refine(value => cents(value) !== null)
export const method = z.enum(["pix", "cash", "card"])
export const source = z.enum(["Counter", "Kiosk", "WhatsApp", "iFood", "Phone"])
export const station = z.enum(stations)
export const point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
