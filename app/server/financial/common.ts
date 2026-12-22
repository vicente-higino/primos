import type { Prisma } from "../../generated/prisma/client.ts"
import { financialDate } from "../../src/finance.ts"
import { defaultSettings, monthName, monthStart, type FinanceSettings } from "../../src/financial/model.ts"
import { accessFrom, permissionList, type Access } from "../../src/permissions.ts"
import type { Employee } from "../../src/staff.ts"
import { db } from "../db.ts"

export class FinanceError extends Error {}
export type Tx = Prisma.TransactionClient
export type By = { actor: string; deviceId: string }
/** Who is asking, with the verified access. */
export type Operator = By & { staff: Employee; access: Access }

/** For consequences of an operation already authorized elsewhere, such as a delivery received in Estoque. */
export const systemOperator = (who: By): Operator => ({ ...by(who), access: accessFrom(permissionList), staff: { login: who.actor, role: { id: 0, name: "" }, permissions: [...permissionList] } })

export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new FinanceError(message)
}
export const units = (value: Prisma.Decimal | null | undefined) => value ? value.times(100).toNumber() : 0
export const reais = (cents: number) => (cents / 100).toFixed(2)
export const date = (day: string) => new Date(day)
export const dayOf = (value: Date) => value.toISOString().slice(0, 10)
export const today = () => financialDate(Date.now())
export const br = (day: string) => day.split("-").reverse().join("/")
export const by = ({ actor, deviceId }: By) => ({ actor, deviceId })
export const zone = "America/Sao_Paulo"

/** Sensitive changes stay out of the general log, which is read without financial permissions. */
export const record = (tx: Tx, who: By, action: string, target: string, detail = "", restricted = false) =>
  tx.financeEvent.create({ data: { ...by(who), action, target: target.slice(0, 200), detail: detail.slice(0, 1000), restricted } })

const periodLock = 7_301_944
/** Closing a month waits for the writers here, and they wait for it. */
export const lockPeriods = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(${periodLock}::bigint)`
const closedMonths = async (tx: Tx | typeof db) => new Set((await tx.financeClosing.findMany({ where: { reopenedAt: null }, select: { month: true } })).map(r => dayOf(r.month)))
export async function isClosed(tx: Tx, day: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(${periodLock}::bigint)`
  return (await closedMonths(tx)).has(monthStart(day))
}
export async function assertOpen(tx: Tx, ...days: string[]) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(${periodLock}::bigint)`
  const closed = await closedMonths(tx)
  const day = days.find(d => closed.has(monthStart(d)))
  check(!day, `O mês de ${monthName(day ?? "2020-01")} está fechado. Use uma data de um mês aberto ou reabra o fechamento.`)
}

export async function settings(tx: Tx | typeof db = db): Promise<FinanceSettings> {
  const row = await tx.financeSettings.findUniqueOrThrow({ where: { id: 1 } })
  return { ...defaultSettings, ...row.values as Partial<FinanceSettings> }
}
export const newId = (prefix: string) => prefix + "-" + crypto.randomUUID().slice(0, 13)
export const text = (value: string) => value.trim().replace(/\s+/g, " ")
