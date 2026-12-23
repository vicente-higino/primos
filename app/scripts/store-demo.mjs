// The online store to try by hand, with fictional data and codes shown here instead of sent by e-mail.
// It makes a database of its own in the temporary folder, thrown away at the end. No other database is opened.
import { execFileSync, spawn } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const folder = join(tmpdir(), "primos-loja-teste"), cluster = join(folder, "pg"), store = 5490, port = "15498"
const quiet = { stdio: "ignore", windowsHide: true }
const clean = () => {
  if (existsSync(join(cluster, "postmaster.pid"))) try { execFileSync("pg_ctl", ["-D", cluster, "-m", "immediate", "-w", "stop"], quiet) } catch { /* Ended together with this window. */ }
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
// Left behind when the window was closed.
clean()
const env = { ...process.env, PRIMOS_TEST: "1", PRIMOS_HOME: join(folder, "dados"), PRIMOS_STORE_TEST_PORT: String(store), PRIMOS_STORE_DEMO: "1", CHECKPOINT_DISABLE: "1",
  DATABASE_URL: `postgresql://postgres@127.0.0.1:${port}/verify_loja`, API_TLS_CERT_PATH: "", API_TLS_KEY_PATH: "" }
let child
try {
  console.log("Preparando a loja de teste…")
  // No password: it listens on this computer only and holds nothing real.
  execFileSync("initdb", ["-D", cluster, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--locale=C"], quiet)
  execFileSync("pg_ctl", ["-D", cluster, "-o", `-p ${port} -c listen_addresses=127.0.0.1`, "-l", join(folder, "pg.log"), "-w", "start"], quiet)
  execFileSync("createdb", ["-h", "127.0.0.1", "-p", port, "-U", "postgres", "verify_loja"], quiet)
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { ...quiet, env })
  child = spawn(process.execPath, ["tests/store/serve.ts"], { env, stdio: "inherit" })
  process.on("SIGINT", () => {}); process.on("SIGTERM", () => child.kill())
  await new Promise(done => child.once("exit", done))
} catch (error) {
  console.error("Não foi possível abrir a loja de teste. O PostgreSQL 17 precisa estar no PATH.", error.message)
  process.exitCode = 1
} finally { clean(); console.log("Loja de teste encerrada e apagada.") }
