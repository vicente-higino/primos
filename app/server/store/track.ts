import type { Prisma } from "../../generated/prisma/client.ts"
import type { OrderKind } from "../../src/store/config.ts"
import { hourText, timeText, whenText } from "../../src/store/hours.ts"
import type { PastOrder, Step, Track } from "../../src/store/model.ts"
import { fullyPaid } from "../receipts.ts"
import { db } from "../db.ts"
import { paperKitchen } from "../stations.ts"
import { detailsOf } from "./orders.ts"
import { payNow } from "./charges.ts"
import { pixFor } from "./pix.ts"
import { digest } from "./state.ts"

export const include = { charges: { orderBy: { createdAt: "desc" as const }, select: { card: true, payload: true, problem: true, state: true, review: true, url: true, cancelAsked: true, confirmedAt: true, refunds: { select: { state: true } } } }, visit: { select: { table: { select: { name: true } } } }, feedback: { select: { onlineId: true } }, events: { where: { action: { in: ["Aceito", "Pix recebido", "Pagamento recebido", "Cortesia", "Cobrar na entrega", "Cobrar na retirada"] } }, orderBy: { id: "asc" as const }, select: { action: true, createdAt: true } },
  order: { select: { id: true, charges: { where: { state: "confirmed" }, select: { id: true } }, number: true, status: true, canceledAt: true, heldUntil: true, awaitingPix: true, total: true, updatedAt: true, promisedAt: true,
    events: { select: { toStatus: true, fromStatus: true, changedAt: true }, orderBy: { id: "asc" as const } },
    delivery: { select: { state: true, arrival: true, events: { select: { state: true, createdAt: true }, orderBy: { id: "asc" as const } } } } } } } satisfies Prisma.OnlineOrderInclude
export type Row = Prisma.OnlineOrderGetPayload<{ include: typeof include }>

const ends = { rejected: "Pedido recusado", expired: "O restaurante não respondeu a tempo", canceled: "Pedido cancelado" } as const
/** Changes of a choice as short lines: "Sem cebola", "Ponto: ao ponto", "+ 2× Bacon". Keys of the menu never reach the page. */
export function choicesText(changes: Record<string, string>, names: Map<string, string>) {
  return Object.entries(changes).flatMap(([full, value]) => {
    const inner = /^@([^:]+):(.*)$/.exec(full), key = inner ? inner[2] : full, name = inner ? names.get(inner[1]) : undefined, put = (text: string) => [name ? name + " · " + text : text]
    if (key.startsWith("-")) return put("Sem " + key.slice(1).toLowerCase())
    if (key.startsWith("+")) return put("+ " + (/^\d+$/.test(value) && value !== "1" ? value + "× " : "") + key.slice(1) + (/^\d+$/.test(value) ? "" : " · " + value))
    if (key.startsWith("#")) { const label = names.get(key); return label ? put((value !== "1" ? value + "× " : "") + label) : [] }
    return put(key + ": " + value)
  })
}
async function optionNames(version: number, lines: { productId: string }[]) {
  const menu = await db.menuRevision.findUnique({ where: { version }, select: { items: true } }), items = (menu?.items ?? []) as unknown as import("../../src/catalog.ts").MenuItem[], names = new Map<string, string>()
  const wanted = new Set(lines.map(l => l.productId))
  for (const item of items) { const used = wanted.has(item.id) || items.some(i => wanted.has(i.id) && i.components?.some(c => c.productId === item.id)); if (!used) continue
    names.set(item.id, item.name); for (const g of item.groups) for (const o of g.options) if (o.id) names.set("#" + o.id, o.label) }
  return names
}

function statusOf(row: Row): Track["state"] {
  const { order } = row
  if (row.state !== "accepted" || !order) return row.state === "accepted" ? "submitted" : row.state
  if (order.canceledAt) return "canceled"
  if (order.delivery?.state === "failed") return "failed"
  return order.delivery?.state === "returned" ? "returned" : "accepted"
}
/** Whether anything can still change, so the page keeps listening. */
export const isOpen = (row: Row) => { const s = statusOf(row); return s === "paying" || s === "submitted" || row.charges.some(c => c.refunds.some(r => r.state === "pending")) || s === "failed" || s === "returned" || (s === "accepted" && row.order!.status !== "completed" && row.order!.delivery?.state !== "delivered") }

