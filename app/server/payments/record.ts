import { Prisma, type Payment } from "../../generated/prisma/client.ts"
import { financialDate } from "../../src/finance.ts"
import { allowedFor, external, feeBack, feeOf, fits, ruleInForce, settlementDay, type Sale } from "../../src/payments.ts"
import { feeRow, paymentConfig, PaymentError } from "./config.ts"
import { chargeCredit, refundCredit, repayCredit, reverseCredit } from "./credit.ts"

type Tx = Prisma.TransactionClient
export type MethodChoice = {
  method: string; terminalId?: string
  /** The operator stated that the money was checked, for methods that ask for it. */
  confirmed?: boolean
  /** Settings the operator saw. Another version means the button may now mean something else. */
  methodVersion?: number
}

/**
 * Checks a choice against the settings in force now, whatever the screen showed, and holds them until the payment commits.
 * `planned` is for money a courier already collected in the method agreed for the door: it is recorded as it happened,
 * even if the method was turned off meanwhile. `online` is for money a provider confirmed: no machine took part in it.
 */
export async function chooseMethod(tx: Tx, choice: MethodChoice, { login, sale, planned = false, online = false }: { login: string; sale?: Sale; planned?: boolean; online?: boolean }) {
  await tx.$queryRaw`SELECT id FROM "PaymentMethod" WHERE id = ${choice.method} FOR SHARE`
  const row = await tx.paymentMethod.findUnique({ where: { id: choice.method } })
  const info = (await paymentConfig(tx)).methods.find(m => m.id === choice.method)
  if (!row || !info) throw new PaymentError("Forma de pagamento desconhecida. Atualize a tela.")
  if (!planned) {
    if (!info.active) throw new PaymentError(row.name + " não está mais disponível. Escolha outra forma de pagamento.")
    if (choice.methodVersion !== undefined && choice.methodVersion !== row.version) throw new PaymentError("A forma de pagamento mudou. Confira antes de registrar.")
    if (sale && !fits(info, sale)) throw new PaymentError(row.name + " não é aceito neste tipo de pedido.")
    const staff = info.roleIds.length ? await tx.staff.findUnique({ where: { login }, select: { role: { select: { id: true, system: true } } } }) : null
    if (info.roleIds.length && (!staff || !allowedFor(info, staff.role))) throw new PaymentError("Sua função não pode registrar " + row.name + ".")
  }
  if (info.confirm && !choice.confirmed) throw new PaymentError("Confirme que o valor em " + row.name + " foi conferido.")
  const terminalId = online ? undefined : choice.terminalId ?? (info.terminals.length === 1 ? info.terminals[0].id : undefined)
  if (terminalId && !info.terminals.some(t => t.id === terminalId)) throw new PaymentError("Esta maquininha não aceita " + row.name + ". Escolha outra.")
  if (!terminalId && info.pickTerminal && !online) throw new PaymentError(info.terminals.length ? "Escolha a maquininha." : "Nenhuma maquininha em uso aceita " + row.name + ".")
  if (terminalId) await tx.$queryRaw`SELECT id FROM "PaymentTerminal" WHERE id = ${terminalId} FOR SHARE`
  const terminal = terminalId ? await tx.paymentTerminal.findUniqueOrThrow({ where: { id: terminalId } }) : null
  const accountId = terminal?.accountId ?? row.accountId
  const account = accountId ? await tx.paymentAccount.findUniqueOrThrow({ where: { id: accountId } }) : null
  return { row, terminal, account }
}
export type ChosenMethod = Awaited<ReturnType<typeof chooseMethod>>

/** The settings as they are now, copied into the payment. No rule means an unknown fee and no expected settlement. */
async function terms(tx: Tx, { row, terminal, account }: ChosenMethod, amount: Prisma.Decimal, paidAt: Date) {
  const base = { method: row.id, category: row.category, methodName: row.name, terminalId: terminal?.id, terminalName: terminal?.name, accountId: account?.id, accountName: account?.name }
  if (row.category === "cash") return { ...base, fee: 0, net: amount }
  if (!external(row.category)) return base
  const day = financialDate(paidAt.getTime())
  const rule = ruleInForce((await tx.paymentFee.findMany({ where: { methodId: row.id } })).map(feeRow), row.id, terminal?.id ?? null, day)
  if (!rule) return base
  const total = amount.times(100).toNumber(), fee = feeOf(total, rule)
  return { ...base, feePercent: rule.percent / 10_000, feeFixed: rule.fixedCents / 100, feeRefundable: rule.refundable,
    fee: fee / 100, net: (total - fee) / 100, settlesOn: new Date(settlementDay(day, rule.settlementDays, rule.businessDays)) }
}

type Target = { orderId: string; customer: number | null } | { repays: number }
/** The only place that creates payments. Call after locking the shift and then the order. Without a shift and an actor, a provider confirmed it. */
export async function recordPayment(tx: Tx, target: Target, chosen: ChosenMethod, data: {
  shiftId: number | null; amount: Prisma.Decimal; tendered: Prisma.Decimal; actor: string | null; deviceId: string; paidAt?: Date; replacesId?: number
}) {
  const { actor, deviceId, amount, paidAt = new Date(), ...rest } = data
  const by = { actor: actor ?? "", deviceId }
  const credit = chosen.row.category === "customerCredit"
  if ("repays" in target && credit) throw new PaymentError("Escolha como o cliente está pagando a dívida.")
  if (!actor && (credit || "repays" in target)) throw new PaymentError("Este recebimento precisa de um operador.")
  const payment = await tx.payment.create({ data: { ...rest, ...await terms(tx, chosen, amount, paidAt), amount, paidAt, deviceId, recordedBy: actor,
    ...("repays" in target ? { customerId: target.repays } : { orderId: target.orderId }) } })
  if ("repays" in target) await repayCredit(tx, target.repays, payment.id, amount, by)
  else if (credit) await chargeCredit(tx, target.customer, payment.id, amount, by)
  return payment
}

/** Keeps the receipt, marked as reversed, and takes it out of the customer's debt. Refused once its money was reconciled. */
export async function reversePayment(tx: Tx, payment: Pick<Payment, "id">, reason: string, by: { actor: string; deviceId: string }) {
  // Reconciling locks the same row, so the check below cannot miss one in progress.
  await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${payment.id} FOR UPDATE`
  if (await tx.settlementItem.count({ where: { paymentId: payment.id, active: true } }))
    throw new PaymentError("Este recebimento já foi conciliado. Desfaça a conciliação antes.")
  await tx.payment.update({ where: { id: payment.id }, data: { reversedAt: new Date(), reversedBy: by.actor, reversalReason: reason, reversalDevice: by.deviceId } })
  await reverseCredit(tx, payment.id, reason, by)
}

/** Provider fee given back with a refund, or null when the fee is unknown. Also lowers a Fiado debt. */
export async function refundEffects(tx: Tx, paymentId: number, refund: Prisma.Decimal, reason: string, by: { actor: string; deviceId: string }) {
  await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${paymentId} FOR UPDATE`
  const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { refunds: { select: { refund: true } } } })
  await refundCredit(tx, paymentId, refund, reason, by)
  if (payment.fee === null || payment.feePercent === null) return payment.category === "cash" ? 0 : null
  if (!payment.feeRefundable) return 0
  const units = (value: Prisma.Decimal) => value.times(100).toNumber()
  const before = payment.refunds.reduce((sum, r) => sum + units(r.refund), 0)
  return feeBack(units(payment.amount), payment.feePercent.times(10_000).toNumber(), before, units(refund)) / 100
}
