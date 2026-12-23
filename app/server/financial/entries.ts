import { Prisma, type EntryKind, type FinanceEntry } from "../../generated/prisma/client.ts"
import { drawerAccount, ownerKinds, type OwnerKind } from "../../src/financial/model.ts"
import { canOperateShift } from "../../src/staff.ts"
import { money } from "../../src/ticketLabels.ts"
import { balance } from "../balance.ts"
import { assertOpen, br, by, check, date, dayOf, isClosed, reais, record, text, today, type Operator, type Tx } from "./common.ts"

export type NewEntry = {
  kind: EntryKind; on: string; cents: number; from?: string | null; to?: string | null; description: string; note?: string; restricted?: boolean
  ownerKind?: OwnerKind; courierId?: number; reversesId?: number
  /** A sangria or suprimento already recorded in the Caixa for this same money. */
  cashMovementId?: number
  /** For the drawer while it was closed: the shift the money was taken after. The last one when missing. */
  afterShiftId?: number
}

async function usable(tx: Tx, id: string, on: string, reversing: boolean) {
  const [row] = await tx.$queryRaw<{ name: string; active: boolean; archived: boolean; openingOn: Date | null }[]>`
    SELECT name, active, "archivedAt" IS NOT NULL AS archived, "openingOn" FROM "PaymentAccount" WHERE id = ${id} FOR SHARE`
  check(row, "Escolha uma conta.")
  check(reversing || (row.active && !row.archived), "A conta " + row.name + " está arquivada ou desativada.")
  check(row.openingOn, "Informe o saldo inicial de " + row.name + " antes de movimentar.")
  check(dayOf(row.openingOn) <= on, row.name + " começou em " + br(dayOf(row.openingOn)) + ". Use essa data ou uma posterior.")
}

/** Physical cash follows the shift: with the drawer open it is a sangria or suprimento, with the same checks as in the Caixa. */
async function drawerSide(tx: Tx, who: Operator, entry: NewEntry): Promise<{ cashMovementId?: number; afterShiftId?: number }> {
  const leaving = entry.from === drawerAccount
  if (entry.cashMovementId) {
    const [row] = await tx.$queryRaw<{ kind: string; amount: Prisma.Decimal; day: string }[]>`
      SELECT kind::text, amount, to_char("createdAt" AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS day FROM "CashMovement" WHERE id = ${entry.cashMovementId} FOR UPDATE`
    check(row && row.kind === (leaving ? "withdrawal" : "deposit") && row.amount.times(100).toNumber() === entry.cents, "O valor deve ser igual ao da movimentação do caixa.")
    check(!await tx.financeEntry.count({ where: { cashMovementId: entry.cashMovementId } }), "Esta movimentação do caixa já foi classificada.")
    check(row.day === entry.on, "Use a data da movimentação do caixa, " + br(row.day) + ".")
    return { cashMovementId: entry.cashMovementId }
  }
  if (entry.afterShiftId) {
    const shift = await tx.cashShift.findUnique({ where: { id: entry.afterShiftId } })
    check(shift?.closedAt, "Turno inválido.")
    return { afterShiftId: shift.id }
  }
  const last = await tx.cashShift.findFirst({ orderBy: { id: "desc" }, select: { id: true } })
  check(last, "Abra o caixa antes de movimentar o dinheiro da gaveta.")
  await tx.$queryRaw`SELECT id FROM "CashShift" WHERE id = ${last.id} FOR UPDATE`
  const shift = await tx.cashShift.findUniqueOrThrow({ where: { id: last.id }, include: { payments: true, movements: true, refunds: { select: { method: true, refund: true } }, between: { where: { releasedAt: null } } } })
  const amount = new Prisma.Decimal(reais(entry.cents))
  check(entry.on === today(), "O dinheiro da gaveta só pode ser movimentado hoje. Para dias anteriores, use a sangria já registrada.")
  if (shift.closedAt) {
    const left = shift.between.reduce((sum, e) => e.toId === drawerAccount ? sum.plus(e.amount) : sum.minus(e.amount), shift.counted!)
    check(!leaving || amount.lte(left), "A última contagem deixou " + money(left.toNumber()) + " na gaveta.")
    return { afterShiftId: shift.id }
  }
  check(who.access["cash.correct"] && canOperateShift(who.staff, shift.openedBy), "Sua função não permite movimentar este caixa.")
  check(!leaving || amount.lte(balance(shift.opening, shift.payments, shift.movements, shift.refunds).expected), "Dinheiro insuficiente no caixa.")
  const movement = await tx.cashMovement.create({ data: { ...by(who), shiftId: shift.id, amount, kind: leaving ? "withdrawal" : "deposit",
    reason: (entry.restricted ? "Despesa com pessoal" : entry.description).slice(0, 240) } })
  return { cashMovementId: movement.id }
}

