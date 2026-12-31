import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import type { CopyProblem } from "../src/backups.ts"

/*
 * How the last tries went, beside the copies, so that a restart does not turn a failure into silence. It holds times and
 * reasons only. A file that cannot be read counts as nothing known: it never makes a copy look good.
 */
const attempt = z.object({ at: z.iso.datetime(), problem: z.enum(["space", "tools", "failed"]).nullable() })
const shape = z.object({
  /** Any local copy, and the two automatic schedules. */
  last: attempt.optional().catch(undefined), daily: attempt.optional().catch(undefined),
  hourly: attempt.optional().catch(undefined),
  /** The copy of the last rehearsal that passed, and how long it took. */
  tested: z.object({ name: z.string(), seconds: z.number() }).optional().catch(undefined),
})
export type CopyRecord = z.infer<typeof shape>

export function readRecord(folder: string, database: string): CopyRecord {
  try { return shape.parse(JSON.parse(readFileSync(join(folder, database + "-situacao.json"), "utf8"))) } catch { return {} }
}
/** Never throws: with a full disk this fails too, and the copy itself is what matters. */
export function record(folder: string, database: string, changes: CopyRecord) {
  const file = join(folder, database + "-situacao.json")
  try {
    writeFileSync(file + ".part", JSON.stringify({ ...readRecord(folder, database), ...changes }), { mode: 0o600 })
    renameSync(file + ".part", file)
  } catch (error) { console.error("Copy record not saved:", error instanceof Error ? error.message : error) }
}
export const attemptNow = (problem: CopyProblem | null) => ({ at: new Date().toISOString(), problem })
