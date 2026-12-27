import type { DeliveryPlan } from "../../../src/areas.ts"
import { normalize } from "../../../src/search.ts"

const plain = (text: string) => normalize(text).replace(/[^a-z0-9]+/g, " ").trim()
const set = (words: string) => new Set(words.split(" "))
const thing = set("entrega entregar entregam entregas frete delivery taxa"), asking = set("quanto qto qnto qual valor preco taxa frete cobra cobram custa custo")
/** All that may stand before the delivery in a question about its fee, and around the place. */
const around = set("oi ola opa bom boa dia tarde noite tudo bem e eh a o as os de da do que queria gostaria saber me diz fala tem ta esta fica ficaria sai seria custa custo quanto qto qnto qual valor preco cobra cobram cobrar voces vcs vc voce pela por favor entrega entregar entregas frete delivery taxa gratis ai aqui")
const before = set("para pra pro no na em ate")

/** Null unless the fee is all that is asked. `place` is what the customer said of where, if anything. */
export function feeAsk(text: string): { place: string } | null {
  const said = plain(text).split(" "), at = said.findIndex(w => thing.has(w))
  if (at < 0 || !said.some(w => asking.has(w)) || !said.slice(0, at).every(w => around.has(w) || w === "pra" || w === "para")) return null
  let rest = said.slice(at + 1)
  while (rest.length && around.has(rest[0])) rest = rest.slice(1)
  while (rest.length && around.has(rest.at(-1)!)) rest = rest.slice(0, -1)
  if (!rest.length) return { place: "" }
  if (!before.has(rest[0]) || rest.length > 14 || rest.some(w => asking.has(w))) return null
  return { place: rest.slice(1).join(" ") }
}

const active = (plan: DeliveryPlan) => plan.areas.filter(a => a.active)
/** The lowest and the highest fee. */
export function feeSpan(plan: DeliveryPlan) {
  const fees = active(plan).length ? active(plan).map(a => a.feeCents ?? plan.feeCents) : [plan.feeCents]
  return { from: Math.min(...fees), to: Math.max(...fees) }
}
/** The one area whose name the customer wrote. */
export function areaNamed(plan: DeliveryPlan, place: string) {
  const found = active(plan).filter(a => plain(a.name) && ` ${place} `.includes(` ${plain(a.name)} `))
  return found.length === 1 ? { name: found[0].name, feeCents: found[0].feeCents ?? plan.feeCents } : null
}
