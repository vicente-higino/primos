import { db } from "./db.ts"
import { manage, roleByName } from "./manager.ts"

// Local recovery CLI. The app itself creates the first manager on first run. Gerente is the locked role that always holds every permission.
async function run() {
  const [action, login, role = "Gerente"] = process.argv.slice(2)
  if (action === "list") {
    const rows = await db.staff.findMany({ orderBy: { login: "asc" }, select: { login: true, enabled: true, role: { select: { name: true } } } })
    console.table(rows.map(({ role, ...row }) => ({ ...row, role: role.name })))
    return
  }
  if (action === "roles") {
    const rows = await db.role.findMany({ orderBy: { nameKey: "asc" }, select: { name: true, system: true, archivedAt: true, _count: { select: { staff: true } } } })
    console.table(rows.map(({ _count, archivedAt, ...row }) => ({ ...row, archived: !!archivedAt, accounts: _count.staff })))
    return
  }
  if (!["add", "reset", "disable", "role"].includes(action)) throw new Error("Use add, list, roles, reset, disable ou role.")
  const roleId = action === "add" || action === "role" ? await roleByName(role) : undefined
  const { secret } = await manage({ action, login, roleId }, "terminal")
  if (action === "role") return console.log("Função alterada.")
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
