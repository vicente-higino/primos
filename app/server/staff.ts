import { randomBytes } from "node:crypto"
import { db } from "./db.ts"
import { encode } from "./access.ts"
import { StaffRole } from "../generated/prisma/enums.ts"

async function run() {
  const [action, login, role] = process.argv.slice(2)
  if (action === "list") {
    console.table(await db.staff.findMany({ select: { login: true, role: true, enabled: true } }))
    return
  }
  if (!login || !/^[a-z0-9._-]{2,32}$/.test(login)) throw new Error("Use um usuário de 2 a 32 caracteres minúsculos.")
  const secret = randomBytes(12).toString("base64url")
  if (action === "add") {
    const selected = Object.values(StaffRole).find(item => item === role)
    if (!selected) throw new Error("Função inválida. Use manager, cashier, attendant ou kitchen.")
    await db.staff.create({ data: { login, role: selected, secretHash: await encode(secret) } })
  } else if (action === "reset" || action === "disable") {
    const changes = action === "reset" ? { enabled: true, secretHash: await encode(secret) } : { enabled: false }
    await db.staff.update({ where: { login }, data: { ...changes, sessions: { deleteMany: {} } } })
    if (action === "disable") return console.log("Conta desativada.")
  } else throw new Error("Use add, list, reset ou disable.")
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
