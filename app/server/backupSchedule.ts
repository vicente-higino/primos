import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import type { BackupCopy, BackupSchedule } from "../src/backups.ts"
import { financialDate } from "../src/finance.ts"
import { BackupError, databaseName, labels, latestCurrent } from "./backups.ts"
import { dataDirectory } from "./paths.ts"

const time = z.iso.time({ precision: -1 })
export const scheduleInput = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("daily") }),
  z.strictObject({ mode: z.literal("hourly") }),
  z.strictObject({ mode: z.literal("window"), start: time, end: time }),
]).refine(value => value.mode !== "window" || value.start !== value.end)

// Local to this installation. An imported database cannot bring its backup policy with it.
const file = () => join(dataDirectory, databaseName() + "-horarios.json")
export function readSchedule(): { schedule: BackupSchedule; damaged: boolean } {
  try {
    return { schedule: scheduleInput.parse(JSON.parse(readFileSync(file(), "utf8"))), damaged: false }
  } catch (error) {
    const damaged = (error as NodeJS.ErrnoException).code !== "ENOENT"
    return { schedule: { mode: damaged ? "daily" : "hourly" }, damaged }
  }
}

export function saveSchedule(schedule: BackupSchedule) {
  const path = file()
  try {
    writeFileSync(path + ".part", JSON.stringify(schedule), { mode: 0o600, flush: true })
    renameSync(path + ".part", path)
  } catch { throw new BackupError("Não foi possível salvar o horário. Confira o disco e tente de novo.") }
}

const clock = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

/** One catch-up, never a backlog. A daily copy in the same slot already covers it.
 * The last slot is closing time, even when the last hour is short or the server was off. */
export function dueBackup(copies: BackupCopy[], schedule: BackupSchedule, now: number) {
  const daily = copies.find(copy => copy.kind === "automatic")
  if (!daily || financialDate(Date.parse(daily.createdAt)) !== financialDate(now)) return labels.auto
  // Even the latest automatic copy may belong to an empty replacement PC. Protect the restored data on the next tick.
  if (!latestCurrent(copies)) return labels.auto
  if (schedule.mode === "daily") return
  const start = schedule.mode === "window" ? minutes(schedule.start) : 0
  const length = schedule.mode === "window" ? (minutes(schedule.end) - start + 1440) % 1440 : 1440
  const elapsed = (minutes(clock.format(now)) - start + 1440) % 1440
  const since = elapsed >= length ? elapsed - length : elapsed % 60
  const due = (Math.floor(now / 60_000) - since) * 60_000
  const latest = copies.find(copy => copy.kind === "automatic" || copy.kind === "hourly")!
  if (Date.parse(latest.createdAt) < due) return labels.hourly
}
