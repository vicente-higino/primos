import { canSignIn, type Terminal } from "../src/terminals.ts"
import { resolvePermissions } from "../src/permissions.ts"
import type { Employee } from "../src/staff.ts"
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto"
import { db } from "./db.ts"

function derive(secret: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(secret, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (err, key) => err ? reject(err) : resolve(key))
  })
}

export async function encode(secret: string) {
  const salt = randomBytes(16).toString("hex")
  return salt + "." + (await derive(secret, salt)).toString("hex")
}

/** Constant-work comparison of a secret with a stored salt.hash value. A missing hash never matches. */
export async function matchesSecret(secret: string, stored: string | null | undefined) {
  const [salt, hash] = stored?.split(".") ?? ["unknown", ""]
  const key = await derive(secret, salt)
  const expected = Buffer.from(hash ?? "", "hex")
  return !!stored && expected.length === key.length && timingSafeEqual(key, expected)
}

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex")
}

const sessionWindow = 12 * 3600_000

// Recheck expiry at the write. A concurrent logout or revocation must win.
export async function renewSession(deviceId: string, hash: string) {
  const now = Date.now()
  const { count } = await db.staffSession.updateMany({
    where: { deviceId, hash, expiresAt: { gt: new Date(now) }, staff: { enabled: true } },
    data: { expiresAt: new Date(now + sessionWindow) },
  })
  return count === 1
}

export async function signIn(existingId: string | null, login: string, secret: string, terminal: Terminal | null) {
  const user = await db.staff.findUnique({ where: { login }, include: { role: { select: { permissions: true, system: true } } } })
  const [salt, stored] = user?.secretHash.split(".") ?? ["unknown", ""]
  const key = await derive(secret, salt)
  if (!user?.enabled || !canSignIn(terminal, { permissions: resolvePermissions(user.role.permissions, user.role.system) }) || !timingSafeEqual(key, Buffer.from(stored, "hex"))) return null
  const token = randomBytes(32).toString("base64url")
  const deviceId = existingId ?? randomUUID()
  const deviceToken = existingId ? undefined : randomBytes(32).toString("base64url")
  const expiresAt = new Date(Date.now() + sessionWindow)
  await db.$transaction(async tx => {
    const rows = await tx.$queryRaw<{ secretHash: string }[]>`SELECT "secretHash" FROM "Staff"
      WHERE login = ${login} AND enabled FOR UPDATE`
    if (rows[0]?.secretHash !== user.secretHash) throw new Error("Account changed")
    if (existingId) {
      // Serialize with assignment so an in-flight login cannot outlive a switch.
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Device"
        WHERE id = ${existingId} AND station IS NULL AND terminal::text IS NOT DISTINCT FROM ${terminal} FOR UPDATE`
      if (!locked.length) throw new Error("Device changed")
    }
    if (deviceToken) {
      const name = "Tela " + deviceId.slice(0, 8)
      await tx.device.create({ data: { id: deviceId, name, tokenHash: digest(deviceToken) } })
      await tx.managementEvent.create({ data: { actor: login, deviceId, action: "Tela registrada", target: name, detail: deviceId } })
    }
    await tx.staffSession.deleteMany({ where: { expiresAt: { lte: new Date() } } })
    await tx.staffSession.create({ data: { hash: digest(token), login, deviceId, expiresAt } })
    await tx.managementEvent.create({ data: { actor: login, deviceId, action: "Sessão iniciada", target: login, detail: deviceId } })
  })
  return { token, expiresAt, deviceToken }
}

export async function employee(deviceId: string, token: string) {
  if (!token) return null
  const session = await db.staffSession.findFirst({
    where: { hash: digest(token), deviceId, expiresAt: { gt: new Date() }, staff: { enabled: true } },
    select: { expiresAt: true, staff: { select: { login: true,
      role: { select: { id: true, name: true, permissions: true, system: true } } } } },
  })
  if (!session) return null
  const { login, role } = session.staff
  // Permissions come from the role as it is now, so manager edits apply to the next request.
  const staff: Employee = { login, role: { id: role.id, name: role.name }, permissions: resolvePermissions(role.permissions, role.system) }
  return { ...staff, expiresAt: session.expiresAt }
}

export function signOut(deviceId: string, token: string) {
  return db.staffSession.deleteMany({ where: { deviceId, hash: digest(token) } })
}
