import { resolvePermissions, type Permission } from "../src/permissions.ts"
import { encode, matchesSecret } from "./access.ts"
import { db } from "./db.ts"
import { ordersChanged } from "./live.ts"

// Milestone 40: a second employee approves a single cancellation or refund with a personal PIN.
export class ApprovalError extends Error {
  status: 403 | 409 | 429
  constructor(message: string, status: 403 | 409 | 429 = 403) {
    super(message)
    this.status = status
  }
}

const tooMany = "Muitas tentativas nesta tela. Aguarde alguns minutos."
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
// Counted before the slow comparison, so attempts sent at once cannot all pass the check above. A right answer is given back.
function deviceAttempt(deviceId: string) {
  if (deviceBlocked(deviceId)) throw new ApprovalError(tooMany, 429)
  const now = Date.now()
  const entry = devices.get(deviceId)
  const next = !entry || entry.windowEndsAt <= now
    ? { failures: 1, windowEndsAt: now + 10 * 60_000, blockedUntil: 0 }
    : { ...entry, failures: entry.failures + 1 }
  if (next.failures >= 10) next.blockedUntil = now + 10 * 60_000
  devices.set(deviceId, next)
  return () => {
    const latest = devices.get(deviceId)
    if (!latest || latest.windowEndsAt !== next.windowEndsAt) return
    const failures = latest.failures - 1
    devices.set(deviceId, { ...latest, failures, blockedUntil: failures >= 10 ? latest.blockedUntil : 0 })
  }
}

/** Counts one attempt against the approver, locking the PIN on the fifth. False while it is locked. */
async function accountAttempt(login: string) {
  const now = new Date()
  const rows = await db.$queryRaw<{ pinLockedUntil: Date | null }[]>`UPDATE "Staff" SET
      "pinLockedUntil" = CASE WHEN "pinFailures" >= 4 THEN ${new Date(now.getTime() + lockMinutes * 60_000)}::timestamptz END,
      "pinFailures" = CASE WHEN "pinFailures" >= 4 THEN 0 ELSE "pinFailures" + 1 END
    WHERE login = ${login} AND ("pinLockedUntil" IS NULL OR "pinLockedUntil" <= ${now}::timestamptz)
    RETURNING "pinLockedUntil"`
  return rows.length ? { locks: !!rows[0].pinLockedUntil } : false
}

function weak(pin: string) {
  const digits = [...pin].map(Number)
  const step = digits[1] - digits[0]
  return digits.every(d => d === digits[0]) || (Math.abs(step) === 1 && digits.every((d, i) => i === 0 || d - digits[i - 1] === step))
}

/** Verify an approver for one action. Returns the approver's login or throws without saying which part was wrong. */
export async function approve(input: { login: string; pin: string }, needed: Permission, requester: string, deviceId: string, refusal = refused) {
  if (deviceBlocked(deviceId)) throw new ApprovalError(tooMany, 429)
  if (input.login === requester) throw new ApprovalError("Peça a outra pessoa para aprovar.")
  const staff = await db.staff.findUnique({ where: { login: input.login },
    select: { login: true, enabled: true, approvalPinHash: true, role: { select: { permissions: true, system: true } } } })
  const right = deviceAttempt(deviceId)
  const attempt = staff && await accountAttempt(staff.login)
  if (attempt === false) {
    right()
    throw new ApprovalError("PIN bloqueado por tentativas. Aguarde " + lockMinutes + " minutos ou peça para limpar o PIN em Gestão · Equipe.", 429)
  }
  // Always derive, so unknown logins and accounts without a PIN take the same time as a wrong PIN.
  const valid = await matchesSecret(input.pin, staff?.enabled ? staff.approvalPinHash : null)
  const allowed = !!staff && resolvePermissions(staff.role.permissions, staff.role.system).includes(needed)
  if (staff && valid) await db.staff.update({ where: { login: staff.login }, data: { pinFailures: 0, pinLockedUntil: null } })
  // Gestão → Equipe shows the lock at once.
  else if (attempt?.locks) ordersChanged()
  if (!staff || !valid || !allowed) throw new ApprovalError(refusal)
  right()
  return staff.login
}

/**
 * Who could approve something that takes these permissions, for the buttons on staff screens (owner decision, 2026-12-26).
 * Only logins, and only of people with a PIN. `approve` still checks everything.
 */
export async function approvers(needed: Permission[], requester: string) {
  const rows = await db.staff.findMany({ where: { enabled: true, approvalPinHash: { not: null }, login: { not: requester } }, orderBy: { login: "asc" },
    select: { login: true, pinLockedUntil: true, role: { select: { permissions: true, system: true } } } })
  return rows.filter(row => { const has = resolvePermissions(row.role.permissions, row.role.system); return needed.every(p => has.includes(p)) })
    .map(row => ({ login: row.login, locked: !!row.pinLockedUntil && row.pinLockedUntil.getTime() > Date.now() }))
}

/** Set the signed-in employee's own PIN after re-entering their password. */
export async function setPin(login: string, secret: string, pin: string, deviceId: string) {
  if (deviceBlocked(deviceId)) throw new ApprovalError(tooMany, 429)
  if (weak(pin)) throw new ApprovalError("Evite números repetidos ou em sequência.", 409)
  const right = deviceAttempt(deviceId)
  const staff = await db.staff.findUnique({ where: { login }, select: { secretHash: true } })
  if (!await matchesSecret(secret, staff?.secretHash)) throw new ApprovalError("Senha incorreta.")
  right()
  await db.$transaction([
    db.staff.update({ where: { login }, data: { approvalPinHash: await encode(pin), pinFailures: 0, pinLockedUntil: null } }),
    db.managementEvent.create({ data: { action: "PIN de aprovação definido", target: login, detail: "", actor: login, deviceId } }),
  ])
}
