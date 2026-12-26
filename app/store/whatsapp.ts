import type { OrderKind } from "../src/store/config.ts"
import type { Track } from "../src/store/model.ts"
import { money } from "./store.ts"

/** Opens a conversation with the restaurant. The customer still reads the message and sends it. */
export const whatsLink = (number: string, text = "") => "https://wa.me/" + (number.length <= 11 ? "55" : "") + number + (text && "?text=" + encodeURIComponent(text))

/** `says` opens the message; `asks` ends it, for the customer to complete. */
export type Topic = { label: string; says: string; asks?: string }
const change: Topic = { label: "Mudar o pedido", says: "Quero mudar meu pedido.", asks: "O que mudar" }, address: Topic = { label: "Mudar o endereço", says: "Quero mudar o endereço da entrega.", asks: "Novo endereço" }
const charge: Topic = { label: "Cobrança errada", says: "A cobrança do meu pedido está errada.", asks: "O que aconteceu" }, late: Topic = { label: "Está demorando", says: "Meu pedido está demorando." }, other: Topic = { label: "Outro assunto", says: "Quero falar sobre meu pedido." }

/** The usual problems at this point of the order. */
export function topicsOf(track: Track): Topic[] {
  const done = (key: string) => track.steps.some(s => s.key === key && s.done), delivery = track.kind === "delivery"
  if (track.state === "submitted") return [{ label: "Ninguém confirmou", says: "Meu pedido ainda não foi confirmado." }, change, ...(delivery ? [address] : []), other]
  if (track.state === "failed" || track.state === "returned") return [{ label: "Quero receber o pedido", says: "Meu pedido não foi entregue e quero combinar uma nova entrega." }, address, charge, other]
  if (track.state !== "accepted") return [{ label: "Já paguei", says: "Já paguei este pedido e quero saber sobre a devolução." }, { label: "Saber o motivo", says: "Quero saber por que meu pedido não foi aceito ou foi cancelado." }, other]
  if (done("done")) return [{ label: "Faltou um item", says: "Faltou um item no meu pedido.", asks: "O que faltou" }, { label: "Veio item errado", says: "Veio um item errado no meu pedido.", asks: "O que veio errado" }, { label: "Veio frio", says: "Meu pedido veio frio.", asks: "Quais itens" }, { label: "Problema na qualidade", says: "Tive um problema com a qualidade do pedido.", asks: "O que aconteceu" },
    ...(delivery ? [{ label: "Não recebi o pedido", says: "Meu pedido aparece como entregue, mas não recebi." }] : []), charge, other]
  if (track.pix) return [{ label: track.pix.card ? "Problema com o cartão" : "Problema com o Pix", says: `Tive um problema com o ${track.pix.card ? "cartão" : "Pix"} do meu pedido.`, asks: "O que aconteceu" }, change, ...(delivery ? [address] : []), other]
  return [late, ...(done("ready") ? [] : [change]), ...(delivery ? done("dispatched") ? [{ label: "Entregador não me achou", says: "O entregador não está encontrando meu endereço.", asks: "Ponto de referência" }] : [address] : []), charge, other]
}

const kinds: Record<OrderKind, string> = { delivery: "Entrega", pickup: "Retirada", table: "Mesa" }, most = 15
const when = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
/** The message with the order. It leaves out the address, the name and the secret of this page: the restaurant finds them by the code. */
export function helpText(track: Track, topic: Topic) {
  const { lines } = track, rest = lines.length - most
  return [`Olá! ${topic.says}`, "", `*Pedido ${track.code}*${track.number && !track.totem ? " · número " + track.number : ""}`, "Feito em " + when.format(new Date(track.createdAt)).replace(", ", " às "),
    `${track.kind === "table" && track.table ? "Mesa " + track.table : kinds[track.kind]} · ${track.title}`, "",
    ...lines.slice(0, most).map(l => `${l.quantity}× ${l.name}${l.about.length ? ` (${l.about.join(", ")})` : ""}`), ...(rest > 0 ? [`e mais ${rest} ${rest === 1 ? "item" : "itens"}`] : []), "",
    `Total: ${money(track.totalCents)} · ${track.payment}`, ...(topic.asks ? ["", topic.asks + ": "] : [])].join("\n")
}
