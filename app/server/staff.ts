import { db } from "./db.ts"
import { manage } from "./manager.ts"

async function run() {
  const [action, login, role] = process.argv.slice(2)
  if (action === "list") {
    console.table(await db.staff.findMany({ select: { login: true, role: true, enabled: true } }))
    return
  }
  if (!["add", "reset", "disable"].includes(action)) throw new Error("Use add, list, reset ou disable.")
  const { secret } = await manage({ action, login, role }, "terminal")
  if (!secret) return console.log("Conta desativada.")
  console.log("Senha individual (exibida uma vez): " + secret)
}

try {
  await run()
} catch (error) {
  console.error(error instanceof Error && !("code" in error) ? error.message : "Verifique o usuário e a conexão com o banco.")
  process.exitCode = 1
} finally {
  await db.$disconnect()
}
