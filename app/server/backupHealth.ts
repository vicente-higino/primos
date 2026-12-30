import type { BackupHealth } from "../src/backups.ts"
import { copyRecord, listBackups } from "./backups.ts"
import { outsideStatus } from "./outside.ts"
import { rehearsalStatus } from "./rehearsal.ts"
import { dailyFailed } from "./restore.ts"

/** Reads only files of this computer, never the folder outside, which a disconnected drive could hold up. */
export function backupHealth(now: number, demo: boolean): BackupHealth | "unavailable" {
  try {
    const copies = listBackups(), saved = copyRecord()
    const automatic = copies.find(copy => copy.kind === "automatic"), latest = copies.find(copy => copy.kind !== "imported")
    // The first check runs a minute after starting, then every half hour.
    const overdue = !demo && process.uptime() > 600 && (!automatic || now - Date.parse(automatic.createdAt) > 25 * 3600_000)
    return { rehearsal: rehearsalStatus(), latest: latest?.createdAt ?? null, latestTested: !!latest && saved.tested?.name === latest.name, attempt: saved.last ?? null,
      daily: !demo, dailyFailed: dailyFailed(), overdue, seconds: saved.tested?.seconds ?? null, outside: outsideStatus(now) }
  } catch { return "unavailable" }
}
