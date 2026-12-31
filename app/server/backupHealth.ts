import type { BackupHealth } from "../src/backups.ts"
import { copyRecord, labels, latestCurrent, listBackups } from "./backups.ts"
import { dueBackup, readSchedule } from "./backupSchedule.ts"
import { outsideStatus } from "./outside.ts"
import { rehearsalStatus } from "./rehearsal.ts"
import { dailyFailed } from "./restore.ts"

/** Reads only files of this computer, never the folder outside, which a disconnected drive could hold up. */
export function backupHealth(now: number, demo: boolean): BackupHealth | "unavailable" {
  try {
    const copies = listBackups(), saved = copyRecord()
    const automatic = copies.find(copy => copy.kind === "automatic"), latest = latestCurrent(copies)
    const { schedule, damaged } = readSchedule()
    const hourly = !demo && schedule.mode !== "daily"
    // Allow ten minutes to finish the slot, even when a manual operation was already running.
    const hourlyOverdue = hourly && process.uptime() > 600 && dueBackup(copies, schedule, now - 600_000) === labels.hourly
    const overdue = !demo && process.uptime() > 600 && (!automatic || now - Date.parse(automatic.createdAt) > 25 * 3600_000)
    return { rehearsal: rehearsalStatus(), latest: latest?.createdAt ?? null, latestTested: !!latest && saved.tested?.name === latest.name, attempt: saved.last ?? null,
      daily: !demo, dailyFailed: dailyFailed(), overdue, seconds: saved.tested?.seconds ?? null, outside: outsideStatus(now),
      ...(damaged ? { scheduleDamaged: true } : {}), ...(hourlyOverdue ? { hourlyOverdue: true } : {}),
      ...(hourly && saved.hourly?.problem && (!automatic || Date.parse(automatic.createdAt) < Date.parse(saved.hourly.at)) ? { hourlyFailed: true } : {}) }
  } catch { return "unavailable" }
}
