import { z } from "zod"
import { stations } from "../../src/domain.ts"
import { terminals } from "../../src/terminals.ts"

// Check the code before validating device assignments so malformed attempts
// still count toward the existing IP throttle.
export const pairingCodeInput = z.object({ pairingCode: z.string() })
export const assignmentInput = z.object({
  station: z.enum(stations).nullish(),
  terminal: z.enum(terminals).nullish(),
  deviceName: z.string().trim().catch("").transform(name => name.slice(0, 60) || "Dispositivo"),
}).refine(input => !(input.station && input.terminal))

export const loginInput = z.object({
  login: z.string().regex(/^[a-z0-9._-]{2,32}$/),
  secret: z.string().max(128),
})

export const dedicatedInput = z.object({
  deviceName: z.string().trim().min(1).max(60),
  assignment: z.enum([...stations, ...terminals]),
})
