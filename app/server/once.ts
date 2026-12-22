import { createHash } from "node:crypto"
import type { Prisma } from "../generated/prisma/client.ts"
import { db } from "./db.ts"

type Tx = Prisma.TransactionClient

/** An id already used for another operation, by another employee or on another screen. */
export class RepeatError extends Error {}

/** Copies of one request wait here until the first commits or rolls back. Take it before any row lock. */
export const lockRequest = (tx: Tx, id: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))`

/**
 * True when this request was already committed, so the caller must change nothing. Otherwise records it in the
 * caller's transaction: a refused operation leaves no trace and may be sent again. Never pass a PIN or password.
 */
export async function repeated(tx: Tx, id: unknown, { actor, deviceId }: { actor: string; deviceId: string }, content: unknown) {
  if (typeof id !== "string") return false
  await lockRequest(tx, id)
  const request = createHash("sha256").update(JSON.stringify(content)).digest("hex")
  const saved = await tx.cashRequest.findUnique({ where: { id } })
  if (saved) {
    if (saved.actor !== actor || saved.deviceId !== deviceId || saved.request !== request)
      throw new RepeatError("Este registro já foi usado para outra operação.")
    return true
  }
  await tx.cashRequest.create({ data: { id, actor, deviceId, request } })
  return false
}

/** Whether this employee's request was committed. Waits for a copy still being processed. */
export function requestRecorded(id: string, actor: string) {
  return db.$transaction(async tx => {
    await lockRequest(tx, id)
    return !!await tx.cashRequest.findFirst({ where: { id, actor } })
  })
}
