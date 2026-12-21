import { z } from "zod"
import { stations } from "../../src/domain.ts"
import { terminals } from "../../src/terminals.ts"
import { validPassword } from "../manager.ts"

export const loginInput = z.object({
  login: z.string().regex(/^[a-z0-9._-]{2,32}$/),
  secret: z.string().max(128),
})

export const setupInput = loginInput.extend({ secret: z.string().refine(validPassword) })

export const dedicatedInput = z.object({
  deviceName: z.string().trim().min(1).max(60),
  assignment: z.enum([...stations, ...terminals]),
})
