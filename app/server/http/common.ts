import { z } from "zod"
import { cents } from "../../src/cash.ts"

export const key = z.int().positive().max(2147483647)
export const version = z.int().nonnegative()
export const cursor = z.string().transform(Number).pipe(key).optional()
export const money = z.string().refine(value => cents(value) !== null)
/** Shape only. The payment settings are checked inside the transaction that uses it. */
export const method = z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,39}$/)
export const paidWith = { method, terminalId: z.string().max(40).optional(), confirmed: z.boolean().optional(), methodVersion: z.int().nonnegative().optional() }
export const source = z.enum(["Counter", "Kiosk", "WhatsApp", "iFood", "Phone", "Online"])
/** Shape only. Whoever assigns a station checks the list inside the same transaction. */
export const station = z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,39}$/)
export const point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