/** The only place that writes entries. Runs inside the caller's transaction, after its own rows are locked. */
export async function postEntry(tx: Tx, who: Operator, entry: NewEntry): Promise<FinanceEntry> {
  check(Number.isSafeInteger(entry.cents) && entry.cents > 0, "Informe um valor maior que zero.")
  check(entry.on <= today(), "Use a data em que o dinheiro entrou ou saiu. Para o futuro, agende.")
  await assertOpen(tx, entry.on)
  const sides = [entry.from, entry.to].filter(id => id !== null && id !== undefined)
  for (const id of [...sides].sort()) await usable(tx, id, entry.on, entry.reversesId !== undefined)
  const drawer = sides.includes(drawerAccount) ? await drawerSide(tx, who, entry) : {}
  return tx.financeEntry.create({ data: { ...by(who), kind: entry.kind, on: date(entry.on), amount: reais(entry.cents), fromId: entry.from ?? null, toId: entry.to ?? null,
    description: text(entry.description).slice(0, 200), note: text(entry.note ?? "").slice(0, 240), restricted: entry.restricted ?? false, ownerKind: entry.ownerKind, courierId: entry.courierId,
    reversesId: entry.reversesId, classified: !!entry.cashMovementId, ...drawer } })
}

/**
 * An opposite entry on the same day, or today when that month is closed or the money is in the drawer. The original stays.
 * An entry that only classified an earlier sangria is released instead: that cash left the drawer whatever it was for, so
 * nothing may come back. Returns the day the correction belongs to.
 */
export async function reverseEntry(tx: Tx, who: Operator, id: number, reason: string) {
  await tx.$queryRaw`SELECT id FROM "FinanceEntry" WHERE id = ${id} FOR UPDATE`
  const row = await tx.financeEntry.findUnique({ where: { id }, include: { reversal: true } })
  check(row && !row.reversesId && !row.reversal && !row.releasedAt, "Lançamento indisponível ou já estornado.")
  check(reason.trim(), "Informe o motivo.")
  check(!await tx.reconciliationItem.count({ where: { active: true, ref: { in: ["entry:" + id, ...(row.cashMovementId ? ["cash:" + row.cashMovementId] : [])] } } }), "Este lançamento está conciliado. Desfaça a conciliação antes.")
  if (row.classified) {
    await assertOpen(tx, dayOf(row.on))
    await tx.financeEntry.update({ where: { id }, data: { cashMovementId: null, releasedMovementId: row.cashMovementId, releasedAt: new Date(), releasedBy: who.actor, releaseReason: text(reason).slice(0, 240) } })
    return { id: null, on: row.on }
  }
  const drawer = [row.fromId, row.toId].includes(drawerAccount)
  const on = drawer || await isClosed(tx, dayOf(row.on)) ? today() : dayOf(row.on)
  return postEntry(tx, who, { kind: row.kind, on, cents: row.amount.times(100).toNumber(), from: row.toId, to: row.fromId, description: "Estorno · " + row.description, note: reason, restricted: row.restricted,
    ownerKind: row.ownerKind as OwnerKind ?? undefined, courierId: row.courierId ?? undefined, reversesId: row.id })
}

export async function transfer(tx: Tx, who: Operator, input: { from: string; to: string; cents: number; on: string; note: string; cashMovementId?: number; afterShiftId?: number }) {
  check(input.from !== input.to, "Escolha duas contas diferentes.")
  const names = new Map((await tx.paymentAccount.findMany({ where: { id: { in: [input.from, input.to] } }, select: { id: true, name: true } })).map(a => [a.id, a.name]))
  const description = `${names.get(input.from)} → ${names.get(input.to)}`
  const entry = await postEntry(tx, who, { kind: "transfer", description, ...input })
  await record(tx, who, "Transferência", description, [money(input.cents / 100), br(input.on), text(input.note)].filter(Boolean).join(" · "))
  return entry.id
}

/** Sets an account to what it really has, through a visible entry. The drawer only changes through its count. */
export async function adjustBalance(tx: Tx, who: Operator, input: { account: string; expectedCents: number; actualCents: number; on: string; note: string }, current: number) {
  check(input.account !== drawerAccount, "O saldo da gaveta é acertado na contagem do turno.")
  check(text(input.note), "Informe o motivo do ajuste.")
  check(current === input.expectedCents, "O saldo mudou. Confira o valor.")
  const difference = input.actualCents - current
  check(difference !== 0, "O saldo já é esse.")
  await postEntry(tx, who, { kind: "adjustment", on: input.on, cents: Math.abs(difference), [difference > 0 ? "to" : "from"]: input.account, description: "Ajuste de saldo", note: input.note })
  const { name } = await tx.paymentAccount.findUniqueOrThrow({ where: { id: input.account }, select: { name: true } })
  await record(tx, who, "Ajuste de saldo", name, [money(current / 100) + " → " + money(input.actualCents / 100), br(input.on), text(input.note)].join(" · "))
}

export async function ownerMovement(tx: Tx, who: Operator, input: { kind: OwnerKind; account: string; cents: number; on: string; note: string; cashMovementId?: number }) {
  const label = ownerKinds[input.kind]
  await postEntry(tx, who, { kind: "owner", ownerKind: input.kind, on: input.on, cents: input.cents, [input.kind === "contribution" ? "to" : "from"]: input.account, description: "Sócios · " + label, note: input.note, cashMovementId: input.cashMovementId })
  await record(tx, who, "Movimento dos sócios", label, [money(input.cents / 100), br(input.on), text(input.note)].filter(Boolean).join(" · "))
}
