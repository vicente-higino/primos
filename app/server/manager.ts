import { randomBytes } from "node:crypto"
import { Prisma } from "../generated/prisma/client.ts"
import type { ManagerData } from "../src/manager.ts"
import { catalog, isCourierRole, isPermission, permissionList, resolvePermissions, type Access, type Permission } from "../src/permissions.ts"
import { encode, mayEnter } from "./access.ts"
import { db } from "./db.ts"
import type { Station } from "../src/domain.ts"
import { screenStations, type ScreenStations } from "../src/stations.ts"
import { screenAssignment, stationNames } from "./stations.ts"
import { paymentConfig } from "./payments/config.ts"

export class ManagementError extends Error {}

type Operator = { login: string; deviceId: string; hash: string }

/** Money and Fiado purchases of today's orders. A Fiado repayment is left out: its purchase was already a sale. */
export async function dailySales(tx: Prisma.TransactionClient = db) {
  const rows = await tx.$queryRaw<{ day: string; method: string | null; total: Prisma.Decimal; count: number }[]>`
    WITH local_day AS (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date AS day),
    ledger AS (
      SELECT id, method, amount, "paidAt" FROM "Payment" WHERE "reversedAt" IS NULL AND "customerId" IS NULL
      UNION ALL
      SELECT NULL, method, -refund, "createdAt" FROM "OrderCorrection" WHERE "paymentId" IS NOT NULL
    )
    SELECT to_char(day, 'YYYY-MM-DD') AS day, method, COALESCE(sum(amount), 0) AS total, count(p.id)::int AS count
    FROM local_day LEFT JOIN ledger p ON p."paidAt" >= (day::timestamp AT TIME ZONE 'America/Sao_Paulo')
      AND p."paidAt" < ((day + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')
    GROUP BY day, method`
  const config = await paymentConfig(tx)
  const sales: Record<string, { name: string; amount: number; count: number }> =
    Object.fromEntries(config.methods.filter(m => m.active || rows.some(row => row.method === m.id)).map(m => [m.id, { name: m.name, amount: 0, count: 0 }]))
  let total = new Prisma.Decimal(0)
  for (const row of rows) {
    if (row.method) Object.assign(sales[row.method], { amount: row.total.toNumber(), count: row.count })
    total = total.plus(row.total)
  }
  return { day: rows[0].day, sales, total: total.toNumber() }
}

const holder = { OR: [{ system: true }, { permissions: { has: "staff.manage" } }] } satisfies Prisma.RoleWhereInput
const label = (list: readonly string[]) => list.map(p => isPermission(p) ? catalog[p].label : p).join(", ")

export async function managerData(operator: Operator, access: Access, blind = false): Promise<ManagerData> {
  const [report, accounts, couriers, roles, devices, events] = await Promise.all([
    access["reports.view"] && !blind ? dailySales() : null,
    access["staff.manage"] ? db.staff.findMany({ orderBy: { login: "asc" },
      select: { login: true, enabled: true, approvalPinHash: true, pinLockedUntil: true,
        role: { select: { id: true, name: true } }, courier: { select: { name: true } } } }) : null,
    access["staff.manage"] ? db.courier.findMany({ where: { login: null, archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : null,
    access["staff.manage"] ? db.role.findMany({ orderBy: [{ system: "desc" }, { nameKey: "asc" }],
      select: { id: true, name: true, permissions: true, system: true, archivedAt: true, version: true, _count: { select: { staff: true } } } }) : null,
    access["devices.manage"] ? db.device.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, station: true, otherStations: true, terminal: true, createdAt: true, outside: true, outsideLogin: true,
        logins: { where: { expiresAt: { gt: new Date() } }, orderBy: { id: "desc" },
          select: { id: true, login: true, expiresAt: true, hash: true } } },
    }) : null,
    access["audit.view"] ? db.managementEvent.findMany({ orderBy: { id: "desc" }, take: 50,
      select: { id: true, actor: true, action: true, target: true, detail: true, createdAt: true } }) : null,
  ])
  // From the role as it is now, so whoever approves a phone reads what it will really open.
  const asking = devices?.flatMap(({ outsideLogin }) => outsideLogin ?? []) ?? []
  const remote = new Set(asking.length ? (await db.staff.findMany({ where: { login: { in: asking } }, select: { login: true, role: { select: { permissions: true, system: true } } } }))
    .filter(({ role }) => mayEnter("manager", resolvePermissions(role.permissions, role.system))).map(({ login }) => login) : [])
  return {
    report, blind,
    accounts: accounts?.map(({ approvalPinHash, pinLockedUntil, courier, ...account }) => ({
      ...account, courier: courier?.name ?? null, pin: !!approvalPinHash, pinLocked: !!pinLockedUntil && pinLockedUntil > new Date() })) ?? null,
    couriers,
    roles: roles?.map(({ permissions, system, archivedAt, _count, ...role }) => ({
      ...role, system, archived: !!archivedAt, accounts: _count.staff, permissions: resolvePermissions(permissions, system),
    })) ?? null,
    devices: devices?.map(({ logins, createdAt, outside, ...device }) => ({
      ...device, manager: remote.has(device.outsideLogin ?? ""), outside: outside === "pending" || outside === "approved" ? outside : null, current: device.id === operator.deviceId, createdAt: createdAt.toISOString(),
      logins: logins.map(({ id, login, hash, expiresAt }) => ({
        id, login, current: hash === operator.hash, expiresAt: expiresAt.toISOString(),
      })),
    })) ?? null,
    events: events?.map(event => ({ ...event, createdAt: event.createdAt.toISOString() })) ?? null,
  }
}

