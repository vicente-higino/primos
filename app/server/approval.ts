import { resolvePermissions, type Permission } from "../src/permissions.ts"
import { encode, matchesSecret } from "./access.ts"
import { db } from "./db.ts"

// Milestone 40: a second employee approves a single cancellation or refund with a personal PIN.
export class ApprovalError extends Error {
  status: 403 | 409 | 429
  constructor(message: string, status: 403 | 409 | 429 = 403) {
    super(message)
    this.status = status
  }
}

const refused = "Aprovação recusada. Confira o usuário e o PIN."
const lockMinutes = 15
const devices = new Map<string, { failures: number; windowEndsAt: number; blockedUntil: number }>()

// Per screen: 10 failed attempts in 10 minutes block PIN entry there for 10 minutes.
function deviceBlocked(deviceId: string) {
  const entry = devices.get(deviceId)
  const now = Date.now()
  if (entry && entry.windowEndsAt <= now && entry.blockedUntil <= now) devices.delete(deviceId)
  return !!entry && entry.blockedUntil > now
}
function deviceFailure(deviceId: string) {
  const now = Date.now()
  const entry = devices.get(deviceId)
  const next = !entry || entry.windowEndsAt <= now
    ? { failures: 1, windowEndsAt: now + 10 * 60_000, blockedUntil: 0 }
    : { ...entry, failures: entry.failures + 1 }
  if (next.failures >= 10) next.blockedUntil = now + 10 * 60_000
  devices.set(deviceId, next)
}

function weak(pin: string) {
  const digits = [...pin].map(Number)
  const step = digits[1] - digits[0]
  return digits.every(d => d === digits[0]) || (Math.abs(step) === 1 && digits.every((d, i) => i === 0 || d - digits[i - 1] === step))
}

/** Verify an approver for one action. Returns the approver's login or throws without saying which part was wrong. */
export async function approve(input: { login: string; pin: string }, needed: Permission, requester: string, deviceId: string) {
  if (deviceBlocked(deviceId)) throw new ApprovalError("Muitas tentativas nesta tela. Aguarde alguns minutos.", 429)
  if (input.login === requester) throw new ApprovalError("Peça a outra pessoa para aprovar.")
  const staff = await db.staff.findUnique({ where: { login: input.login },
    select: { login: true, enabled: true, approvalPinHash: true, pinLockedUntil: true, role: { select: { permissions: true, system: true } } } })
  if (staff?.pinLockedUntil && staff.pinLockedUntil > new Date())
    throw new ApprovalError("PIN bloqueado por tentativas. Aguarde " + lockMinutes + " minutos ou peça para limpar o PIN em Gestão · Equipe.", 429)
  // Always derive, so unknown logins and accounts without a PIN take the same time as a wrong PIN.
  const valid = await matchesSecret(input.pin, staff?.enabled ? staff.approvalPinHash : null)
  const allowed = !!staff && resolvePermissions(staff.role.permissions, staff.role.system).includes(needed)
  if (!staff || !valid || !allowed) {
    deviceFailure(deviceId)
    if (staff && !valid) {
      const { pinFailures } = await db.staff.update({ where: { login: staff.login }, data: { pinFailures: { increment: 1 } }, select: { pinFailures: true } })
      if (pinFailures >= 5) await db.staff.update({ where: { login: staff.login },
        data: { pinFailures: 0, pinLockedUntil: new Date(Date.now() + lockMinutes * 60_000) } })
    }
    throw new ApprovalError(refused)
  }
  await db.staff.update({ where: { login: staff.login }, data: { pinFailures: 0, pinLockedUntil: null } })
  return staff.login
}

/** Set the signed-in employee's own PIN after re-entering their password. */
export async function setPin(login: string, secret: string, pin: string, deviceId: string) {
  if (deviceBlocked(deviceId)) throw new ApprovalError("Muitas tentativas nesta tela. Aguarde alguns minutos.", 429)
  if (weak(pin)) throw new ApprovalError("Evite números repetidos ou em sequência.", 409)
  const staff = await db.staff.findUnique({ where: { login }, select: { secretHash: true } })
  if (!await matchesSecret(secret, staff?.secretHash)) {
    deviceFailure(deviceId)
    throw new ApprovalError("Senha incorreta.")
  }
  await db.$transaction([
    db.staff.update({ where: { login }, data: { approvalPinHash: await encode(pin), pinFailures: 0, pinLockedUntil: null } }),
    db.managementEvent.create({ data: { action: "PIN de aprovação definido", target: login, detail: "", actor: login, deviceId } }),
  ])
}
