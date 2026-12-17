import { randomBytes } from "node:crypto"
import { Prisma, type Method } from "../generated/prisma/client.ts"
import type { ManagerData } from "../src/manager.ts"
import { roles } from "../src/staff.ts"
import { encode } from "./access.ts"
import { db } from "./db.ts"

export class ManagementError extends Error {}

type Operator = { login: string; deviceId: string; hash: string }

export async function dailySales(tx: Prisma.TransactionClient = db) {
  const rows = await tx.$queryRaw<{ day: string; method: Method | null; total: Prisma.Decimal; count: number }[]>`
    WITH local_day AS (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date AS day),
    ledger AS (
      SELECT id, method, amount, "paidAt" FROM "Payment" WHERE "reversedAt" IS NULL
      UNION ALL
      SELECT NULL, method, -refund, "createdAt" FROM "OrderCorrection" WHERE "paymentId" IS NOT NULL
    )
    SELECT to_char(day, 'YYYY-MM-DD') AS day, method, COALESCE(sum(amount), 0) AS total, count(p.id)::int AS count
    FROM local_day LEFT JOIN ledger p ON p."paidAt" >= (day::timestamp AT TIME ZONE 'America/Sao_Paulo')
      AND p."paidAt" < ((day + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')
    GROUP BY day, method`
  const sales = { cash: { amount: 0, count: 0 }, pix: { amount: 0, count: 0 }, card: { amount: 0, count: 0 } }
  let total = new Prisma.Decimal(0)
  for (const row of rows) {
    if (row.method) sales[row.method] = { amount: row.total.toNumber(), count: row.count }
    total = total.plus(row.total)
  }
  return { day: rows[0].day, sales, total: total.toNumber() }
}

export async function managerData(operator: Operator): Promise<ManagerData> {
  const [sales, accounts, devices, events] = await Promise.all([
    dailySales(),
    db.staff.findMany({ orderBy: { login: "asc" }, select: { login: true, role: true, enabled: true } }),
    db.device.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, station: true, terminal: true, createdAt: true,
        logins: { where: { expiresAt: { gt: new Date() } }, orderBy: { id: "desc" },
          select: { id: true, login: true, expiresAt: true, hash: true } } },
    }),
    db.managementEvent.findMany({ orderBy: { id: "desc" }, take: 50,
      select: { id: true, actor: true, action: true, target: true, detail: true, createdAt: true } }),
  ])
  return {
    ...sales, accounts,
    devices: devices.map(({ logins, createdAt, ...device }) => ({
      ...device, current: device.id === operator.deviceId, createdAt: createdAt.toISOString(),
      logins: logins.map(({ id, login, hash, expiresAt }) => ({
        id, login, current: hash === operator.hash, expiresAt: expiresAt.toISOString(),
      })),
    })),
    events: events.map(event => ({ ...event, createdAt: event.createdAt.toISOString() })),
  }
}

// The server CLI also uses this transaction. The HTTP handler always supplies a verified operator.
export async function manage(body: Record<string, unknown>, operator: Operator | "terminal") {
  const { action, login, id } = body
  const role = Object.keys(roles).find((key): key is keyof typeof roles => key === body.role)
  let secret: string | undefined
  let secretHash: string | undefined
  if (action === "add" || action === "reset") {
    const password = body.password
    if (password === undefined) {
      secret = randomBytes(12).toString("base64url")
      secretHash = await encode(secret)
    } else {
      if (typeof password !== "string" || password.length < 8 || password.length > 128 || !password.trim() || /[\r\n]/.test(password))
        throw new ManagementError("Use uma senha de 8 a 128 caracteres, sem quebras de linha e não apenas espaços.")
      secretHash = await encode(password)
    }
  }
  return db.$transaction(async tx => {
    // Serialize account changes and re-check authority after waiting for competing managers.
    await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
    if (operator !== "terminal") {
      const valid = await tx.staffSession.findFirst({ where: {
        hash: operator.hash, deviceId: operator.deviceId, login: operator.login, expiresAt: { gt: new Date() },
        staff: { enabled: true, role: "manager" },
      }, select: { id: true } })
      if (!valid) throw new ManagementError("Sessão encerrada. Entre novamente.")
    }
    async function log(action: string, target: string, detail = "") {
      await tx.managementEvent.create({ data: { action, target, detail,
        actor: operator === "terminal" ? "Terminal local" : operator.login,
        deviceId: operator === "terminal" ? null : operator.deviceId,
      } })
      return { secret }
    }
    if (action === "revokeSession" && typeof id === "number" && Number.isSafeInteger(id) && id > 0 && id <= 2147483647) {
      const session = await tx.staffSession.findUnique({ where: { id }, include: { device: { select: { name: true } } } })
      if (!session || (operator !== "terminal" && session.hash === operator.hash))
        throw new ManagementError("Sessão indisponível. Use Sair para encerrar a sessão atual.")
      await tx.staffSession.delete({ where: { id } })
      return log("Sessão encerrada", session.login, session.device.name + " · #" + id)
    }
    if ((action === "revokeDevice" || action === "rename") && typeof id === "string") {
      const device = await tx.device.findUnique({ where: { id }, select: { name: true } })
      if (!device) throw new ManagementError("Dispositivo não encontrado.")
      if (action === "rename") {
        const name = typeof body.name === "string" ? body.name.trim() : ""
        if (!name || name.length > 60) throw new ManagementError("Informe um nome de até 60 caracteres.")
        await tx.device.update({ where: { id }, data: { name } })
        return log("Tela renomeada", id, device.name + " → " + name)
      }
      if (operator !== "terminal" && id === operator.deviceId) throw new ManagementError("Use outra tela para revogar este dispositivo.")
      await tx.device.delete({ where: { id } })
      return log("Pareamento revogado", device.name, id)
    }
    if (typeof login !== "string" || !/^[a-z0-9._-]{2,32}$/.test(login))
      throw new ManagementError("Use de 2 a 32 letras minúsculas, números, pontos, traços ou sublinhados.")
    if (operator !== "terminal" && login === operator.login) throw new ManagementError("Outro gerente deve alterar sua conta.")
    const existing = await tx.staff.findUnique({ where: { login }, select: { role: true, enabled: true } })
    if (action === "add" && role && secretHash) {
      if (existing) throw new ManagementError("Usuário já cadastrado.")
      await tx.staff.create({ data: { login, role, secretHash } })
      return log("Conta criada", login, roles[role])
    }
    if (!existing) throw new ManagementError("Usuário não encontrado.")
    if (action === "reset" && secretHash) {
      await tx.staff.update({ where: { login }, data: { secretHash, enabled: true, sessions: { deleteMany: {} } } })
      return log(existing.enabled ? "Senha redefinida" : "Conta reativada", login)
    }
    if (action !== "disable" && (action !== "role" || !role || role === existing.role))
      throw new ManagementError("Alteração inválida.")
    if (existing.enabled && existing.role === "manager" && await tx.staff.count({ where: { enabled: true, role: "manager" } }) <= 1)
      throw new ManagementError("Mantenha pelo menos um gerente ativo.")
    const change = action === "disable" ? { enabled: false } : { role }
    await tx.staff.update({ where: { login }, data: { ...change, sessions: { deleteMany: {} } } })
    if (action === "role" && role) return log("Função alterada", login, roles[existing.role] + " → " + roles[role])
    return log("Conta desativada", login)
  })
}