function roleName(value: unknown) {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : ""
  if (name.length < 2 || name.length > 40) throw new ManagementError("Use um nome de função com 2 a 40 caracteres.")
  return { name, nameKey: name.normalize("NFC").toLocaleLowerCase("pt-BR") }
}

function grants(value: unknown): Permission[] {
  if (!Array.isArray(value) || value.length > permissionList.length * 2 || !value.every(isPermission))
    throw new ManagementError("Permissão desconhecida. Atualize a tela e tente novamente.")
  return permissionList.filter(p => value.includes(p))
}

export function validPassword(password: string) {
  return password.length >= 8 && password.length <= 128 && !!password.trim() && !/[\r\n]/.test(password)
}

/** First run: no staff account has ever been created, disabled ones included. */
export async function needsManager(tx: Prisma.TransactionClient = db) {
  return !await tx.staff.count()
}

/** Creates the first Gerente. Every later account needs a signed-in operator or the recovery CLI. */
export async function createFirstManager(login: string, password: string) {
  const taken = () => new ManagementError("Já existe uma conta. Entre com ela.")
  if (!await needsManager()) throw taken()
  const secretHash = await encode(password)
  await db.$transaction(async tx => {
    // Two screens may submit at once. Only the first one creates the account.
    await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
    if (!await needsManager(tx)) throw taken()
    const role = await tx.role.findFirstOrThrow({ where: { system: true }, select: { id: true, name: true } })
    await tx.staff.create({ data: { login, roleId: role.id, secretHash } })
    await tx.managementEvent.create({ data: { actor: login, action: "Conta criada", target: login, detail: role.name + " · primeiro acesso" } })
  })
}

const accountActions = new Set(["add", "reset", "disable", "role", "clearPin"])
const deviceActions = new Set(["revokeSession", "revokeDevice", "rename", "stations", "approveOutside"])
const roleActions = new Set(["createRole", "updateRole", "archiveRole", "deleteRole"])

