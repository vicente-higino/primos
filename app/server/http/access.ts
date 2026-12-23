import { z } from "zod"
import { terminals } from "../../src/terminals.ts"
import { validPassword } from "../manager.ts"
import { station } from "./common.ts"

export const loginInput = z.object({
  login: z.string().regex(/^[a-z0-9._-]{2,32}$/),
  secret: z.string().max(128),
})

export const setupInput = loginInput.extend({ secret: z.string().refine(validPassword) })

export const passwordInput = z.object({ secret: z.string().max(128), password: z.string().refine(validPassword) })

export const dedicatedInput = z.object({
  deviceName: z.string().trim().min(1).max(60),
  assignment: z.union([z.enum(terminals), station]),
  /** A kitchen screen may show more stations than the one in `assignment`. */
  otherStations: z.array(station).max(24).default([]),
})
