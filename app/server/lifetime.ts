import { existsSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { dataDirectory } from "./paths.ts"

/*
 * Tells the owner when Primos came back after a power cut or a fault. A file exists while the server is open and goes when
 * it closes as asked; finding it at the start means that nobody asked. Only for the installed Primos: in development
 * every change restarts the server.
 */
const file = join(dataDirectory, "aberto"), installed = !!process.env.PRIMOS_HOME
let interrupted: number | null = null

export function opened(now = Date.now()) {
  if (!installed) return
  try {
    if (existsSync(file)) interrupted = now
    writeFileSync(file, new Date(now).toISOString())
  } catch (error) { console.error("Start not recorded:", error instanceof Error ? error.message : error) }
}
/** The server was asked to close. */
export function closing() {
  if (installed) try { rmSync(file, { force: true }) } catch { /* The next start says that it was interrupted, which is the safer mistake. */ }
}
/** When it came back, for a day. */
export const interruptedAt = (now: number) => interrupted !== null && now - interrupted < 86_400_000 ? new Date(interrupted).toISOString() : null
