import { canSignIn, type Terminal } from "../src/terminals.ts"
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto"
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

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex")
}

export async function signIn(deviceId: string, login: string, secret: string, terminal: Terminal | null) {
  const user = await db.staff.findUnique({ where: { login } })
  const [salt, stored] = user?.secretHash.split(".") ?? ["unknown", ""]
  const key = await derive(secret, salt)
  if (!user?.enabled || !canSignIn(terminal, user.role) || !timingSafeEqual(key, Buffer.from(stored, "hex"))) return null
  const token = randomBytes(32).toString("base64url")
  const expiresAt = new Date(Date.now() + 12 * 3600_000)
  await db.$transaction(async tx => {
    const rows = await tx.$queryRaw<{ secretHash: string }[]>`SELECT "secretHash" FROM "Staff"
      WHERE login = ${login} AND enabled FOR UPDATE`
    if (rows[0]?.secretHash !== user.secretHash) throw new Error("Account changed")
    await tx.staffSession.deleteMany({ where: { expiresAt: { lte: new Date() } } })
    await tx.staffSession.create({ data: { hash: digest(token), login, deviceId, expiresAt } })
  })
  return { token, expiresAt }
}

export async function employee(deviceId: string, token: string) {
  if (!token) return null
  const session = await db.staffSession.findFirst({
    where: { hash: digest(token), deviceId, expiresAt: { gt: new Date() }, staff: { enabled: true } },
    select: { staff: { select: { login: true, role: true } }, expiresAt: true },
  })
  return session && { ...session.staff, expiresAt: session.expiresAt }
}

export function signOut(deviceId: string, token: string) {
  return db.staffSession.deleteMany({ where: { deviceId, hash: digest(token) } })
}
