import type { ChatRow } from "./model"

const stamp = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
export const at = (time: string) => stamp.format(new Date(time))
const clock = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }), calendar = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" })
export const timeOf = (time: string) => clock.format(new Date(time))
export const dayOf = (time: string) => calendar.format(new Date(time))
export const phoneText = (phone: string) => phone.replace(/^\+55(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3")
export const nameOf = (chat: Pick<ChatRow, "name" | "customer" | "phone">) => chat.customer || chat.name || phoneText(chat.phone)