/** The order as its customer may see it. A list of what is allowed, never a copy of the order. */
export async function project(row: Row, now = Date.now()): Promise<Track> {
  const d = detailsOf(row), { order } = row, state = statusOf(row), kind: OrderKind = d.kind, job = order?.delivery
  const last = (status: string) => order?.events.findLast(e => e.toStatus === status && e.fromStatus !== null)?.changedAt.toISOString() ?? null
  const accepted = row.events.find(e => e.action === "Aceito")?.createdAt.toISOString() ?? null, held = !!order?.heldUntil && !order.canceledAt, waiting = !!order?.awaitingPix && state === "accepted"
  const pix = waiting ? await pixFor({ ...row, order }, now) : state === "paying" ? payNow(row, now) : null, money = row.charges.find(c => c.state === "confirmed" && !c.problem) ?? row.charges.find(c => c.state === "confirmed"), first = !!d.method?.first && d.totalCents > 0
  const back = money?.refunds.length ? money.refunds.every(r => r.state === "confirmed" || r.state === "manual") ? money.card ? " O valor foi devolvido ao seu cartão. O prazo na fatura depende do banco." : " Seu Pix foi devolvido." : money.card ? " O valor pago está voltando para o seu cartão." : " Seu Pix está sendo devolvido." : "", later = row.events.some(e => e.action.startsWith("Cobrar"))
  // On paper nobody taps the start: the kitchen has the slip from the moment it is not held.
  const cooking = !!order && !held && !waiting && (order.status !== "new" || await paperKitchen()), ready = !!order && (order.status === "ready" || order.status === "completed")
  const left = !!job && (job.state === "dispatched" || job.state === "delivered"), done = !!order && (job ? job.state === "delivered" : order.status === "completed")
  const leftAt = job?.events.findLast(e => e.state === "dispatched")?.createdAt.toISOString() ?? null, doneAt = job ? job.events.findLast(e => e.state === "delivered")?.createdAt.toISOString() ?? null : last("completed")
  const step = (key: Step, label: string, at: string | null, isDone: boolean) => ({ key, label, at: isDone ? at : null, done: isDone })
  const steps = [...(first ? [step("paid", "Pagamento aprovado", money?.confirmedAt?.toISOString() ?? null, !!money)] : [step("sent", "Pedido enviado", row.createdAt.toISOString(), true)]), step("confirmed", "Pedido confirmado", accepted, !!order),
    ...(d.method?.prepay && !first && !later ? [step("paid", "Pagamento confirmado", row.events.findLast(e => ["Pix recebido", "Pagamento recebido", "Cortesia"].includes(e.action))?.createdAt.toISOString() ?? null, !!order && !waiting)] : []),
    ...(row.slot && (held || !cooking) ? [step("scheduled", "Agendado para " + timeText(+row.slot), accepted, !!order)] : []),
    step("preparing", "Em preparo", last("preparing"), cooking), step("ready", kind === "pickup" ? "Pronto para retirada" : "Pronto", last("ready"), ready),
    ...(kind === "delivery" ? [step("dispatched", "Saiu para entrega", leftAt, left)] : []), step("done", kind === "delivery" ? "Entregue" : kind === "pickup" ? "Retirado" : "Servido", doneAt, done)]
  const expected = !order ? +row.promisedAt : job ? +job.arrival : +order.promisedAt, when = row.slot && !cooking ? whenText(+row.slot, now) : hourText(timeText(expected))
  const [title, detail] = state === "submitted" ? ["Aguardando o restaurante", "Seu pedido chegou ao restaurante e ainda não foi confirmado." + (first && money ? " Se não for aceito, o valor volta para " + (money.card ? "o seu cartão." : "a sua conta.") : d.method?.prepay && !first ? " O código do Pix aparece depois da confirmação." : "")]
    : state === "rejected" || state === "expired" ? [state === "expired" && first && !money ? "O pagamento não foi concluído" : ends[state], (row.message ?? (back ? "" : "Nada será cobrado.")) + back] : state === "canceled" ? [ends.canceled, order ? order.charges.length ? back.trim() || "Fale com o restaurante sobre a devolução do pagamento." : row.pixSaidAt ? "Se você já pagou, fale com o restaurante sobre a devolução." : "Fale com o restaurante se tiver dúvidas." : back.trim() || (first ? "Nada foi cobrado." : "")]
    : state === "failed" ? ["Não conseguimos entregar", "O entregador não encontrou você. Fale com o restaurante."] : state === "returned" ? ["O pedido voltou ao restaurante", "Fale com o restaurante para combinar a entrega."]
    : pix?.card ? { preparing: ["Abrindo o pagamento", "Aguarde alguns segundos nesta página."], open: ["Falta pagar com cartão", "O restaurante recebe o pedido assim que o pagamento for aprovado."], review: ["Pagamento em análise", "O Mercado Pago está conferindo. O restaurante recebe o pedido se for aprovado."],
      refused: ["Cartão recusado", "Nada foi cobrado. Tente de novo ou fale com o restaurante."], failed: ["O pagamento não abriu", "Nada foi cobrado. Tente de novo ou fale com o restaurante."], over: ["O prazo do pagamento terminou", "Nada foi cobrado. Faça o pedido de novo."] }[pix.card.state]
    : pix?.preparing ? ["Gerando o código Pix", "Aguarde alguns segundos nesta página."]
    : pix?.automatic ? pix.code ? ["Falta pagar o Pix", "O restaurante recebe o pedido assim que o pagamento for confirmado."] : ["O prazo do Pix terminou", "Se você não pagou, faça o pedido de novo. Se pagou agora há pouco, aguarde nesta página."]
    : pix ? pix.said ? ["Conferindo seu Pix", "O preparo começa quando o restaurante confirmar o pagamento."] : pix.code ? ["Pague o Pix para começar", "O preparo começa quando o restaurante confirmar o pagamento."] : ["O prazo do Pix terminou", "Se você já pagou, avise abaixo. Se não, fale com o restaurante."]
    : done ? [kind === "delivery" ? "Pedido entregue" : kind === "pickup" ? "Pedido retirado" : "Pedido servido", ""] : left ? ["Saiu para entrega", "Previsão de chegada " + when.replace(/^(?=\d)/, "às ") + "."]
    : ready ? [kind === "pickup" ? "Pronto para retirada" : "Pedido pronto", kind === "delivery" ? "Aguardando o entregador." : ""] : cooking ? ["Em preparo", "Previsão " + when.replace(/^(?=\d)/, "às ") + "."]
    : held ? ["Pedido agendado", "Para " + when + "."] : ["Pedido confirmado", "Previsão " + when.replace(/^(?=\d)/, "às ") + "."]
  const paid = !order ? !!money && !back : order.total.toNumber() > 0 && await fullyPaid(db as unknown as Prisma.TransactionClient, order.id, order.total), names = await optionNames(row.menuVersion, d.lines), closed = state === "accepted" && done
  const collect = kind === "delivery" ? " na entrega" : kind === "pickup" ? " na retirada" : ""
  return { code: row.totem && order ? order.number : row.code, ...(row.totem ? { totem: true as const } : {}), kind, state, steps, title, detail, number: order?.number ?? null, createdAt: row.createdAt.toISOString(), updatedAt: (order && order.updatedAt > row.createdAt ? order.updatedAt : row.decidedAt ?? row.createdAt).toISOString(), deadline: state === "submitted" ? row.deadline.toISOString() : null,
    expectedAt: ["submitted", "accepted"].includes(state) && !done && !waiting ? new Date(expected).toISOString() : null, slot: row.slot?.toISOString() ?? null,
    lines: d.lines.map(l => ({ productId: l.productId, quantity: l.quantity, name: l.name, changes: l.changes, notes: l.notes, cents: l.unitCents * l.quantity, about: choicesText(l.changes, names) })),
    itemsCents: d.itemsCents, discountCents: d.discountCents, cashbackCents: d.cashbackCents, feeCents: d.feeCents, feeDiscountCents: d.feeDiscountCents, totalCents: order ? Math.round(order.total.toNumber() * 100) || d.totalCents : d.totalCents, offers: d.offers.map(({ name, cents }) => ({ name, cents })),
    payment: d.method ? d.method.prepay && !later ? d.method.name : (d.method.card ? "Cartão" : d.method.prepay ? "Pix" : d.method.name) + collect + (d.tenderedCents ? " · troco para R$ " + (d.tenderedCents / 100).toFixed(2).replace(".", ",") : "") : "Pagamento no caixa", paid, pix,
    address: d.place ? [d.place.street, d.place.number, d.place.complement, d.place.district].filter(Boolean).join(", ") : "", table: d.table ?? "",
    canCancel: !row.totem && (state === "submitted" || (state === "paying" && !row.charges[0]?.review) || (state === "accepted" && order!.status === "new" && !row.cancelAskedAt)), cancelAsked: !!row.cancelAskedAt && !order?.canceledAt, canRate: !row.totem && closed && !row.feedback, canRepeat: !row.totem && (closed || ["rejected", "expired", "canceled"].includes(state)) }
}

export const byToken = (token: string) => db.onlineOrder.findUnique({ where: { tokenHash: digest(token) }, include })
export async function pastOrders(accountId: number): Promise<PastOrder[]> {
  const rows = await db.onlineOrder.findMany({ where: { accountId }, orderBy: { createdAt: "desc" }, take: 40, include })
  return rows.map(row => { const d = detailsOf(row); return { id: row.id, code: row.code, at: row.createdAt.toISOString(), kind: d.kind, state: statusOf(row), open: isOpen(row), totalCents: d.totalCents, items: d.lines.map(l => l.quantity + "× " + l.name).join(", "),
    lines: d.lines.map(({ id, productId, quantity, changes, notes }) => ({ id, productId, quantity, changes, notes })) } })
}
export async function pastOrder(accountId: number, id: string) {
  const row = await db.onlineOrder.findFirst({ where: { id, accountId }, include })
  return row && project(row)
}