// The server CLI also uses this transaction. The HTTP handler always supplies a verified operator.
export async function manage(body: Record<string, unknown>, operator: Operator | "terminal") {
  const { action, login, id } = body
  if (typeof action !== "string" || !(accountActions.has(action) || deviceActions.has(action) || roleActions.has(action)))
    throw new ManagementError("Alteração inválida.")
  let secret: string | undefined
  let secretHash: string | undefined
  if (action === "add" || action === "reset") {
    const password = body.password
    if (password === undefined) {
      secret = randomBytes(12).toString("base64url")
      secretHash = await encode(secret)
    } else {
      if (typeof password !== "string" || !validPassword(password))
        throw new ManagementError("Use uma senha de 8 a 128 caracteres, sem quebras de linha e não apenas espaços.")
      secretHash = await encode(password)
    }
  }
  return db.$transaction(async tx => {
    // Serialize access changes and re-check authority after waiting for competing managers.
    await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
    let operatorRole: number | null = null
    if (operator !== "terminal") {
      const needed: Permission = deviceActions.has(action) ? "devices.manage" : "staff.manage"
      const valid = await tx.staffSession.findFirst({ where: {
        hash: operator.hash, deviceId: operator.deviceId, login: operator.login, expiresAt: { gt: new Date() },
        staff: { enabled: true, role: { OR: [{ system: true }, { permissions: { has: needed } }] } },
      }, select: { staff: { select: { roleId: true } } } })
      if (!valid) throw new ManagementError("Sessão encerrada ou sem permissão. Entre novamente.")
      operatorRole = valid.staff.roleId
    }
    async function log(action: string, target: string, detail = "") {
      await tx.managementEvent.create({ data: { action, target, detail,
        actor: operator === "terminal" ? "Terminal local" : operator.login,
        deviceId: operator === "terminal" ? null : operator.deviceId,
      } })
      return { secret }
    }
    // Run after any change that can remove the last account able to manage the team.
    async function keepAdministrator() {
      if (!await tx.staff.count({ where: { enabled: true, role: holder } }))
        throw new ManagementError("Mantenha pelo menos uma conta ativa que possa gerenciar a equipe.")
    }
    async function assignable(roleId: unknown) {
      const role = typeof roleId === "number" && Number.isSafeInteger(roleId)
        ? await tx.role.findUnique({ where: { id: roleId }, select: { id: true, name: true, archivedAt: true, permissions: true, system: true } }) : null
      if (!role || role.archivedAt) throw new ManagementError("Função indisponível. Atualize a tela.")
      return role
    }
    // Gives a courier account its place on the roster in the same transaction, so neither is saved alone.
    async function linkCourier(login: string, role: { permissions: string[]; system: boolean }) {
      const choice = body.courier
      if (choice === undefined) return
      if (!isCourierRole(resolvePermissions(role.permissions, role.system))) throw new ManagementError("Esta função não usa a tela do entregador. Atualize a tela.")
      if (await tx.courier.findUnique({ where: { login } })) throw new ManagementError("Esta conta já está ligada a um entregador.")
      const { id, name: input } = (choice ?? {}) as Record<string, unknown>
      if (typeof id === "number") {
        // The condition also settles a race with another screen linking or archiving the same courier.
        const { count } = await tx.courier.updateMany({ where: { id, login: null, archivedAt: null }, data: { login } })
        if (!count) throw new ManagementError("Entregador indisponível. Atualize a tela.")
        const { name } = await tx.courier.findUniqueOrThrow({ where: { id } })
        await log("Login do entregador", name, login)
        return
      }
      const name = typeof input === "string" ? input.trim().replace(/\s+/g, " ") : ""
      if (!name || name.length > 60) throw new ManagementError("Informe o nome do entregador, com até 60 caracteres.")
      const same = await tx.courier.findFirst({ where: { name: { equals: name, mode: "insensitive" } } })
      if (same) throw new ManagementError(same.archivedAt ? "Este entregador está arquivado. Restaure em Entregas → Entregadores."
        : same.login ? "Já existe um entregador com este nome e outro login." : "Este entregador já está cadastrado. Escolha o nome na lista.")
      await tx.courier.create({ data: { name, login } })
      await log("Entregador cadastrado", name, login)
    }

    if (roleActions.has(action)) {
      if (action === "createRole") {
        const { name, nameKey } = roleName(body.name)
        const permissions = grants(body.permissions)
        if (await tx.role.count() >= 30) throw new ManagementError("Limite de 30 funções. Exclua ou reutilize uma função.")
        if (await tx.role.findUnique({ where: { nameKey } })) throw new ManagementError("Já existe uma função com este nome.")
        await tx.role.create({ data: { name, nameKey, permissions } })
        return log("Função criada", name, label(permissions) || "Sem permissões")
      }
      const role = typeof id === "number" && Number.isSafeInteger(id) ? await tx.role.findUnique({
        where: { id }, include: { _count: { select: { staff: true } } } }) : null
      if (!role) throw new ManagementError("Função não encontrada. Atualize a tela.")
      if (role.system) throw new ManagementError("A função Gerente é fixa e mantém todas as permissões.")
      if (body.version !== role.version) throw new ManagementError("Outra tela alterou esta função. Atualize e confira.")
      if (role.id === operatorRole) throw new ManagementError("Outra pessoa deve alterar a função que você usa.")
      if (action === "deleteRole") {
        if (role._count.staff) throw new ManagementError("Mova as contas para outra função antes de excluir. Você pode arquivar.")
        await tx.role.delete({ where: { id: role.id } })
        return log("Função excluída", role.name)
      }
      if (action === "archiveRole") {
        const archived = body.archived === true
        await tx.role.update({ where: { id: role.id }, data: { archivedAt: archived ? new Date() : null, version: { increment: 1 } } })
        return log(archived ? "Função arquivada" : "Função reativada", role.name,
          archived && role._count.staff ? role._count.staff + " conta(s) mantêm o acesso até serem movidas." : "")
      }
      const { name, nameKey } = roleName(body.name)
      const permissions = grants(body.permissions)
      const clash = await tx.role.findUnique({ where: { nameKey } })
      if (clash && clash.id !== role.id) throw new ManagementError("Já existe uma função com este nome.")
      const before = resolvePermissions(role.permissions)
      const added = permissions.filter(p => !before.includes(p))
      const removed = before.filter(p => !permissions.includes(p))
      if (name === role.name && !added.length && !removed.length) throw new ManagementError("Nenhuma alteração para salvar.")
      await tx.role.update({ where: { id: role.id }, data: { name, nameKey, permissions, version: { increment: 1 } } })
      await keepAdministrator()
      const changes = [name !== role.name && role.name + " → " + name,
        added.length && "Adicionadas: " + label(added), removed.length && "Removidas: " + label(removed)].filter(Boolean)
      return log("Função alterada", name, changes.join(" · "))
    }

    if (action === "revokeSession" && typeof id === "number" && Number.isSafeInteger(id) && id > 0 && id <= 2147483647) {
      const session = await tx.staffSession.findUnique({ where: { id }, include: { device: { select: { name: true } } } })
      if (!session || (operator !== "terminal" && session.hash === operator.hash))
        throw new ManagementError("Sessão indisponível. Use Sair para encerrar a sessão atual.")
      await tx.staffSession.delete({ where: { id } })
      return log("Sessão encerrada", session.login, session.device.name + " · #" + id)
    }
    if (action === "approveOutside" && typeof id === "string") {
      // The login shown to the manager must still be the one asking.
      const { count } = await tx.device.updateMany({ where: { id, outside: "pending", outsideLogin: typeof login === "string" ? login : "" }, data: { outside: "approved" } })
      if (!count) throw new ManagementError("Este pedido mudou. Atualize o painel.")
      return log("Acesso de fora aprovado", String(login), id)
    }
    if (action === "stations" && typeof id === "string") {
      await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
      const device = await tx.device.findUnique({ where: { id }, select: { name: true, station: true, otherStations: true } })
      // Only a screen already dedicated to the kitchen. Any other keeps its login and is set up again.
      if (!device?.station) throw new ManagementError("Esta tela não é mais da cozinha. Atualize o painel.")
      const kitchen = await screenAssignment(tx, body.stations as Station[])
      if (!kitchen) throw new ManagementError("Estação arquivada ou inexistente. Confira a lista.")
      await tx.device.update({ where: { id }, data: kitchen })
      const names = await stationNames(tx)
      const list = (screen: ScreenStations) => screenStations(screen).map(names).join(" + ")
      return log("Estações da tela alteradas", device.name, list(device) + " → " + list(kitchen))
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
      return log("Tela revogada", device.name, id)
    }
    if (deviceActions.has(action)) throw new ManagementError("Alteração inválida.")
    if (typeof login !== "string" || !/^[a-z0-9._-]{2,32}$/.test(login))
      throw new ManagementError("Use de 2 a 32 letras minúsculas, números, pontos, traços ou sublinhados.")
    if (operator !== "terminal" && login === operator.login) throw new ManagementError("Outra pessoa deve alterar sua conta.")
    const existing = await tx.staff.findUnique({ where: { login }, select: { enabled: true, roleId: true, role: { select: { name: true } } } })
    if (action === "add" && secretHash) {
      if (existing) throw new ManagementError("Usuário já cadastrado.")
      const role = await assignable(body.roleId)
      await tx.staff.create({ data: { login, roleId: role.id, secretHash } })
      await linkCourier(login, role)
      return log("Conta criada", login, role.name)
    }
    if (!existing) throw new ManagementError("Usuário não encontrado.")
    if (action === "reset" && secretHash) {
      await tx.staff.update({ where: { login }, data: { secretHash, enabled: true, sessions: { deleteMany: {} } } })
      return log(existing.enabled ? "Senha redefinida" : "Conta reativada", login)
    }
    if (action === "clearPin") {
      await tx.staff.update({ where: { login }, data: { approvalPinHash: null, pinFailures: 0, pinLockedUntil: null } })
      return log("PIN de aprovação removido", login)
    }
    if (action === "role") {
      const role = await assignable(body.roleId)
      if (role.id === existing.roleId) throw new ManagementError("A conta já usa esta função.")
      await tx.staff.update({ where: { login }, data: { roleId: role.id, sessions: { deleteMany: {} } } })
      await keepAdministrator()
      await linkCourier(login, role)
      return log("Função da conta alterada", login, existing.role.name + " → " + role.name)
    }
    if (action !== "disable") throw new ManagementError("Alteração inválida.")
    await tx.staff.update({ where: { login }, data: { enabled: false, sessions: { deleteMany: {} } } })
    await keepAdministrator()
    return log("Conta desativada", login)
  })
}

/** Role id for the local CLI, which names roles instead of using ids. */
export async function roleByName(name: string) {
  const role = await db.role.findUnique({ where: { nameKey: name.trim().normalize("NFC").toLocaleLowerCase("pt-BR") }, select: { id: true } })
  if (!role) throw new ManagementError("Função não encontrada: " + name)
  return role.id
}
