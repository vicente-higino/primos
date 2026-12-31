import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { includedMigrations } from "./copyData.ts"
import { db } from "./db.ts"
import { appDirectory, dataDirectory, portTaken, programsDirectory, version } from "./paths.ts"

/*
 * A new version proves itself before it takes orders. While the installer (installer/PrimosService.cs) may still go back to
 * the previous version and its data, this server reads its database and answers only the installer. Nothing is recorded,
 * printed, charged or sent, so going back loses nothing and repeats nothing. The installer writes "opened" in its list of
 * steps, and only then does the rest of the server start.
 */
const stepsFile = join(programsDirectory, "update-steps.txt")
/** The installer asks twice a second. If it is gone, the restaurant opens anyway: the file below keeps its data. */
const patience = Number(process.env.PRIMOS_TEST === "1" && process.env.PRIMOS_TRIAL_WAIT || 180_000)

/** Whether this version is being tried and was not let open yet. Lines are only added, and an unfinished one does not count. */
export function onTrial(text: string, own: string) {
  const lines = text.split("\n").slice(0, -1)
  return lines.length > 1 && lines.at(-1) === "trying" && !lines.includes("opened") && lines[0].toLowerCase() !== own.toLowerCase()
}

function waiting() {
  try { return onTrial(readFileSync(stepsFile, "utf8"), join(programsDirectory, "versions", version)) }
  catch (error) { return (error as NodeJS.ErrnoException).code !== "ENOENT" }
}

/** Fails when this version could not work: a change of the database left out, tables it cannot read, or missing screens. */
async function prove() {
  const rows = await db.$queryRaw<{ name: string }[]>`SELECT migration_name AS name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`
  const missing = includedMigrations().filter(name => !rows.some(row => row.name === name))
  if (missing.length) throw new Error("A base não recebeu todas as mudanças desta versão: " + missing.join(", "))
  await Promise.all([db.order.findFirst(), db.payment.findFirst(), db.staff.findFirst(), db.printJob.findFirst(), db.menuRevision.findFirst(), db.cashShift.findFirst()])
  if (!existsSync(join(appDirectory, "dist", "index.html"))) throw new Error("Faltam as telas desta versão.")
}

/** Returns at once unless an update is waiting for this version's proof. */
export async function untilOpened(host: string, port: number) {
  if (!process.env.PRIMOS_HOME) return
  const trial = waiting()
  if (trial) {
    await prove()
    const server = createServer((request, response) => {
      const health = request.url === "/api/health"
      // Not a success, so screens and the shortcut go on waiting. The installer reads the words, in this order.
      const body = JSON.stringify(health ? { ok: false, trial: true, database: "connected", version } : { error: "O Primos está terminando de atualizar. Aguarde." })
      response.writeHead(503, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "retry-after": "2", connection: "close" }).end(body)
    })
    await new Promise<void>(done => {
      server.once("error", (error: NodeJS.ErrnoException) => {
        console.error("Could not listen:", error.message)
        process.exit(error.code === "EADDRINUSE" || error.code === "EACCES" ? portTaken : 1)
      })
      server.listen(port, host, done)
    })
    console.log("Versão nova conferida. Aguardando o instalador.")
    let closing = false
    const stop = () => { closing = true }
    process.once("SIGTERM", stop)
    for (const limit = Date.now() + patience; !closing && waiting() && Date.now() < limit;) await new Promise(done => setTimeout(done, 200))
    process.off("SIGTERM", stop)
    server.closeAllConnections()
    await new Promise(done => server.close(done))
    // Asked to close while it waited: the installer is going back.
    if (closing) { await db.$disconnect(); process.exit() }
  }
  // Read by the installer: from here on this version may hold orders that the saved data does not have.
  try { writeFileSync(join(dataDirectory, "version-in-use.txt"), version, { flush: true }) }
  catch (error) {
    // Without it the installer could take newer orders for old data. Failing now loses nothing yet.
    if (trial) throw error
    console.error("Version in use not recorded:", error instanceof Error ? error.message : error)
  }
}
