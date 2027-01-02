import { randomUUID } from "node:crypto"
import type { WaChat } from "../../../generated/prisma/client.ts"
import type { AddressMatch } from "../../../src/addresses.ts"
import { locate, quote as quoteArea, type DeliveryPlan, type Point } from "../../../src/areas.ts"
import { cents } from "../../../src/cash.ts"
import type { MenuItem } from "../../../src/catalog.ts"
import { phoneKey } from "../../../src/customers.ts"
import type { NewRestaurantOrder } from "../../../src/domain.ts"
import { ticketStations } from "../../../src/kitchen.ts"
import { halfKeys, initialChoices, prepare, prepMinutes, usesHalves, withRemovals } from "../../../src/recipes.ts"
import { normalize } from "../../../src/search.ts"
import { missingRemovals } from "../../../src/stock.ts"
import { kitchenDelay } from "../../../src/times.ts"
import { deliveryPlan } from "../../areas.ts"
import { pricedLines, priceSale } from "../../crm/pricing.ts"
import { deliveryData } from "../../delivery.ts"
import { confirmed } from "../../entrances.ts"
import { kitchenLoad } from "../../load.ts"
import { withGoogle } from "../../geocoder.ts"
import { lookup, metresBetween, streetsWithin } from "../../maps.ts"
import { MenuInvalid } from "../../menu.ts"
import { priceOrder, type Agreed } from "../../orders.ts"
import { checkDraftStock, stockMenu, unavailableIngredients, type Tx } from "../../stock.ts"
import { areaAt } from "../../store/orders.ts"
import type { Doubt } from "./change.ts"
import type { Decision } from "./model.ts"
import { payOptions, type Ahead, type PayOption } from "./payments.ts"
import { sellable } from "./model.ts"
import { pizzaOf, accounted, addedIn, meatsSaid, flavoursIn, namedOut, partsByName, takenPlainly, type Reading, alreadyWith, askedOnes, askedTimes, onlyChoice, byChoice, asksOption, choicesOff, counted, countedIn, stillThere, without, countMismatches, fixedIngredients, flat, like, wordsOf, type Detail, friesNamed, hasSauce, lacksCheese, leftOut, lineMismatches, sharedAmong, listed, mentioned, parts, plainlyOff, quantityReply, relishOff, removals, quantitySaid as countSaid, takenOff, takesOff, unitsOf, unknownOff, whichSauces } from "./listing.ts"
import { namedIn, paidExtra, spoken } from "./prices.ts"
import { brief, literal, type Reading2 } from "./second.ts"
import { courtesy } from "./speech.ts"
import { reais, taps, words, type Choice } from "./words.ts"

export type LiveLine = { id: string; productId: string; name: string; quantity: number; changes: Record<string, string>; notes?: string }
export type LiveAddress = { street: string; number: string; complement: string; district: string; reference: string; city: string }
export type Check = { id: string; name: string; productId: string } & (
  | { kind: "quantity"; expected: number; actual: number; split: boolean }
  | ({ line: string } & Detail)
)

export type Asked = "check" | "items" | "type" | "address" | "number" | "district" | "pin" | "near" | "where" | "only" | "sauces" | "payment" | "change" | "name" | "choice" | "line" | "target" | "pair"
/** Only what the customer chose. Prices, fees and totals are worked out again every time. */
export type LiveCart = {
  lines: LiveLine[]; type?: "Delivery" | "Pickup"; address?: LiveAddress; point?: Point
  /** The point is a location they sent. `sure` once they said to deliver there, whatever the address looks like. */
  pin?: "said" | "sure"
  /** The street found at that location, until they say it is theirs. Null when it is not. */
  near?: Pick<LiveAddress, "street" | "district" | "city"> | null
  method?: string; tender?: number | "exact"; name?: string; asked?: Asked
  /** Chosen by the team, when the map cannot tell or the point is in more than one. */
  area?: string
  /** They pay on delivery or pickup, and have not said how. */
  door?: true
  review?: { version: number; checks: Check[] }
  /** Items asked "sem molhos", until they say which. */
  sauces?: string[]
  /** What to take off a line, should they want only what they named. */
  only?: { line: string; remove: string[] }
  /** They asked what the delivery costs, and it depends on an address still to come. */
  fee?: true
  /** A correction that fits several items, until they say which. `lines` is what each title means. */
  pick?: { text: string } & Doubt
  /** The items spoken of last, for "mais um desse" and "o outro". */
  last?: string[]
  /** The address given before they chose to pick it up, should they change their mind again. Never leaves this order. */
  kept?: Pick<LiveCart, "address" | "point" | "pin" | "area">
  /** The other reading of the whole order, while they are asked which one is right, and the order both readings agreed on. */
  /** The items before the customer's last change, for whoever supervises. */
  was?: LiveLine[]
  /** The whole conversation could not be read again before the summary, so whoever approves it is told. */
  alone?: true
  /** The order as the model wrote it, and the items it goes with. Any other change of the items leaves it behind. */
  form?: { items: Reading2["items"]; of: string }
  pair?: { key: string; lines: LiveLine[]; /** Shown alone, with nothing to compare it to. */ guess?: true; /** Found by the server in the customer's words, for when nobody could read them again. */ own?: true }; seen?: string
  /** Chosen in the store and sent back from there: what it was, for any later reading of the conversation, and when. Settled as a pair they picked. */
  chosen?: { text: string; at: number }
  /** What the customer had written when the question was asked, so "a grande" makes sense. */
  before?: string
}
export const emptyCart = (): LiveCart => ({ lines: [] })
export const cartOf = (chat: Pick<WaChat, "cart">) => (chat.cart as LiveCart | null) ?? emptyCart()

export const dropPoint = (cart: LiveCart) => { delete cart.area; delete cart.point; delete cart.pin; delete cart.near }
export const dropPlace = (cart: LiveCart) => { delete cart.address; dropPoint(cart) }
/** Changing how it goes forgets nothing: the address comes back with the delivery. */
export function goesBy(cart: LiveCart, type: "Delivery" | "Pickup") {
  if (type === "Pickup") {
    const { address, point, pin, area } = cart
    if (cart.type !== "Pickup" && address?.street && address.number) cart.kept = { address, ...(point ? { point } : {}), ...(pin ? { pin } : {}), ...(area ? { area } : {}) }
    dropPlace(cart)
  } else if (cart.kept && !cart.address && !cart.point) { Object.assign(cart, cart.kept); delete cart.kept }
  cart.type = type
}
/** Which location a button is about. */
export const pinKey = ({ point }: LiveCart) => point ? point.lat.toFixed(6) + "," + point.lng.toFixed(6) : ""
export const nearAddress = (cart: LiveCart, number = ""): LiveAddress | undefined => cart.near ? { ...cart.near, number, complement: "", reference: "" } : undefined
/** Questions about where to deliver. Once one is asked, the next comes before the items. */
export const placeAsks = new Set<Asked | undefined>(["address", "number", "district", "pin", "near", "where"])

/** `hand`: only a person can go on. */
export type Answer = { body: string; hand?: string; asked?: Asked; choices?: Choice[] }
const unitsLimit = 60

export async function sale(tx: Tx) {
  const menu = await stockMenu(tx), products = sellable(menu.items)
  return { menu, products, categories: [...new Set(products.map(p => p.category))] }
}
export type Sale = Awaited<ReturnType<typeof sale>>

const plain = (text: string) => normalize(text).replace(/[^a-z0-9]+/g, " ").trim()
/** Whether the customer really wrote it. The model may not add a street, a name or a note of its own. */
function wrote(text: string, part: string | null | undefined): part is string {
  const words = plain(part ?? "")
  return !!words && (" " + plain(text) + " ").includes(" " + words + " ")
}
/** Whether these words may ask for one more of a product: a quantity, "mais", "outro", or its name. */
function asksFor(text: string, name: string) {
  const said = plain(text).split(" "), named = new Set(plain(name).split(" ").filter(w => w.length > 2))
  return said.some(w => named.has(w) || /^(\d+x?|x\d+|um|uma|uns|umas|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|duzia|par|mais|outr[ao]s?|tambem|tb|tbm|igual|iguais|mesm[ao]s?|repete|dobra|metade)$/.test(w))
}
const tidy = (text: string, size: number) => text.replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, size)
/** Things that cost money or safety are never a note to the kitchen. */
const notNote = /\b(extra|adicion\w*|acrescent\w*|mais|dobr\w*|com|sem|tira\w*|troc\w*|alerg\w*|gratis|brinde|desconto)\b/

/** "Calabresa" is not "Calabresa com alho": the shorter name wins when the rest of the longer one was never written. */
function asWritten<T extends { label: string }>(option: T, options: T[], text: string): T {
  const words = (label: string) => plain(label).split(" "), said = new Set(words(text)), has = (label: string) => words(label).every(w => said.has(w))
  if (has(option.label)) return option
  const own = new Set(words(option.label)), shorter = options.filter(o => o !== option && has(o.label) && words(o.label).every(w => own.has(w)))
  return shorter.length === 1 ? shorter[0] : option
}

const recent_ = (heard: string, text: string) => heard.replace(text, "").slice(-160)
/** "Dois x-burguer com ovo" is one egg in each, whatever the form multiplied. */
const each = (product: MenuItem, label: string, quantity: number, text: string) => quantity > 1 && product.removable.some(n => wordsOf(n)[0] === wordsOf(label)[0]) && /\b(dobr\w+|duas vezes)\b/.test(flat(text)) ? 1 : quantity > 1 && !spoken(product.name, label, text).count && !/\b(dobr\w+|dupl[oa]|duas vezes)\b/.test(flat(text)) ? 1 : quantity

/** The words of the message that nothing on the menu, no courtesy and no rule answers for. What the form made of one of them is asked about, never dropped. */
const unread = (product: MenuItem, products: MenuItem[], own: string) => { const known = [...product.removable, ...product.extras.map(e => e.label), ...product.groups.flatMap(g => [g.label, ...g.options.map(o => o.label)]), ...products.flatMap(p => [p.name, p.category])].flatMap(wordsOf); return wordsOf(own).filter((w, i, all) => w.length > 2 && !courtesy.has(w) && !/^(um|uma|uns|dois|duas|tres|por|sem|com|cada|dos|das|nos|nas|mais|ele|ela|meu|minha)$/.test(w) && /^(com|mais|e|coloca|bota|poe|adiciona|sem|tira)$/.test(all[i - 1] ?? "") && !known.some(k => like(w, k)) && !/^(tudo|nada|extra|adicional|molhos?|vinagrete|quero|manda|complet[oa]|normal|outr[oa]s?|retir\w*|entreg\w*)$/.test(w)) }

/** Said of an add-on that ran out. One the recipe has is told in the summary, as any ingredient left out. */
const ranOut = (product: MenuItem, extras: MenuItem["extras"]) => extras.filter(e => !product.removable.some(n => flat(n) === flat(e.label))).map(e => words.addonOut(e.label, product.name, product.extras.filter(x => !x.stockOut).map(x => x.label)))
/** Takes add-ons that ran out since they were noted off the order, and says so. Otherwise the order could neither go on nor be put right. */
export async function dropOut(tx: Tx, cart: LiveCart): Promise<string | undefined> {
  if (!cart.lines.some(l => Object.keys(l.changes).some(k => k.startsWith("+")))) return
  const { products } = await sale(tx), said = new Set<string>()
  for (const line of cart.lines) {
    const product = products.find(p => p.id === line.productId), gone = product?.extras.filter(e => e.stockOut && line.changes["+" + e.label]) ?? []
    for (const extra of gone) delete line.changes["+" + extra.label]
    for (const text of gone.length ? ranOut(product!, gone) : []) said.add(text)
  }
  return said.size ? [...said].join("\n") : undefined
}
/** `kept` is what the line already had, and `leads` gets what the customer should know. */
function describe(edit: Decision["edits"][number], product: MenuItem, text: string, kept: Record<string, string>, leads: string[], /** All they wrote lately, and the add-ons of the same product in the order. */ heard: string, has: Set<string>, /** The words about this item alone, when they can be told apart. */ own: string, products: MenuItem[], /** Their answer to the question just asked, which settles what the first words left open. */ latest = "", /** What the form had and the words do not bear out. It is asked, never dropped. */ unsure: Detail[] = []): LiveLine | Answer {
  const changes: Record<string, string> = {}, units = new Map<string, number>()
  const removable = new Set([...product.removable, ...[...product.groups.flatMap(g => g.options), ...product.extras].flatMap(o => o.parts.filter(p => p.removable).map(p => p.name))])
  // "Sem esse bacon extra" gives back the extra, and not the bacon that comes.
  for (const name of plainlyOff(product, own)) if (!kept["+" + name] || edit.without.includes(name)) changes["-" + name] = "remove"
  let impossible = false
  for (const name of edit.without) {
    // "Molho" itself, already taken off above.
    if (/^(molho|vinagrete)( cru)?$/i.test(name.trim()) && !removable.has(name) && relishOff(product, "sem molho").length) { for (const one of relishOff(product, "sem molho")) changes["-" + one] = "remove"; continue }
    // Nobody asked to leave anything out.
    if (!kept["-" + name] && !refused(name, own || heard) && (!takesOff(heard) || (removable.has(name) && product.removable.includes(name) && !leftOut(product, products, name, own || heard)))) {
      const said = wordsOf(own || text), at = said.findIndex(w => like(w, wordsOf(name)[0]))
      if (at > 0 && removable.has(name) && !/^(com|mais|extra|adicional)$/.test(said[at - 1]) && !wordsOf(product.name).includes(said[at])) unsure.push({ kind: "ingredient", label: name })
      continue
    }
    // "Tira a carne de picanha" is a choice of the burger, changed below.
    if (!removable.has(name) && product.groups.some(g => counted(g) && asksOption(g, name).length && asksOption(g, takenOff(own || heard).join(" ")).length)) continue
    // The model lists the ham of a burger that has none. Only what the customer named is a request nobody can honour.
    if (!removable.has(name) && !takenOff(own || heard).some(w => w.length > 2 && wordsOf(name).some(n => like(w, n)))) continue
    // It never has it, so there is nothing to take off and nothing to ask.
    if (!removable.has(name) && product.removable.length && products.some(p => p.removable.includes(name)) && !product.parts.some(p => flat(p.name) === flat(name))) { leads.push(words.never(product.name, name)); continue }
    if (!removable.has(name)) { impossible = true; continue }
    // What comes with a flavour goes only by its name, or by what such words mean. The form has listed the whole recipe.
    if (!product.removable.includes(name) && !kept["-" + name] && !wordsOf(own || text).some(w => like(w, wordsOf(name)[0])) && !/\b(salada|verdura|legume|nada|so|somente|apenas|pur[oa]|molhos?|queijos?|carnes?)\w*\b/.test(flat(own || text))) continue
    // "Sem o verdinho" is the form's word alone for what it is.
    if (own && !kept["-" + name] && product.removable.includes(name) && !refused(name, own) && !namedOut(product, name, own)) { unsure.push({ kind: "ingredient", label: name }); continue }
    changes["-" + name] = "remove"
  }
  const optionOut = (group: MenuItem["groups"][number], label: string): Answer => ({ body: group.halves ? words.optionOut(label, product.name, group.label, group.options.filter(o => !o.stockOut).map(o => o.label)) : words.refusedItem(`${label} está em falta hoje.`), asked: "choice" })
  // A flavour they want and that ran out, whatever the form made of it. Their latest answer counts, and not what it answers. "Mussarela com calabresa" is an add-on.
  const plusOut = own ? addedIn(product, own, true) : []
  for (const group of product.groups.filter(g => g.halves)) {
    const named = flavoursIn(group, latest || own), gone = named.filter(o => o.stockOut)
    if (gone.length && !(named.length > gone.length && gone.every(o => plusOut.some(e => flat(e.label) === flat(o.label))))) return optionOut(group, gone[0].label)
  }
  for (const pick of edit.choices) {
    const group = product.groups[pick.group - 1], picked = group?.options[pick.option - 1]
    // A wrong index must not replace the one whole flavour written with the pizza size.
    const named = group?.halves && pick.half === "both" && own ? byChoice([product], plain(own).replace(/ sem (refri|refrigerante)$/, "")) : null
    const phrase = " " + flat(own || text) + " "
    const written = group && !group.halves && (group.max ?? 1) === 1
      ? group.options.filter(o => phrase.includes(" " + flat(o.label) + " ")).filter((o, _, all) =>
        !all.some(other => other !== o && (" " + flat(other.label) + " ").includes(" " + flat(o.label) + " "))) : []
    const told_ = " " + flat(text + " " + recent_(heard, text)) + " ", asked__ = group?.halves && pick.half === "both" && picked && !told_.includes(" " + flat(picked.label) + " ") ? group.options.filter(o => told_.includes(" " + flat(o.label) + " ")).filter((o, _, all) => !all.some(x => x !== o && flat(x.label).includes(flat(o.label)))) : []
    // "Quero uma dessa", of the calabresa they asked the price of, and the form points at the one beside it.
    const option = written.length === 1 ? written[0] : asked__.length === 1 ? asked__[0] : named && named.group === pick.group ? group.options[named.option - 1] : picked && asWritten(picked, group.options, text)
    // Sometimes the model invents a group for a plain item. Ignore it only when the item is all that was named.
    if (!group && !product.groups.length && plain(own).replace(/^(um|uma|1) /, "").replace(/ (para |pra )?retirar( no)?$/, "") === plain(product.name)) continue
    if (!option) return { body: words.items, asked: "items" }
    if (option.stockOut) return optionOut(group, option.label)
    // "Uma lata de fanta" is not yet the orange one.
    if (!group.halves && (group.max ?? 1) === 1 && !group.defaultLabel && written.length !== 1) {
      const about = wordsOf(own || text), first = wordsOf(option.label)[0], kin = group.options.filter(o => !o.stockOut && wordsOf(o.label)[0] === first), tells = wordsOf(option.label).filter(w => !kin.every(o => wordsOf(o.label).includes(w)))
      const told = tells.length ? tells.some(w => about.some(s => s === w || (w.length > 3 && like(s, w)) || (/^\d+$/.test(w) && s.startsWith(w)))) : !/\d/.test(option.label) || /\d ?l\b|litro/.test(flat(own || text))
      // Left open, and it stays in the order until they say which.
      if (kin.length > 1 && about.some(w => like(w, first)) && !told && !kept[group.label]) continue
    }
    if (group.halves) for (const key of pick.half === "both" ? halfKeys : [halfKeys[pick.half === "first" ? 0 : 1]]) {
      // Three flavours in two halves, or the same half twice.
      if (changes[key] && changes[key] !== option.label) return { body: words.choose(product.name, group.label + " de cada metade", group.options.filter(o => !o.stockOut).map(o => o.label)), asked: "choice" }
      changes[key] = option.label
    }
    else if ((group.max ?? 1) > 1) {
      // Read from the words below, whatever the form says.
      if (counted(group)) continue
      units.set("#" + option.id, (units.get("#" + option.id) ?? 0) + pick.quantity)
      changes["#" + option.id] = String(units.get("#" + option.id))
    } else {
      if (changes[group.label] && changes[group.label] !== option.label) return { body: words.choose(product.name, group.label, group.options.filter(o => !o.stockOut).map(o => o.label)), asked: "choice" }
      changes[group.label] = option.label
    }
  }
  if (impossible && !fixedIngredients(product, changes, own).length) return { body: words.without(product.name, [...removable]), asked: "choice" }
  for (const group of product.groups.filter(counted)) {
    // Without knowing which words are about this item, the form tells which, and the words that it was asked for at all.
    const picks = edit.choices.flatMap(c => product.groups[c.group - 1] === group ? group.options[c.option - 1] ?? [] : []), known = own ? null : picks.filter(o => asksOption(group, text).includes(o))
    const answer = latest && asksOption(group, latest).length ? latest : own, less = answer ? choicesOff(product, kept, answer).find(o => o.group === group.label && o.swap && !/^sem /i.test(o.option)) : undefined, left = less && without(kept, less)
    const counts = left ? Object.fromEntries(group.options.flatMap(o => left["#" + o.id] ? [[o.id!, Number(left["#" + o.id])]] : [])) : answer ? countedIn(product, group, answer) : known!.length === 1 ? { [known![0].id!]: group.min ?? 1 } : null
    // A drink nobody has to choose is never a question.
    if (counts === "ask" && group.min === 0) continue
    if (counts === "ask") return { body: words.choose(product.name, group.label, group.options.filter(o => !o.stockOut).map(o => o.label)), asked: "choice" }
    // "Pode ser de carne mesmo": the words speak of the meat, and only the form says of which.
    const before = group.options.filter(o => kept["#" + o.id]), now = counts || !before.length || !wordsOf(latest || text).some(w => [wordsOf(group.label)[0], wordsOf(group.defaultLabel ?? "")[0]].some(n => n && like(w, n))) ? null
      : Object.fromEntries(edit.choices.flatMap(c => product.groups[c.group - 1] === group && group.options[c.option - 1] ? [[group.options[c.option - 1].id!, c.quantity] as const] : []))
    if (now && Object.keys(now).length === 1) now[Object.keys(now)[0]] = Math.max(group.min ?? 1, Object.values(now)[0])
    for (const [id, n] of Object.entries(counts ?? now ?? {})) {
      const option = group.options.find(o => o.id === id)!
      if (option.stockOut) return { body: words.refusedItem(`${option.label} está em falta hoje.`), asked: "choice" }
      changes["#" + id] = String(n)
    }
  }
  const dropped = choicesOff(product, changes, own)
  for (const off of dropped) { const next = without(changes, off); for (const key of Object.keys(changes)) delete changes[key]; Object.assign(changes, next) }
  // Whoever takes something off is never offered things to add.
  const addons = (about = "") => ({ body: takesOff(about) ? words.without(product.name, removals(product, changes)) : words.addon(product.name, product.extras.filter(e => !e.stockOut).map(e => e.label)), asked: "choice" as const })
  // A single explicit "cheddar extra" on this line outranks a mismatched model index.
  const requested = " " + plain(own).split(/\b(?:sem|menos|tir\w*|retir\w*|nao|remov\w*)\b/, 1)[0].trim() + " "
  const explicit = !usesHalves(product) && /\b(extra|adicional)\b/.test(requested) && edit.extras.length <= 1
    ? product.extras.filter(e => requested.includes(" " + plain(e.label) + " extra ") || requested.includes(" adicional de " + plain(e.label) + " ")) : []
  const extras = explicit.length === 1 ? [{ extra: product.extras.indexOf(explicit[0]) + 1, quantity: edit.extras[0]?.quantity ?? 1, half: "both" as const }] : edit.extras
  // The form points at the ham where the words say egg. When they name only one thing to add, it is that.
  const plusSaid = own ? addedIn(product, own).filter(e => !extras.some(x => product.extras[x.extra - 1] === e)) : []
  // Asked for and out today: told, and the item goes on without it. The form may have left it out by itself.
  if (own) leads.push(...ranOut(product, plusOut))
  for (const pick of extras) {
    const pointed = product.extras[pick.extra - 1], extra = pointed && plusSaid.length === 1 && !kept["+" + pointed.label] && !mentioned(product, pointed.label, own) ? plusSaid[0] : pointed
    // Never on the bill without a word of the customer about it.
    if (extra && !kept["+" + extra.label] && !has.has("+" + extra.label) && !mentioned(product, extra.label, heard)) {
      if (!extra.stockOut && edit.extras.length === 1 && unread(product, products, own).length === 1) unsure.push({ kind: "extra", label: extra.label, count: 1, whole: usesHalves(product) })
      continue
    }
    // A position that is not on the list, and nothing in the words to go by.
    if (!extra && !plusSaid.length) continue
    if (extra?.stockOut) { leads.push(...ranOut(product, [extra])); continue }
    if (!extra || changes["+" + extra.label]) return addons()
    // One more of what the recipe has is charged only when asked for. What was accepted before stays.
    const { paid, own: has_ } = kept["+" + extra.label] ? { paid: pick.quantity, own: 0 } : paidExtra(product, extra, changes, text, each(product, extra.label, pick.quantity, own || text), pick.half)
    if (!paid) { leads.push(words.included(product.name, extra.label)); continue }
    if (has_ && paid < pick.quantity) leads.push(words.topped(product.name, extra.label, has_, paid))
    changes["+" + extra.label] = usesHalves(product) ? pick.half === "both" ? "inteira" : halfKeys[pick.half === "first" ? 0 : 1] : String(paid)
  }
  // A short, literal preparation request for an included ingredient can survive an omitted model note.
  const emphasis = /\bcapricha(?:r)? n[ao] ([\p{L}]+)(?: por favor)?[.! ]*$/iu.exec(text)
  const literal = emphasis && plain(own).includes(plain(emphasis[0])) && product.removable.some(n => plain(n).split(" ")[0] === plain(emphasis[1]) && !changes["-" + n]) ? emphasis[0] : null
  const requestedNote = edit.note ?? literal
  const note = requestedNote && wrote(text, requestedNote) && !notNote.test(normalize(requestedNote)) && !product.extras.some(e => plain(requestedNote).includes(plain(e.label))) ? tidy(requestedNote, 100) : undefined
  // A request the customer made and nobody would see is worse than a question.
  const settled = !!edit.note && dropped.length > 0 && takenOff(edit.note).every(w => w.length < 3 || dropped.some(d => d.words.includes(w)))
  // The words of a list, such as "só carne e queijo", are dealt with where the list is read.
  if (edit.note && !note && !settled && !accounted(product, edit.note)) return addons(edit.note)
  return { id: randomUUID(), productId: product.id, name: product.name, quantity: edit.quantity ?? 1, changes, ...(note ? { notes: note } : {}) }
}

/** One bottle may appear both as a pizza option and as a standalone item in the same model answer.
 * Keep the standalone bottle only when both recipes identify the same single unit and the customer asked for one. */
function singleDrink(lines: LiveLine[], products: MenuItem[], text: string) {
  const said = plain(text).split(" ")
  if (said.some(w => /^(mais|outr[oa]|tambem|dois|duas|refri\w*|bebidas?)$/.test(w))) return
  for (const [i, line] of lines.entries()) {
    const other = lines[1 - i], pizza = products.find(p => p.id === line.productId), drink = products.find(p => p.id === other.productId)
    if (!pizza || !usesHalves(pizza) || !drink || drink.parts.length || drink.groups.length !== 1 || line.quantity !== 1 || other.quantity !== 1) continue
    const group = drink.groups[0], selected = group.options.find(o => o.label === other.changes[group.label])
    if (selected?.parts.length !== 1) continue
    const bottle = selected.parts[0], word = plain(bottle.name).split(" ")[0], at = said.indexOf(word)
    if (!bottle.ingredientId || bottle.amount !== 1 || bottle.unit !== "un" || at < 1 || said.lastIndexOf(word) !== at || !["um", "uma", "1"].includes(said[at - 1])) continue
    for (const g of pizza.groups) {
      const choice = g.options.find(o => o.label === line.changes[g.label])
      if (!g.halves && choice?.parts.length === 1 && choice.parts[0].ingredientId === bottle.ingredientId && choice.parts[0].amount === 1 && g.options.some(o => o.label === g.defaultLabel && !o.parts.length && (o.prices?.WhatsApp ?? o.price) === 0))
        line.changes[g.label] = g.defaultLabel!
    }
  }
}

/** Turns "50", "R$ 50,00" or "uma de 50" into cents. */
export function tenderOf(text: string): number | "exact" | null {
  if (/\b(exato|certinho|sem troco|nao precisa( de troco)?|trocado)\b/.test(normalize(text))) return "exact"
  const found = text.match(/\d{1,4}(?:[.,]\d{1,2})?(?![\d.,]*\d)/g)
  return found?.length === 1 ? cents(found[0]) : null
}

/**
 * Applies what the model understood, checking each part against the menu and the customer's own words. Everything is
 * applied or nothing: an answer means the cart stays as it was, apart from what does not depend on the question.
 */
export function applyDecision(cart: LiveCart, d: Decision, written_: string, { products, menu }: Sale, methods: Pick<PayOption, "id" | "name" | "category" | "ahead">[], /** What the customer wrote a moment ago, already read. */ recent = ""): { cart: LiveCart; answer?: Answer; /** To be told with the next question. */ lead?: string } {
  const next: LiveCart = { ...cart, lines: [...cart.lines] }, pointed = unpointed(cart, written_), beside = asides(plainEdge(unsaidAgain(pronoun(retracted(cart, pointed), products)))), text = beside.text
  d = { ...d, edits: d.edits.flatMap(e => oneOfEach(e, products, text)) }
  delete next.asked
  delete next.pick
  delete next.only
  delete next.sauces
  delete next.form
  const later: Answer[] = [], leads: string[] = []
  const removed = new Set<string>()
  const which = (names: string[]): Answer => ({ body: words.which(names), asked: "choice", choices: taps.say(names) })
  /** "Uma pizza" without a size names several products. Asking which is better than asking for everything again. */
  const unsure = (): Answer => {
    const named = namedIn(text, products)
    const pizzas = /\bpizzas?\b/.test(plain(text)) ? named.filter(p => p.groups.some(g => g.halves)) : []
    const names = [...new Set((pizzas.length ? pizzas : named).map(p => p.name))]
    if (names.length === 1 && !cart.lines.some(l => l.name === names[0]) && !next.lines.some(l => l.name === names[0])) return { body: words.thisOne(names[0]), asked: "choice", choices: taps.say(names) }
    return names.length > 1 && names.length <= 8 ? which(names) : { body: words.items, asked: "items" }
  }
  // A flavour alone does not pick a size, even when the model supplied one.
  if (!cart.lines.length && !cart.before && d.intent === "order" && ((d.edits.length === 1 && d.edits[0].op === "add") || (!d.edits.length && d.doubt?.about === "missing"))) {
    const request = plain(text).replace(/^(quero |queria )?(uma |1 )?pizza (doce )?(de )?/, "")
    if (request !== plain(text)) {
      const sizes = products.filter(p => p.groups.some(g => g.halves && g.options.some(o => plain(o.label) === request)))
      if (sizes.length > 1) return { cart: next, answer: which(sizes.map(p => p.name)) }
    }
  }
  // The same thing twice, when it was asked for once, is one. And no fries for the straw potato of a sandwich.
  const once = askedTimes(text) === 1 && !timesNamed(text, d.edits, products) && new Set(d.edits.filter(e => e.op === "add").map(e => e.product)).size === 1, straw = !friesNamed(text) && d.edits.some(e => { const p = e.op === "add" && e.product !== null ? products[e.product - 1] : undefined; return !!p && !!listed(p, parts(text, 1)![0])?.keep.includes("Batata palha") }), alike = new Set<string>()
  // "2 guaravitas" that came back as Guaraviton. The one written out in full is the one they want.
  // "X-tudo com hambúrguer de picanha" does not name the Hambúrguer.
  const written = namedIn(text, products).filter((p, _, all) => !all.some(q => q !== p && q.groups.some(g => counted(g) && g.defaultLabel === p.name)) || new RegExp("\\b(e|um|uma|dois|duas|tres|\\d+) " + flat(p.name) + "(es|s)?\\b(?! de| com)").test(flat(text).replace(new RegExp("\\bcom (um|uma|dois|duas|\\d+) ", "g"), "com "))), chosen_ = d.edits.filter(e => e.op === "add" && e.product !== null).map(e => products[e.product! - 1]), unmet = written.filter(p => !chosen_.includes(p)), strange = chosen_.filter(p => p && !written.includes(p) && unmet.some(u => u.category === p.category && !u.groups.length && !p.groups.length))
  const swap = unmet.length === 1 && strange.length === 1 ? { from: products.indexOf(strange[0]) + 1, to: products.indexOf(unmet[0]) + 1 } : null
  // Nothing at all, for "2 de salsicha completos".
  const guess = !d.edits.length && !cart.lines.length && d.doubt && ["missing", "product"].includes(d.doubt.about) ? byChoice(products, text) : null
  // "Pode ser lata", after being asked which: the product is settled, though the form still calls it a doubt.
  const latest = cart.before && written_.startsWith(cart.before) ? written_.slice(cart.before.length) : "", settled = !guess && latest && !d.edits.length && d.doubt?.about === "product" && d.doubt.products.length === 1 ? products[d.doubt.products[0] - 1] : undefined
  const chosenNow = settled && namedIn(latest, products).includes(settled) ? settled : undefined
  // A known synonym such as "parmesão" may not appear literally in the model's menu.
  const moreMeat = ["addon", "missing"].includes(d.doubt?.about ?? "") && written.length === 1 && written[0].groups.some(g => { const n = counted(g) ? countedIn(written[0], g, text) : null; return !!n && n !== "ask" })
  const single = !d.edits.length && !cart.lines.length && d.intent === "order" && (moreMeat || ["removal", "line", "addon"].includes(d.doubt?.about ?? "")) && written.length === 1 && (askedTimes(text) === 1 || wordsOf(text).filter(w => /^(um|uma|dois|duas|tres|\d+)$/.test(w)).length === 1)
    && written[0].groups.every(g => counted(g)) && plain(text).includes(plain(written[0].name)) && (whichSauces(written[0], {}, text) || (!unknownOff(written[0], products, text) && plainlyOff(written[0], text).length) || moreMeat)
    && (moreMeat || !/\b(mais|extra|com|[2-9]|[0-9]{2,}|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\b/.test(plain(text)))
  // "Pizza média de frango com catupiry sem molho" says it all, though the form only had a doubt about the pizza.
  const pie = !d.edits.length && !cart.lines.length && !guess && d.doubt?.about === "product" && new Set(d.doubt.products).size === 1 ? pizzaOf(products, d.doubt.products[0], text) : null
  const given_: Decision["edits"] = single ? [{ op: "add", line: null, product: products.indexOf(written[0]) + 1, quantity: 1, without: [], choices: [], extras: [], note: null }]
    : chosenNow ? [{ op: "add", line: null, product: products.indexOf(chosenNow) + 1, quantity: countSaid(cart.before!), without: [], extras: [], note: null,
      choices: chosenNow.groups.flatMap((g, i) => { const named = g.halves || (g.max ?? 1) > 1 ? [] : g.options.filter(o => !o.stockOut && [flat(o.label), flat(o.label) + "s"].some(label => (" " + flat(text) + " ").includes(" " + label + " "))); return named.length === 1 ? [{ group: i + 1, option: g.options.indexOf(named[0]) + 1, quantity: 1, half: "both" as const }] : [] }) }]
    : pie ? [pie]
    : guess ? [{ op: "add", line: null, product: products.indexOf(guess.product) + 1, quantity: guess.quantity, without: [], choices: [{ group: guess.group, option: guess.option, quantity: 1, half: "both" }], extras: [], note: null }]
    : d.edits.map(e => {
      // "Uma pizza gigante de mussarela", and the form left the flavour out.
      const bare = e.op === "add" && e.product !== null && products[e.product - 1]?.groups.some((g, i) => g.halves && !e.choices.some(c => c.group === i + 1)) ? pizzaOf(products, e.product, text) : null
      return bare && d.edits.filter(x => x.op === "add" && x.product !== null && products[x.product - 1]?.groups.some(g => g.halves)).length === 1 ? { ...e, choices: [...e.choices, ...bare.choices] } : e
    }).map(e => swap && e.op === "add" && e.product === swap.from ? { ...e, product: swap.to, without: [], choices: [], extras: [] } : e)
  // "Um del valle", which the form left out or only had a doubt about.
  const asked_ = d.intent === "order" && !cart.before ? askedOnes(text) : [], missed = given_.some(e => e.op !== "add") || given_.filter(e => e.op === "add" && e.product !== null).length >= asked_.length ? [] : asked_.flatMap(phrase => { const found = namedIn(phrase, products).some(p => given_.some(e => e.product === products.indexOf(p) + 1)) ? null : onlyChoice(products, phrase); const kept = found && cart.lines.some(l => l.productId === found.product.id && l.changes[found.product.groups[0].label] === found.product.groups[0].options[found.option - 1].label) && !new RegExp("\\b(?:mais|outr[oa]s?) (?:e )?" + phrase).test(flat(text)); return found && !kept && !given_.some(e => e.product === products.indexOf(found.product) + 1) ? [{ ...found, phrase }] : [] })
  const given: Decision["edits"] = [...given_, ...missed.map(m => ({ op: "add" as const, line: null, product: products.indexOf(m.product) + 1, quantity: m.quantity, without: [], choices: [{ group: m.group, option: m.option, quantity: 1, half: "both" as const }], extras: [], note: null }))]
  for (const [i, e] of given.entries()) given[i] = toppedNotHalved(e, products, text)
  // Kept as it came, for when the second reading says the same. A form in doubt says nothing on its own.
  const wrote_ = d.edits.length && !d.doubt ? d.edits.map(e => toppedNotHalved(e, products, text)) : []
  toExisting(cart, given, products, text)
  splitUnits(cart, given, products, text)
  eachItsOwn(cart, given, products, text)
  const corrected = /\b(?:digo|quer dizer|ops|alias|corrigindo)\b/.test(flat(text)) && given.length === 2 && given.every(e => e.op === "add" && e.product === given[0].product) && JSON.stringify([given[0].without, given[0].extras]) === JSON.stringify([given[1].without, given[1].extras])
  // "Um x-burguer, digo, três" is three, and not four.
  if (corrected) { given.shift(); wrote_.shift() }
  const items = wrote_.length ? literal(cart.lines, wrote_, products) : null
  if (items) next.form = { items, of: "" }
  const all = given.filter(e => e.op === "add"), extra = all.length > 2 && new Set(all.map(e => e.product)).size === 1 && !sharedAmong(text, all.length) && sharedAmong(text, all.length - 1) ? all.find(e => !e.without.length) ?? all[0] : undefined
  const edits = given.filter(e => {
    if (e === extra) return false
    if (e.op !== "add" || e.product === null) return true
    if (straw && /^batata\b/i.test(products[e.product - 1]?.name ?? "")) return false
    const key = JSON.stringify([e.product, e.quantity, [...e.without].sort(), e.extras, e.choices.filter(c => { const g = products[e.product! - 1]?.groups[c.group - 1]; return !g || !counted(g) || g.options[c.option - 1]?.label !== g.defaultLabel })]), again = alike.has(key)
    alike.add(key)
    return !(again && once)
  })
  const adds = edits.filter(e => e.op === "add" && e.product !== null), spoke = ofThePair(shareTail(sentBack(aligned(parts(text, adds.length) ?? partsByName(text, adds.map(e => products[e.product! - 1])), adds, products), adds, products), adds, products, text), adds, products, text), spokeWhole = beside.said.length ? parts(written_, adds.length) : null, heard = recent + "\n" + text
  // "Faz um desse", of the picanha they have just asked the price of: the form says which, and so did they.
  if (adds.length === 1 && spoke && (/\bd?ess[ea]s?\b/.test(flat(text)) || onlyCounts(text)) && !cart.lines.some(l => l.productId === products[adds[0].product! - 1]?.id)) for (const c of adds[0].choices) {
    const group = products[adds[0].product! - 1]?.groups[c.group - 1], option = group?.options[c.option - 1]
    if (group && option && counted(group) && option.label !== group.defaultLabel && asksOption(group, recent).includes(option) && !asksOption(group, text).length) spoke[0] += " de " + flat(option.label).split(" ").at(-1)
  }
  const spokenOf: string[] = [], verify = new Map<string, string>(), doubted: (Detail & { line: string })[] = [], substitutions = new Set<MenuItem>(), read_: { edit: Decision["edits"][number]; line: string; own: string; listed: boolean }[] = []
  for (const one of edits) {
    let edit = one
    const old = edit.line === null ? undefined : cart.lines[edit.line - 1]
    // Fries nobody spoke of, where a guaraná was asked for. The item their words name takes its place, or is asked about.
    if (edit.op === "add" && edit.product !== null) {
      const meant = instead(edit, spoke?.[adds.indexOf(one)] ?? "", products, cart, text, recent)
      if (Array.isArray(meant)) { later.push(which(meant)); continue }
      if (meant) edit = meant
    }
    if (edit.note && beside.said.some(s => flat(edit.note!).includes(flat(s)) || flat(s).includes(flat(edit.note!)))) edit = { ...edit, note: null }
    if (edit.op !== "add" && !old) { later.push({ body: words.line, asked: "line" }); continue }
    if (edit.op === "remove") { removed.add(old!.id); continue }
    const named = edit.product === null ? undefined : products[edit.product - 1]
    // An empty row beside a doubt is that doubt.
    if (!named && d.doubt && ["product", "missing"].includes(d.doubt.about) && d.edits.some(e => e.product !== null)) continue
    if (!named || edit.quantity === null) { later.push(named ? { body: words.quantity, asked: "items" } : unsure()); continue }
    let product = named
    // Heard again from the conversation, not asked for again.
    if (edit.op === "add" && cart.lines.some(l => l.productId === named.id) && !d.edits.some(e => e.op === "set") && !asksFor(text, named.name)) continue
    const better = edit.op === "add" && spoke ? alreadyWith(product, products, spoke[adds.indexOf(one)]) : null
    if (better) { substitutions.add(product); leads.push(words.already(better.product.name, better.with)); edit = { ...edit, product: products.indexOf(better.product) + 1, extras: [] }; product = better.product }
    const own = edit.op === "add" ? spoke?.[adds.indexOf(one)] ?? "" : d.edits.length === 1 && edits.length === 1 ? text : "", unborne: Detail[] = []
    const line = describe(edit, product, text, old?.productId === product.id ? old.changes : {}, leads, heard, new Set(cart.lines.filter(l => l.productId === product.id).flatMap(l => Object.keys(l.changes))), own, products, latest, unborne)
    if ("body" in line) { later.push(line); continue }
    doubted.push(...unborne.map(u => ({ ...u, line: old?.id ?? line.id })))
    // Answering a question, the form tells again what is already in the order.
    if (edit.op === "add" && cart.before) {
      const keys = (l: LiveLine) => JSON.stringify(Object.keys(l.changes).filter(k => !k.startsWith("#") || !product.groups.some(g => g.options.some(o => "#" + o.id === k && o.label === g.defaultLabel))).sort())
      if (cart.lines.some(l => l.productId === line.productId && l.quantity === line.quantity && keys(l) === keys(line)) && !asksFor(latest || text.slice(cart.before.length), product.name)) continue
    }
    // "Mais um igual a esse" is the one before it, with whatever they say now on top.
    // "Igual, mas sem esse extra" does not name what stays out, and only the form says what it is.
    const twin = edit.op === "add" && adds.length === 1 && !/\b(?:sem|menos|tira(?:ndo|r)?) (?:\w+ )?(?:ess[ea]s?|isso|extras?|adiciona(?:l|is)|acrescimos?)\b/.test(flat(text)) && /\b(igual|iguais|mesm[oa]s?|dess[ea]s?)\b/.test(flat(text)) && !/\b(complet[oa]s?|normal|normais|com tudo)\b/.test(flat(text)) ? cart.lines.filter(l => l.productId === product.id).at(-1) : undefined
    if (twin) line.changes = { ...Object.fromEntries(Object.entries(twin.changes).filter(([k]) => !(k.startsWith("#") && product.groups.some(g => g.options.some(o => "#" + o.id === k) && g.options.some(o => line.changes["#" + o.id])))).filter(([k]) => !/^[-+]/.test(k) || !wordsOf(text).some(w => like(w, wordsOf(k.slice(1))[0])))), ...line.changes }
    if (old && edit.op === "set") keepChanges(old, line, product, pointed)
    const apart = beside.said.filter(s => inRecipe(product, s) && (edit.op !== "add" || !spokeWhole || adds.length === 1 || spokeWhole[adds.indexOf(one)]?.includes(flat(s))))
    if (apart.length) line.notes = [line.notes, ...apart].filter(Boolean).join(", ").slice(0, 100)
    const read = edit.op === "add" && spoke ? listed(product, spoke[adds.indexOf(one)]) : null
    // "Dois sem maionese e um com maionese": the last words tell it from the others, and are no list.
    const list = read && !read.sure && adds.length > 1 && product.removable.some(n => takenOff(text).some(w => like(w, wordsOf(n)[0])) && wordsOf(own).some(w => like(w, wordsOf(n)[0])) && !plainlyOff(product, own).includes(n)) ? null : read
    // "Chata com milho, tira por favor": what the form takes off is no list of what goes in.
    const against = !!list && edit.without.some(n => list.keep.includes(n) && !product.extras.some(e => e.label === n))
    if (against) { /* Taken off, or asked about, above. */ } else if (list?.sure) {
      for (const name of list.remove) line.changes["-" + name] = "remove"
      leads.push(words.only(product.name, list.keep.filter(name => !line.changes["-" + name])))
    } else if (list && !next.only) {
      next.only = { line: line.id, remove: list.remove }
      later.push({ body: words.onlyOrAll(product.name, list.keep), asked: "only", choices: taps.say([list.keep.length ? "Só com " + list.keep.map(k => k.toLowerCase()).join(" e ") : "Sem acompanhamento", "Completo"].map(t => t.slice(0, 60))) })
    }
    if (whichSauces(product, line.changes, (edit.op === "add" ? spoke?.[adds.indexOf(one)] : undefined) || text)) next.sauces = [...next.sauces ?? [], old?.id ?? line.id]
    // Repeating the same summary in other words is not asking for an additional unit.
    const previous = cart.lines[0]
    if (!old && !cart.asked && cart.lines.length === 1 && edits.length === 1 && previous.productId === line.productId
      && previous.quantity === line.quantity && previous.notes === line.notes && !/\b(mais|outr[oa]s?|tambem|adicion\w*|acrescent\w*|repete|dobr\w*)\b/.test(plain(text))) {
      const defaults = Object.fromEntries(product.groups.filter(g => g.defaultLabel).map(g => [g.label, g.defaultLabel]))
      const choices = (l: LiveLine) => JSON.stringify(Object.entries({ ...defaults, ...l.changes }).sort())
      if (choices(previous) === choices(line)) continue
    }
    spokenOf.push(old?.id ?? line.id)
    if (!better && !twin && edit === one) read_.push({ edit, line: old?.id ?? line.id, own, listed: !!list && !against })
    if (own) verify.set(old?.id ?? line.id, own)
    if (old) next.lines = next.lines.map(l => l.id === old.id ? { ...line, id: old.id } : l)
    else next.lines.push(line)
  }
  next.lines = next.lines.filter(l => !removed.has(l.id))
  if (spokenOf.length) next.last = spokenOf
  if (!cart.lines.length && next.lines.length === 2 && adds.length === 2) singleDrink(next.lines, products, text)
  // "Tira o refri" that came back as a doubt, or beside something else.
  const off = d.edits.some(e => e.op !== "remove") ? [] : next.lines.flatMap(l => { const product = products.find(p => p.id === l.productId), found = product ? choicesOff(product, l.changes, text).filter(stillThere(l.changes)) : []; return found.length ? [{ line: l, found }] : [] })
  if (off.length === 1) next.lines = next.lines.map(l => l === off[0].line ? { ...l, changes: off[0].found.reduce(without, l.changes) } : l)
  // "De picanha" that no line got, when the words cannot be told apart. Never the usual one in silence.
  if (adds.length > 1 && !spoke) for (const { product, group } of adds.flatMap(e => { const product = products[e.product! - 1]; return product ? product.groups.filter(counted).map(group => ({ product, group })) : [] })) {
    // The guaraná is an item of its own, and not the drink a pizza may have.
    const apart = (o: { label: string }) => next.lines.some(l => l.productId !== product.id && [l.name, ...Object.values(l.changes)].some(v => wordsOf(o.label).some(w => w.length > 3 && wordsOf(v).includes(w))))
    const missed = asksOption(group, text).filter(o => !apart(o) && !next.lines.some(l => l.changes["#" + o.id]) && !takenOff(text).some(w => wordsOf(o.label).some(n => n.length > 3 && like(w, n))))
    if (missed.length && !later.length && !/^sem /i.test(group.defaultLabel!)) later.push({ body: words.choose(product.name, group.label, group.options.filter(o => !o.stockOut).map(o => o.label)), asked: "choice" })
  }
  // The words may belong to any of the items. With only one they can mean, it is that one.
  const saucy = next.lines.flatMap(l => { const product = products.find(p => p.id === l.productId), names = product ? relishOff(product, text) : []; return names.length ? [{ line: l, product: product!, names }] : [] })
  if (saucy.length === 1 && !next.lines.some(l => products.some(p => p.id === l.productId && hasSauce(p)))) next.lines = next.lines.map(l => l === saucy[0].line ? { ...l, changes: { ...l.changes, ...Object.fromEntries(saucy[0].names.map(name => ["-" + name, "remove"])) } } : l)
  const relished = saucy.some(s => s.names.every(name => next.lines.find(l => l.id === s.line.id)?.changes["-" + name]) && !unknownOff(s.product, products, text))
  const pickup = !d.address && d.type !== "Delivery" && !/\b(nao|entreg\w*|delivery)\b/.test(plain(text))
    && /\bretirar( (ai|no|em|e|pagar|pago|pix|dinheiro|cartao|credito|debito))*$/.test(plain(text))
  // "Traz um x-bacon" and "desce um x-tudo" only order it. How it goes is asked, unless something says that it is to be brought.
  const brought = d.type !== "Delivery" || !!d.address || !/\b(traz|traga|desce|desca|manda|mande)\b/.test(plain(text)) || /\b(entreg\w*|delivery|casa|rua|r|av|avenida|travessa|bairro|endereco|aqui|trabalho|apto|apartamento|portao|moto|motoboy|receber|recebo)\b/.test(plain(text))
  // "Me entrega" and "retiro e pago aí", which the form left out.
  const goes = d.type || /\bnao\b|[?]/.test(text.toLowerCase().replace("ã", "a")) ? null : /\bme entreg(?:a|ue)\b|\b(?:manda|mande|entrega|traz)(?: a[ií])? (?:pra|para) (?:ca|aqui)\b/.test(plain(text)) ? "Delivery" as const : /\b(?:eu |que )?retiro (?:e|ai|no balcao|hoje|as|la)\b/.test(plain(text)) ? "Pickup" as const : null
  const type = (brought ? d.type : null) ?? (pickup ? "Pickup" : goes)
  if (type && type !== next.type) goesBy(next, type)
  const { address } = d
  if (address && next.type !== "Pickup") {
    const old = next.address
    // "No endereço que eu falei": from what they wrote before, as one piece. Never over an address or a location in use.
    const from = !old?.street && !next.pin && !wrote(text, address.street) && wrote(recent, address.street) ? recent + "\n" + text : text
    const said = (key: keyof typeof address, size: number) => wrote(from, address[key]) ? tidy(address[key], size) : undefined
    const street = said("street", 90)
    // "12, casa 2" under "É nessa rua?" says that it is. "Não, é outra, 12" does not.
    const before = street ? undefined : old ?? (cart.asked === "near" && !/\b(nao|outr[ao])\b/.test(normalize(text)) ? nearAddress(next) : undefined)
    const number = said("number", 12) ?? (/\b(s\/?n|sem numero)\b/.test(normalize(text)) ? "S/N" : undefined)
    if (street || before) {
      // Another street makes the old number, district and position wrong.
      next.address = { street: street ?? before!.street, number: number ?? before?.number ?? "", district: said("district", 60) ?? before?.district ?? "",
        complement: said("complement", 60) ?? before?.complement ?? "", reference: said("reference", 120) ?? before?.reference ?? "", city: before?.city ?? "" }
      delete next.area
      // A location sent before the address stays with it. Another street is another place.
      if (street && old?.street && bare(street) !== bare(old.street)) dropPoint(next)
      else if (!next.pin && (street || number || said("district", 60))) delete next.point
      // Giving an address is asking for a delivery.
      next.type ??= "Delivery"
      delete next.kept
    }
  }
  // Once they said that it is on delivery, "pix" is no longer in doubt.
  const open = cart.door && !/\b(agora|online|link)\b/.test(normalize(text)) ? methods.filter(m => !m.ahead) : methods
  const ways = whenUnsaid(text, open), chosen = d.payment === null ? undefined : methods[d.payment - 1]
  // "Dinheiro, troco 100" says it all. Written this plainly, it is never lost or asked again.
  const plainly = said(text, open)
  if (plainly) {
    next.method = plainly.method.id
    if (plainly.method.category !== "cash") delete next.tender
    else if (plainly.tender !== undefined) next.tender = plainly.tender
  }
  // "No pix" may be now or at the door, and only the customer knows. What was settled before stays.
  // "Pagar aí": only how is left to ask.
  if (!next.method && chosen === undefined && !plainly && methods.some(m => m.ahead) && /\b(pag(o|ar|a)|pagamento)\b.{0,12}\b(ai|la|na (retirada|entrega|hora|loja|porta)|no (local|balcao)|quando (cheg|receb|retir|busc|entreg)\w*|ao receber)\b/.test(normalize(text))) next.door = true
  const unsaid = !!ways.length && (chosen ? ways.includes(chosen) && cart.method !== chosen.id : !next.method)
  if (d.payment !== null) {
    const method = unsaid ? undefined : chosen
    if (method && !plainly) {
      next.method = method.id
      if (method.category !== "cash") delete next.tender
    }
  }
  if (d.change !== null && plainly?.tender === undefined) {
    const given = wrote(text, d.change) || d.change === "exato" ? tenderOf(d.change) : null, cash = methods.find(m => m.category === "cash")
    if (given !== null && cash) { next.tender = given; next.method = cash.id }
  }
  if ((wrote(text, d.name) || (!next.name && wrote(recent, d.name))) && /^[\p{L} .'-]{2,40}$/u.test(tidy(d.name, 40))) next.name = tidy(d.name, 40)
  if (next.sauces) later.unshift({ body: words.sauces, asked: "sauces", choices: taps.say(["Sem molho cru", "Sem molhos prontos", "Sem nenhum"]) })
  // "Somente carne e queijo" of a burger that has no cheese is not only the meat.
  if (!later.length) for (const [i, e] of adds.entries()) {
    const product = products[e.product! - 1], line = next.lines.find(l => l.productId === product?.id)
    if (product && line && spoke && lacksCheese(product, spoke[i]) && !Object.keys(line.changes).some(k => /^\+.*(queijo|cheddar|catupiry)/i.test(k))) { later.push({ body: words.addon(product.name, product.extras.filter(x => !x.stockOut).map(x => x.label)), asked: "choice" }); break }
  }
  // What was in doubt is in the words, and has been dealt with above.
  const settledAside = !!d.doubt?.text && beside.said.some(s => flat(s).includes(flat(d.doubt!.text!)) || flat(d.doubt!.text!).includes(flat(s)))
  // A doubt about nothing in particular, beside items it understood, is no doubt.
  const idle = d.edits.length > 0 && ((d.doubt?.about === "missing" && (d.doubt.text ? !flat(d.doubt.text) : !d.doubt.products.length))
    || (d.doubt?.about === "product" && !d.doubt.text && !d.doubt.products.length && adds.length >= askedTimes(text))
    // The pizza it doubted is in the order, with its flavour.
    || (d.doubt?.about === "product" && d.doubt.products.length === 1 && next.lines.some(l => { const p = products[d.doubt!.products[0] - 1]; return p?.id === l.productId && p.groups.some(g => g.halves) && halfKeys.every(k => l.changes[k]) }))
    || (d.doubt?.about === "quantity" && d.edits.every(e => e.op === "remove" || e.quantity !== null) && wordsOf(text).some(w => /^(\d{1,2}x?|um|uma|dois|duas|tres|quatro|cinco|seis)$/.test(w))))
  // What was in doubt went in by the customer's own words.
  const found_ = missed.length > 0 && ["product", "missing"].includes(d.doubt?.about ?? "") && (!d.doubt!.text || missed.some(m => m.phrase.includes(flat(d.doubt!.text!)) || flat(d.doubt!.text!).includes(m.phrase))) && d.doubt!.products.every(p => given.some(e => e.product === p))
  // "Bastante bacon, pode cobrar a mais": one thing, and only whether it goes in is left to ask.
  const plus = d.doubt?.about === "addon" && !later.length && !(given_.length && given_.every(e => e.product === null) && d.doubt.text && next.lines.some(l => { const p = products.find(x => x.id === l.productId); const all = p ? addedIn(p, "com " + d.doubt!.text!) : []; return all.length > 0 && all.every(e => l.changes["+" + e.label]) })) ? next.lines.flatMap(l => { const p = products.find(x => x.id === l.productId), named = p && d.doubt!.products.includes(products.indexOf(p) + 1) && !accounted(p, d.doubt!.text ?? "") ? p.extras.filter(e => !e.stockOut && !next.lines.some(o => o.productId === l.productId && o.changes["+" + e.label]) && wordsOf(d.doubt!.text ?? "").some(w => like(w, wordsOf(e.label)[0]))) : []; return named.length === 1 ? [{ kind: "extra" as const, label: named[0].label, count: 1, whole: usesHalves(p!), line: l.id }] : [] }) : []
  // Of two alike, the one they spoke of may already have it.
  if (plus.length === 1) doubted.push(plus[0])
  // "Carne dobrada" is more meat, and has been counted.
  const fed = ["addon", "missing"].includes(d.doubt?.about ?? "") && next.lines.some(l => { const p = products.find(x => x.id === l.productId); return !!p && d.doubt!.products.includes(products.indexOf(p) + 1) && p.groups.some(g => counted(g) && !!countedIn(p, g, d.doubt!.text ?? "")) })
  // "A guaravita pode ser guaraviton": both are on the menu, and only one is in the order.
  const between = (d.doubt?.products.length ?? 0) > 1 && namedIn(text, products).some(p => d.doubt!.products.includes(products.indexOf(p) + 1) && !next.lines.some(l => l.productId === p.id))
  const answered = !between && !!d.doubt?.text && ["removal", "addon", "missing", "line"].includes(d.doubt.about) && !later.length && next.lines.some(l => { const product = products.find(p => p.id === l.productId); return product && accounted(product, d.doubt!.text!) })
  const collecting = pickup && d.doubt?.about === "removal" && plain(d.doubt.text ?? "") === "retirar"
  const extraNamed = d.doubt?.about === "addon" && d.doubt.text ? plain(d.doubt.text).replace(/ extra$/, "") : ""
  const allAdded = d.doubt?.about === "addon" && !!d.doubt.text && next.lines.some(l => { const p = products.find(x => x.id === l.productId), all = p ? addedIn(p, "com " + d.doubt!.text!) : []; return all.length > 0 && all.every(e => l.changes["+" + e.label]) && wordsOf(d.doubt!.text!).every(w => w.length < 3 || /^(?:extras?|adiciona(?:l|is)|mais)$/.test(w) || all.some(e => wordsOf(e.label).some(n => like(w, n)))) })
  const added = allAdded || extraNamed && next.lines.length === 1 && Object.keys(next.lines[0].changes).some(k => k.startsWith("+") && plain(k.slice(1)) === extraNamed)
  // "Coloca cheddar", with none left, and the form can only doubt it.
  const outToday = d.doubt?.text && ["addon", "missing"].includes(d.doubt.about) ? next.lines.flatMap(l => { const p = products.find(x => x.id === l.productId); return p ? ranOut(p, addedIn(p, "com " + d.doubt!.text!, true)) : [] }) : []
  leads.push(...outToday)
  if (d.doubt && !outToday.length && !idle && !found_ && plus.length !== 1 && !fed && !chosenNow && !pie && !settledAside && !added && !answered && !guess && !single && !collecting && !(d.doubt.about === "payment" && plainly) && !((off.length === 1 || relished) && ["removal", "addon", "line", "missing"].includes(d.doubt.about))) {
    const pies = d.doubt.about === "missing" && d.doubt.text ? namedIn(d.doubt.text, products).flatMap(p => pizzaOf(products, products.indexOf(p) + 1, d.doubt!.text!) ?? []) : [], pie_ = pies.length === 1 ? pies[0] : null
    const { about, products: picks, text: said } = d.doubt, some = picks.flatMap(p => products[p - 1] ?? []), one = some[0]
    if (about === "product" && new Set(some).size > 1) later.push(which([...new Set(some.map(p => p.name))]))
    else if ((about === "removal" || (about === "addon" && takenOff(text).length > 0)) && one) later.push({ body: words.without(one.name, removals(one, next.lines.find(l => l.productId === one.id)?.changes)), asked: "choice" })
    else if (about === "addon" && one) later.push({ body: words.addon(one.name, one.extras.filter(e => !e.stockOut).map(e => e.label)), asked: "choice" })
    else if (about === "missing" && /^(quero |queria )?(um )?lanche$/.test(plain(text))) later.push({ body: words.items, asked: "items", choices: [taps.menu] })
    else if (between) later.push(which([...new Set(some.map(p => p.name))]))
    else if (about === "missing" && wrote(text, said) && pie_ && !later.length) {
      // "Média de banana c canela" is on the menu, only not in those words. It goes in with a yes, and only when the second reading says nothing.
      const line = { id: randomUUID(), productId: products[pie_.product! - 1].id, name: products[pie_.product! - 1].name, quantity: pie_.quantity!, changes: { ...Object.fromEntries(pie_.without.map(n => ["-" + n, "remove"])), ...Object.fromEntries(pie_.choices.flatMap(c => (c.half === "both" ? halfKeys : [halfKeys[c.half === "first" ? 0 : 1]]).map(k => [k, products[pie_.product! - 1].groups[c.group - 1].options[c.option - 1].label]))) } }
      const key = randomUUID().slice(0, 8), lines = [...next.lines, line]
      next.pair = { key, lines, guess: true, own: true }
      later.push({ body: words.guess(lines.map(l => brief(l, products))), asked: "pair", choices: taps.guess(key) })
    }
    else if (about === "missing" && wrote(text, said)) later.push(notFound(tidy(said, 40), menu.items, products))
    else if (about === "quantity") later.push({ body: words.quantity, asked: "items" })
    else if (about === "line" && cart.lines.length) later.push({ body: words.line, asked: "line" })
    else if (about === "payment") {
      const some = askedAbout(text, methods)
      later.push(some.length > 1 ? payQuestion(some, next.type) : askPayment(methods, next.type, next.door))
    } else later.push(wrote(text, said) && about === "product" && !namedIn(said, products).length ? notFound(tidy(said, 40), menu.items, products) : unsure())
  }
  if (unsaid && !later.length) later.push(payQuestion(ways, next.type))
  if (next.lines.reduce((sum, l) => sum + l.quantity, 0) > unitsLimit) return { cart: next, answer: { body: words.large, hand: "Pedido grande" } }
  const lead = leads.length ? [...new Set(leads)].join("\n") : undefined
  // Keep the proposed lines and the exact discrepancies together until each one is resolved.
  const checks: Check[] = []
  const verifyAll = !later.length || later[0].asked === "payment"
  if (!cart.lines.length && next.lines.length && verifyAll) {
    const mismatches = countMismatches(text, written.filter(p => !substitutions.has(p)), next.lines)
    // "Dois x-tudo", "um sem ervilha": one of the two, or a third. Both are shown, and they say which.
    if (/\b(um|uma|dois|duas|tres|\d) (?:d?eles |d?elas )?(sem|com|de|tira)\b/.test(flat(text)) && !/\bmais (um|uma|\d)\b/.test(flat(text)) && mismatches.length === 1 && mismatches[0].expected > 1 && mismatches[0].actual > mismatches[0].expected) {
      const [{ product, expected, actual }] = mismatches, own = next.lines.filter(l => l.productId === product.id), rest = own.filter(l => l.quantity !== expected || Object.keys(l.changes).some(k => /^[-+]/.test(k))), plain_ = own.filter(l => !rest.includes(l))
      if (plain_.length === 1 && rest.reduce((n, l) => n + l.quantity, 0) === actual - expected && actual - expected <= expected) {
        const key = randomUUID().slice(0, 8), lines = next.lines, fewer = lines.map(l => l === plain_[0] ? { ...l, quantity: expected - (actual - expected) } : l).filter(l => l.quantity > 0)
        delete next.before
        return { cart: { ...next, lines: fewer, pair: { key, lines }, asked: "pair" }, answer: { body: words.pair(fewer.map(l => brief(l, products)), lines.map(l => brief(l, products))), asked: "pair", choices: taps.pair(key) }, lead }
      }
    }
    for (const { product, expected, actual } of mismatches) {
      checks.push({ kind: "quantity", id: randomUUID(), productId: product.id, name: product.name, expected, actual,
        split: next.lines.filter(l => l.productId === product.id).length > 1 })
    }
  }
  for (const line of next.lines) {
    const own = verify.get(line.id) ?? (!edits.length ? text : "")
    const product = own && products.find(p => p.id === line.productId)
    if (!product) continue
    const was = cart.lines.find(l => l.id === line.id)?.changes ?? {}
    checks.push(...lineChecks(product, line, own, verifyAll && (verify.has(line.id) || next.lines.length === 1)).filter(c => !(c.kind === "ingredient" && was["+" + c.label] && !line.changes["+" + c.label])))
  }
  // The form and the words are two readings of the same message. Where they part on something the customer named, it is
  // for the customer to say, and neither is dropped in silence.
  if (verifyAll) for (const { edit, line: id, own, listed: byList } of read_) {
    const line = next.lines.find(l => l.id === id), product = line && products.find(p => p.id === line.productId)
    if (line && product) doubted.push(...apart_(product, line, edit, own || text, recent, cart.lines.find(l => l.id === id), leads, byList).map(detail => ({ ...detail, line: id })))
  }
  // "Pensei melhor, dois", with one in the order: two in all, or two more.
  if (verifyAll && edits.length === 1 && adds.length === 1 && !cart.before && !/\b(mais|outr[oa]s?|tambem|adiciona|acrescenta|inclui|coloca|bota|poe|manda|quero|traz)\b/.test(flat(text)) && !written.length) {
    const added = next.lines.find(l => !cart.lines.some(o => o.id === l.id)), was = added && cart.lines.filter(l => l.productId === added.productId)
    if (added && was?.length === 1 && was[0].quantity <= added.quantity && Object.keys(added.changes).every(k => k in was[0].changes || k.startsWith("#"))) {
      const total = was[0].quantity + added.quantity
      next.lines = next.lines.filter(l => l !== added).map(l => l.id === was[0].id ? { ...l, quantity: total } : l)
      checks.push({ kind: "quantity", id: randomUUID(), productId: was[0].productId, name: was[0].name, expected: added.quantity, actual: total, split: false })
    }
  }
  // "Aumenta o x-tudo pra três", and the form put the three somewhere else, such as in the meats. Never the same order again in silence.
  // Of the meat in it, it is not a number of sandwiches.
  const upTo = /\b(?:aument\w*|sobe|subir|passa|passar|diminu\w*|reduz\w*|baixa|baixar)\b.*\b(?:pra|para) (\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\b/.exec(flat(text))
  if (verifyAll && upTo && edits.length === 1 && edits[0].op === "set" && !checks.length && !doubted.length) {
    const was = cart.lines[edits[0].line! - 1], line = next.lines.find(l => l.id === was?.id), count = quantityReply(upTo[1])
    const meat = products.find(p => p.id === line?.productId)?.groups.some(g => counted(g) && wordsOf(text).some(w => like(w, wordsOf(g.label)[0])))
    if (line && !meat && count && count !== line.quantity && line.quantity === was.quantity && JSON.stringify(Object.entries(line.changes).sort()) === JSON.stringify(Object.entries(was.changes).sort()) && cart.lines.filter(l => l.productId === line.productId).length === 1)
      checks.push({ kind: "quantity", id: randomUUID(), productId: line.productId, name: line.name, expected: count, actual: line.quantity, split: false })
  }
  // Said of the order, and in none of its items: the words could not be shared out among them.
  if (verifyAll && adds.length > 1) {
    const every = /\b([oa]s (dois|duas|tres)|ambos|ambas|todos|todas|(?<!x )tudo) sem\b/.test(flat(text)), of = (l: LiveLine) => products.find(p => p.id === l.productId)
    const said_ = wordsOf(text)
    // The bacon of the X-bacon after "sem milho e" is not left out.
    const rest = [...products].sort((a, b) => flat(b.name).length - flat(a.name).length).reduce((said, p) => said.replaceAll(new RegExp(" " + flat(p.name).replace(/ \d+ ?(cm|g|ml|l)$/, "") + "s? ", "g"), " com "), " " + flat(text) + " ").replace(/\b(pra|para) retirar\b/g, "")
    for (const name of new Set(next.lines.flatMap(l => { const p = of(l); return p ? plainlyOff(p, rest) : [] }))) {
      // Of the item named last before it, when there is one.
      const at = said_.findIndex((w, i) => i > 0 && like(w, wordsOf(name)[0])), near = said_.slice(0, at).join(" "), last = Math.max(-1, ...next.lines.map(l => near.lastIndexOf(flat(l.name).replace(/ \d+ ?(cm|g|ml|l)$/, ""))))
      const all = next.lines.filter(l => of(l)?.removable.includes(name)), named = last < 0 ? [] : all.filter(l => near.lastIndexOf(flat(l.name).replace(/ \d+ ?(cm|g|ml|l)$/, "")) === last), having = every || !named.length ? all : named
      if (next.lines.some(l => l.changes["-" + name]) || checks.some(c => "label" in c && c.label === name)) continue
      for (const l of every ? having : having.slice(-1)) doubted.push({ kind: "ingredient", label: name, line: l.id })
    }
    if (!next.lines.some(l => of(l)?.groups.some(g => g.halves))) for (const l of next.lines.slice(-1)) for (const e of of(l) ? addedIn(of(l)!, rest) : [])
      if (!next.lines.some(x => x.changes["+" + e.label] || of(x)?.parts.some(p => flat(p.name) === flat(e.label)) || of(x)?.groups.some(g => g.options.some(o => flat(o.label).includes(flat(e.label))))) && !checks.some(c => "label" in c && c.label === e.label)) doubted.push({ kind: "extra", label: e.label, count: 1, whole: false, line: l.id })
  }
  // The same things left out of the same product, and shared out in another way by the form and by the words: "em dois tira o
  // tomate e no terceiro a cebola". Both are shown, and neither is chosen in silence.
  if (verifyAll && !checks.length && !doubted.length && !next.lines.some(l => cart.lines.some(o => o.id === l.id))) for (const product of new Set(read_.map(r => products[r.edit.product! - 1]))) {
    const own = read_.filter(r => products[r.edit.product! - 1] === product && r.edit.op === "add" && !r.listed).flatMap(r => { const line = next.lines.find(l => l.id === r.line); return line ? [{ line, form: [...new Set(r.edit.without)].filter(n => product.removable.includes(n)).sort() }] : [] })
    const took = (l: LiveLine) => Object.keys(l.changes).filter(k => k.startsWith("-")).map(k => k.slice(1)).sort(), units = (of: (o: typeof own[number]) => string[]) => own.map(o => o.line.quantity + "×" + of(o).join()).sort().join("|")
    if (own.length < 2 || !own.some(o => o.form.length) || units(o => took(o.line)) === units(o => o.form) || [...new Set(own.flatMap(o => o.form))].sort().join() !== [...new Set(own.flatMap(o => took(o.line)))].sort().join() || !own.flatMap(o => o.form).every(n => plainlyOff(product, text).includes(n))) continue
    const lines = next.lines.map(l => { const o = own.find(x => x.line === l); return o ? { ...l, changes: { ...Object.fromEntries(Object.entries(l.changes).filter(([k]) => !k.startsWith("-"))), ...Object.fromEntries(o.form.map(n => ["-" + n, "remove"])) } } : l }), key = randomUUID().slice(0, 8)
    delete next.before
    return { cart: { ...next, pair: { key, lines }, asked: "pair" }, answer: { body: words.pair(next.lines.map(l => brief(l, products)), lines.map(l => brief(l, products))), asked: "pair", choices: taps.pair(key) }, lead }
  }
  if (verifyAll) for (const { line: id, ...detail } of doubted) {
    const line = next.lines.find(l => l.id === id)
    if (line && !(detail.kind === "ingredient" && line.changes["-" + detail.label]) && !checks.some(c => c.kind === detail.kind && "line" in c && c.line === id && "label" in c && "label" in detail && c.label === detail.label)) checks.push({ ...detail, id: randomUUID(), productId: line.productId, name: line.name, line: id })
  }
  // "Incluir o cheddar?", of one of two alike, has no right answer without saying of which.
  for (const c of checks) if ("line" in c) { const line = next.lines.find(l => l.id === c.line); if (line && next.lines.filter(l => l.productId === line.productId).length > 1) c.name = brief(line, products) }
  if (checks.length) {
    next.review = { version: menu.version, checks }
    next.asked = "check"
    delete next.before
    return { cart: next, answer: checkQuestion(checks[0]), lead }
  }
  if (!later.length) return { cart: next, lead }
  next.asked = later[0].asked
  return { cart: next, answer: later[0], lead }
}

/** "Duas pizzas, uma de presunto e outra de bacon" is one of each, and not two with half of each. */
function oneOfEach(edit: Decision["edits"][number], products: MenuItem[], text: string): Decision["edits"] {
  const product = edit.product === null ? undefined : products[edit.product - 1], g = product?.groups.findIndex(x => x.halves) ?? -1, said = " " + flat(text) + " "
  const [first, second] = ["first", "second"].map(half => edit.choices.filter(c => c.group === g + 1 && c.half === half))
  if (!product || g < 0 || edit.op !== "add" || first.length !== 1 || second.length !== 1 || first[0].option === second[0].option || edit.without.length || edit.extras.length || /\b(mei[ao]|metade|dividid[ao]|sabores)\b/.test(said)) return [edit]
  const counts = [first[0], second[0]].map(c => {
    const found = new RegExp(" (outra|uma|duas|tres|quatro|\\d+) (?:pizzas? )?(?:de |da |do |sabor )?" + flat(product.groups[g].options[c.option - 1]?.label ?? "?") + " ").exec(said)
    return found ? found[1] === "outra" ? 1 : countSaid(found[1]) : 0
  })
  if (counts.some(n => !n) || counts[0] + counts[1] !== edit.quantity) return [edit]
  return [first[0], second[0]].map((c, i) => ({ ...edit, quantity: counts[i], choices: [...edit.choices.filter(x => x.group !== g + 1), { ...c, half: "both" as const }] }))
}
/** "Mussarela com bacon" is a mussarela with bacon on it, and not half of each, unless they say halves. */
function toppedNotHalved(edit: Decision["edits"][number], products: MenuItem[], text: string): Decision["edits"][number] {
  const product = edit.product === null ? undefined : products[edit.product - 1], g = product?.groups.findIndex(x => x.halves) ?? -1, said = " " + flat(text) + " "
  const [first, second] = ["first", "second"].map(half => edit.choices.find(c => c.group === g + 1 && c.half === half))
  if (!product || g < 0 || !first || !second || first.option === second.option || /\b(mei[ao]|metade|dividid[ao]|sabores)\b/.test(said)) return edit
  const label = (c: typeof first) => flat(product.groups[g].options[c!.option - 1]?.label ?? "?"), [whole, top] = said.includes(" " + label(first) + " com " + label(second) + " ") ? [first, second] : said.includes(" " + label(second) + " com " + label(first) + " ") ? [second, first] : []
  const extra = top ? product.extras.findIndex(e => !e.stockOut && flat(e.label) === label(top)) : -1
  if (!whole || extra < 0) return edit
  return { ...edit, choices: [...edit.choices.filter(c => c.group !== g + 1), { ...whole, half: "both" }], extras: [...edit.extras.filter(x => x.extra !== extra + 1), { extra: extra + 1, quantity: 1, half: "both" }] }
}
/** "Esqueci o cheddar, coloca" is about what is in the order, though the form has one more item, or an item without a name. */
function toExisting(cart: LiveCart, edits: Decision["edits"], products: MenuItem[], text: string) {
  if (cart.lines.length !== 1 || edits.length !== 1 || cart.before) return
  const [edit] = edits, [line] = cart.lines, product = products.find(p => p.id === line.productId), at = products.indexOf(product!) + 1
  // "Adiciona cheddar e bacon", and the form has an empty row.
  const plus = product && edit.op === "add" && edit.product === null && !edit.extras.length && !edit.without.length && !edit.choices.length && /\b(adicion\w*|acrescent\w*|coloc\w*|bot\w*|poe|por|inclu\w*|com)\b/.test(flat(text)) && !/\b(um|uma|dois|duas|mais|outr[oa]|x)\b/.test(flat(text)) ? addedIn(product, text.replace(/\bp[oô]r\b/gi, "põe")) : []
  if (plus.length) { Object.assign(edit, { op: "set", line: 1, product: at, quantity: line.quantity, extras: plus.map(e => ({ extra: product!.extras.indexOf(e) + 1, quantity: 1, half: "both" })) }); return }
  if (!product || edit.op !== "add" || (edit.product !== null && edit.product !== at) || !(edit.extras.length || edit.without.length || edit.choices.length)) return
  if (edit.product === at && asksFor(text, line.name)) return
  if (edit.product === null && (asksFor(text, line.name) || namedIn(text, products).some(p => p !== product))) return
  Object.assign(edit, { op: "set", line: 1, product: at, quantity: line.quantity })
}
/** The units of a line that stay as they are, in the terms of the form. */
const asIs = (product: MenuItem, line: LiveLine, i: number, count: number, like: Decision["edits"][number]): Decision["edits"][number] => ({ ...like, op: "set", line: i + 1, quantity: line.quantity - count, note: null, without: Object.keys(line.changes).filter(k => k.startsWith("-")).map(k => k.slice(1)),
  extras: product.extras.flatMap((e, x) => line.changes["+" + e.label] ? [{ extra: x + 1, quantity: Number(line.changes["+" + e.label]) || 1, half: "both" as const }] : []),
  choices: product.groups.flatMap((g, k) => g.options.flatMap((o, n) => line.changes["#" + o.id] ? [{ group: k + 1, option: n + 1, quantity: Number(line.changes["#" + o.id]), half: "both" as const }] : line.changes[g.label] === o.label ? [{ group: k + 1, option: n + 1, quantity: 1, half: "both" as const }] : [])) })
/**
 * "Um vai com ovo", of the two there are. The form has both with egg, or two more beside the four. The count is of units of
 * the order when nothing in the words adds any.
 */
function splitUnits(cart: LiveCart, edits: Decision["edits"], products: MenuItem[], text: string) {
  const said = flat(text), number = /\b(um|uma|dois|duas|tres|\d{1,2})\b/.exec(said)?.[1], count = number ? quantityReply(number) : undefined
  if (!count || /\b(mais|outr[oa]s?|tambem|quero|manda|adiciona|acrescenta|inclui|todos|todas|ambos|cada|[oa]s (dois|duas|tres))\b/.test(said)) return
  for (const [i, line] of cart.lines.entries()) {
    const product = products.find(p => p.id === line.productId), name = flat(line.name).replace(/ \d+ ?(cm|g|ml|l)$/, "")
    if (!product || usesHalves(product) || line.quantity <= count || said.includes(name)) continue
    // "E um sem o bacon" may be one more, and only the reading of the conversation tells.
    if (/^e (um|uma) (sem|com)\b/.test(said)) continue
    const at = products.indexOf(product) + 1, adds = edits.filter(e => e.op === "add" && e.product === at), sets = edits.filter(e => e.op === "set" && e.line === i + 1)
    const alike = (e: Decision["edits"][number]) => JSON.stringify([[...e.without].sort(), e.extras.map(x => x.extra).sort(), e.choices.filter(c => { const g = product.groups[c.group - 1]; return g && g.options[c.option - 1]?.label !== g.defaultLabel }).map(c => c.group + "." + c.option).sort()])
    // "Dois de picanha", of the four, and the form changed all of them, or forgot the other two.
    if (!adds.length && sets.length === 1 && edits.length === 1 && sets[0].product === at && [line.quantity, count].includes(sets[0].quantity!) && !/\b(diminui|tira|menos|so|total)\b/.test(said) && alike(sets[0]) !== alike(asIs(product, line, i, count, sets[0]))) { adds.push({ ...sets[0], op: "add", line: null, quantity: count }); edits.push(adds[0]) }
    if (adds.length !== 1 || edits.length !== 1 + sets.length || adds[0].quantity !== count) continue
    const bare = asIs(product, line, i, count, adds[0])
    if (!sets.length) edits.unshift(bare)
    else if ((alike(sets[0]) === alike(adds[0]) && alike(sets[0]) !== alike(bare)) || sets[0].quantity! + count !== line.quantity) edits[edits.indexOf(sets[0])] = bare
  }
}
/**
 * "Um sem molho e outro sem milho": what one goes without is not taken off the other, though the form has it on both. Only
 * when the words tell which is which, and never when they speak of all of them.
 */
function eachItsOwn(cart: LiveCart, edits: Decision["edits"], products: MenuItem[], text: string) {
  if (/\b(igua(l|is)|mesm[oa]s?|tambem|tod[oa]s|tds|amb[oa]s|cada|nenhum|nenhuma|nos (dois|tres)|n?[oa]s (dois|duas|tres|\d))\b/.test(flat(text))) return
  for (const product of new Set(edits.flatMap(e => products[(e.product ?? 0) - 1] ?? []))) {
    const own = edits.filter(e => e.op !== "remove" && products[(e.product ?? 0) - 1] === product), adds = own.filter(e => e.op === "add")
    const had = (e: Decision["edits"][number]) => { const old = e.op === "set" ? cart.lines[(e.line ?? 0) - 1] : undefined; return old?.productId === product.id ? Object.keys(old.changes).filter(k => k.startsWith("-")).map(k => k.slice(1)) : [] }
    const fresh = (e: Decision["edits"][number]) => e.without.filter(n => !had(e).includes(n)), claims = own.filter(e => fresh(e).length)
    if (own.length < 2 || own.length > 5 || !claims.length || !adds.length) continue
    const units = unitsOf(product, text).map(u => ({ ...u, off: plainlyOff(product, u.words.join(" ")) })), told = new Set(units.flatMap(u => u.off)), without = units.filter(u => u.off.length)
    // One more, and the form took the same things off the one already in the order.
    if (without.length === 1 && adds.length === 1) {
      const [{ words: said, off }] = without, start = said.findIndex(w => /^(sem|menos|tir\w*|retir\w*)$/.test(w))
      if (start > 0 && !said.slice(start).some(w => /^(mais|outr[oa]|um|uma)$/.test(w)) && off.every(n => adds[0].without.includes(n)))
        for (const e of claims) if (e.op === "set" && fresh(e).every(n => told.has(n))) e.without = had(e)
      continue
    }
    const [mine, parts_] = without.length === claims.length ? [claims, without] : adds.length === own.length && units.length === adds.length ? [adds, units] : []
    if (!mine || !parts_ || mine.length < 2) continue
    // Whichever way has the most in common. In a tie, the order they were written in.
    let best: number[] = [], most = -1
    const place = (taken: number[], score: number) => {
      if (taken.length === mine.length) { if (score > most) { most = score; best = taken } return }
      for (const [i, unit] of parts_.entries()) if (!taken.includes(i)) place([...taken, i], score + mine[taken.length].without.filter(n => unit.off.includes(n)).length)
    }
    place([], 0)
    if (mine.some((e, i) => e.quantity !== parts_[best[i]].quantity)) continue
    for (const [i, e] of mine.entries()) { const kept = had(e); e.without = e.without.filter(n => kept.includes(n) || !told.has(n) || parts_[best[i]].off.includes(n)) }
  }
}
/** "X-tudo de picanha, x-tudo de frango": the same thing, named as often as the form has it. */
function timesNamed(text: string, edits: Decision["edits"], products: MenuItem[]) {
  const adds = edits.filter(e => e.op === "add" && e.product !== null), name = flat(products[(adds[0]?.product ?? 0) - 1]?.name ?? "").replace(/ \d+ ?(cm|g|ml|l)$/, "")
  return adds.length > 1 && !!name && (" " + flat(text) + " ").split(new RegExp(" " + name + "s?(?= )")).length > adds.length
}
/** Where the form has something of a line that the line has not, or the other way round, and the words speak of it. */
function apart_(product: MenuItem, line: LiveLine, edit: Decision["edits"][number], own: string, recent: string, old: LiveLine | undefined, leads: string[], byList: boolean): Detail[] {
  const names = [flat(product.name), ...product.groups.flatMap(g => g.options.map(o => flat(o.label)))].filter(n => n.includes(" ")).sort((x, y) => y.length - x.length), bare = wordsOf(names.reduce((said, n) => said.replaceAll(" " + n + " ", " "), " " + flat(own) + " "))
  const named = (label: string) => bare.some((w, i) => like(w, wordsOf(label)[0]) && bare[i - 1] !== "x"), found: Detail[] = [], { changes } = line
  for (const name of new Set(edit.without)) if (product.removable.includes(name) && !changes["-" + name] && named(name)) found.push({ kind: "ingredient", label: name })
  if (!byList) for (const key of Object.keys(changes)) if (key.startsWith("-") && !edit.without.includes(key.slice(1)) && !old?.changes[key] && named(key.slice(1)) && !takenPlainly(product, key.slice(1), own)) { delete changes[key]; found.push({ kind: "ingredient", label: key.slice(1) }) }
  for (const pick of edit.extras) {
    const extra = product.extras[pick.extra - 1]
    if (!extra || extra.stockOut || changes["+" + extra.label] || !named(extra.label) || leads.some(l => l.includes(extra.label.toLowerCase()) || l.includes(extra.label)) || takenPlainly(product, extra.label, own)) continue
    if (!product.removable.some(n => wordsOf(n)[0] === wordsOf(extra.label)[0])) found.push({ kind: "extra", label: extra.label, count: 1, whole: usesHalves(product) })
  }
  product.groups.forEach((g, i) => {
    const picks = edit.choices.filter(c => c.group === i + 1).flatMap(c => g.options[c.option - 1] ? [{ ...c, o: g.options[c.option - 1] }] : [])
    if (!picks.length || g.options.some(o => o.stockOut && picks.some(p => p.o === o))) return
    const around = own + " " + recent.slice(-200), told = (label: string) => wordsOf(label).filter(w => w.length > 3 && !wordsOf(g.defaultLabel ?? "").includes(w)).some(w => wordsOf(around).some(s => like(s, w)))
    if (counted(g)) {
      const special = (o: { label: string }) => o.label !== g.defaultLabel, inForm = picks.filter(p => special(p.o)).map(p => p.o), inLine = g.options.filter(o => special(o) && changes["#" + o.id])
      const said_ = meatsSaid(g, own), units = picks.reduce((n, p) => n + p.quantity, 0), short = said_ !== null && units === said_ && Object.entries(changes).filter(([k]) => g.options.some(o => "#" + o.id === k)).reduce((n, [, v]) => n + Number(v), 0) !== said_
      const lost = inForm.filter(o => (!inLine.includes(o) || short) && told(o.label)), more = inLine.filter(o => !inForm.includes(o) && !old?.changes["#" + o.id])
      if (!lost.length && !short && !(more.length && !inForm.length && !told(more[0].label))) return
      const min = g.min ?? 1, keys = g.options.map(o => "#" + o.id), now = Object.fromEntries(Object.entries(changes).filter(([k]) => keys.includes(k)))
      const reading = (set: Record<string, string>): Reading => ({ set, title: Object.entries(set).map(([k, n]) => (n === "1" ? "" : n + "× ") + g.options.find(o => "#" + o.id === k)!.label).join(" e ") || g.defaultLabel || "Sem " + g.label.toLowerCase() })
      const form = Object.fromEntries(picks.map(p => ["#" + p.o.id, String(picks.length === 1 ? Math.max(min, p.quantity) : p.quantity)])), usual = g.options.find(o => o.label === g.defaultLabel)
      found.push({ kind: "option", label: g.label, drop: keys, options: [reading(form), reading(Object.keys(now).length || !usual ? now : { ["#" + usual.id]: String(min) })] })
    } else if (!g.halves && (g.max ?? 1) === 1) {
      const [p] = picks, now = changes[g.label]
      if (now && now !== p.o.label && wordsOf(p.o.label).some(w => w.length > 2 && !wordsOf(now).includes(w) && wordsOf(around).some(s => like(s, w)))) found.push({ kind: "option", label: g.label, drop: [g.label], options: [{ title: p.o.label, set: { [g.label]: p.o.label } }, { title: now, set: { [g.label]: now } }] })
    }
  })
  return found
}

/** "Sem borda", after "com borda de catupiry": nothing of the border is left to ask about. */
const plainEdge = (text: string) => /\bsem (?:a )?borda\b|\bborda (?:normal|comum|simples)\b/i.test(text) ? text.replace(/(?:\bcom )?\bborda (?:recheada )?(?:de |com )(?:catupiry|cheddar|requeij[aã]o|chocolate)\b|\b(?:ent[aã]o )?sem (?:a )?borda(?: ent[aã]o)?\b|\bborda (?:normal|comum|simples)\b/gi, " ") : text
/** "Maionese à parte" and "os molhos separados": how to serve what comes anyway, and neither a removal nor an add-on. */
function asides(text: string): { text: string; said: string[] } {
  const how = "(?:[àáa] parte|separad[oa]s?|por fora|no potinho)", said: string[] = []
  const rest = text.replace(new RegExp(`(?:\\b(?:com|e|c\\/)\\s+)?(?:\\b(?:o|a|os|as)\\s+)?((?:molhos?\\s+)?(?!(?:sem|com|tira|tirar|menos)\\s)\\p{L}+(?:\\s+cru)?)\\s+(${how})(?![\\p{L}]|\\s+d[aeo]s?\\s)`, "giu"), (_, what: string, way: string) => { said.push((what + " " + way).toLowerCase()); return " " })
  return { text: rest, said }
}
const inRecipe = (product: MenuItem, aside: string) => { const [first] = wordsOf(aside); return first === "molho" || first === "molhos" ? product.removable.some(n => /^(ketchup|mostarda|maionese|tomate|cebola|pimentao)/.test(flat(n))) : product.removable.some(n => like(first, wordsOf(n)[0])) }

/**
 * The model has to describe a line whole to change it, and forgets what nobody spoke of. That stays: only the words of
 * the customer take a choice of theirs back.
 */
function keepChanges(old: LiveLine, line: LiveLine, product: MenuItem, text: string) {
  const said = wordsOf(text), all = said.some(w => /^(complet[oa]s?|normal|normais)$/.test(w)) || /\bcom tudo\b|\bvolta(?:r)? (?:com )?tudo\b|\btudo de volta\b/.test(flat(text)), named = (label: string) => said.some(w => w.length > 2 && wordsOf(label).some(own => own.length > 2 && like(w, own)))
  const same = old.productId === line.productId, groups = new Set(product.groups.filter(g => g.halves ? halfKeys.some(k => line.changes[k]) : (g.max ?? 1) > 1 ? g.options.some(o => line.changes["#" + o.id]) : line.changes[g.label]).map(g => g.label))
  for (const [key, value] of Object.entries(old.changes)) {
    if (line.changes[key] !== undefined) continue
    // "Pode tirar o refri" of a drink that is only an option.
    if (key.startsWith("#") && choicesOff(product, old.changes, text).some(c => c.swap?.drop.includes(key))) continue
    if (key.startsWith("-")) { if (!all && !named(key.slice(1)) && !(said.some(w => /^(molhos?|vinagrete)$/.test(w)) && /^(tomate|cebola|pimentao|ketchup|mostarda|maionese)/.test(flat(key.slice(1)))) && (same || product.removable.includes(key.slice(1)))) line.changes[key] = value }
    else if (key.startsWith("+")) { if (!named(key.slice(1)) && !said.some(w => /^(extras?|adicional|adicionais|normal)$/.test(w)) && (same || product.extras.some(e => e.label === key.slice(1) && !e.stockOut))) line.changes[key] = value }
    else if (same) { const group = product.groups.find(g => g.label === key || (g.halves && (halfKeys as readonly string[]).includes(key)) || g.options.some(o => "#" + o.id === key)); if (group && !groups.has(group.label)) line.changes[key] = value }
  }
  if (same && old.notes && !line.notes) line.notes = old.notes
}

/** The customer spoke of it against it: "não gosto de cebola". Asked for beside "com", it stays. */
const refused = (name: string, text: string) => { const said = wordsOf(text), at = said.findIndex(w => like(w, wordsOf(name)[0])); return at > 0 && takenOff(text).some(w => like(w, wordsOf(name)[0])) && !/^(com|mais|extra)$/.test(said[at - 1]) }

/** What is nearest to a name nobody knows, or in the place of what ran out. Only what is on sale now. */
function notFound(said: string, items: MenuItem[], products: MenuItem[]): Answer {
  const words_ = wordsOf(said).filter(w => !/^(quero|um|uma|com|sem|de|do|da|o|a|litros?|\d+)$/.test(w)), out = namedIn(said, items.filter(i => !products.some(p => p.id === i.id) && i.availability !== "archived"))[0]
  const kin = products.filter(p => out ? p.category === out.category : words_.some(w => wordsOf(p.name).some(n => n === w || (w.length > 3 && like(w, n))) || p.groups.some(g => !g.halves && g.options.some(o => !o.stockOut && wordsOf(o.label).includes(w) && !/^sem /i.test(o.label)))))
  // "Uma fanta" is on the menu, only not which one.
  const kinds = out ? [] : products.flatMap(p => p.groups.flatMap(g => g.halves || counted(g) ? [] : g.options.filter(o => !o.stockOut && !/^sem /i.test(o.label) && words_.some(w => w.length > 3 && wordsOf(o.label).includes(w))).map(o => o.label)))
  if (words_.length === 1 && kinds.length > 1 && kinds.length <= 8 && new Set(kinds).size === kinds.length) return { body: words.which(kinds), asked: "choice", choices: taps.say(kinds) }
  const names = [...new Set(kin.map(p => p.name))].slice(0, 6), body = out ? words.soldOut(out.name, names) : words.unknown(said, names)
  return { body, asked: "items", choices: names.length ? taps.say(names) : [taps.menu] }
}

/** Whether the words of an item name the product of the form. When they name another, that one, or the ones they may mean. */
function instead(edit: Decision["edits"][number], own: string, products: MenuItem[], cart: LiveCart, text: string, recent: string): Decision["edits"][number] | string[] | null {
  const off = takenOff(own), said = wordsOf(own).filter(w => (w.length > 3 || /^\d+$/.test(w)) && !off.includes(w)), telling = said.filter(w => w.length > 3), given = products[edit.product! - 1]
  if (!given || !telling.length || cart.before || namedIn(own, products).includes(given) || wordsOf(given.name).some(w => w.length === 3 && wordsOf(own).some(s => like(s, w)))) return null
  // Two telling words of its name are somewhere in the message, even when its own words could not be told apart: "pizza família".
  if (wordsOf(given.name).filter(w => w.length > 4 && wordsOf(text).some(s => like(s, w))).length > 1) return null
  // "Põe bacon nele", of the X-egg they have just asked about, is no X-bacon.
  if (namedIn(text, products).includes(given) || (namedIn(recent, products).includes(given) && [...given.removable, ...given.extras.map(e => e.label)].some(n => telling.some(w => like(w, wordsOf(n)[0]))))) return null
  const spoken = (label: string) => wordsOf(label).filter(w => (w.length > 3 || /^\d+$/.test(w)) && said.some(s => s === w || (w.length > 3 && like(s, w))))
  if (spoken(given.name).length || given.groups.some(g => g.options.some(o => spoken(o.label).some(w => w.length > 3))) || wordsOf(given.category).some(w => telling.some(s => like(s, w))) || (friesNamed(own) && /batata/.test(flat(given.name + given.category)))) return null
  const found = products.flatMap((p, i) => [{ i, option: null as [number, number] | null, words: spoken(p.name) }, ...p.groups.flatMap((g, a) => g.halves || counted(g) ? [] : g.options.flatMap((o, b) => o.stockOut ? [] : [{ i, option: [a + 1, b + 1] as [number, number], words: spoken(o.label) }]))]).filter(f => f.words.some(w => w.length > 3))
  const best = Math.max(0, ...found.map(f => f.words.length)), top = found.filter(f => f.words.length === best)
  if (!top.length) return null
  if (top.length === 1) return { ...edit, product: top[0].i + 1, without: [], extras: [], choices: top[0].option ? [{ group: top[0].option[0], option: top[0].option[1], quantity: 1, half: "both" }] : [] }
  const names = [...new Set(top.map(f => products[f.i].name))]
  return names.length <= 8 ? names : null
}

/** "Um x-bacon, um x-tudo; no x-bacon não vai tomate": the end goes back to the item it names. */
function sentBack(spoke: string[] | null, adds: Decision["edits"], products: MenuItem[]): string[] | null {
  if (!spoke || spoke.length < 2) return spoke
  const out = [...spoke], names = adds.map(e => flat(products[e.product! - 1]?.name ?? "").replace(/ \d+ ?(cm|g|ml|l)$/, ""))
  for (const [i, part] of spoke.entries()) for (const [j, name] of names.entries()) {
    if (j === i || !name || names.filter(n => n === name).length > 1) continue
    const at = [" no ", " na ", " do ", " da ", " o ", " a "].map(w => part.indexOf(w + name + " ")).filter(n => n > 0)[0]
    if (at === undefined) continue
    out[j] += part.slice(part.indexOf(name, at) + name.length)
    out[i] = part.slice(0, at)
  }
  return out
}
/** "Um x-tudo e um x-duplo, os dois sem maionese": the end is about every item. */
function shareTail(spoke: string[] | null, adds: Decision["edits"], products: MenuItem[], text: string): string[] | null {
  // "Tudo sem ervilha menos um" is not all of them.
  if (!spoke || spoke.length < 2 || /\bmenos (?:um|uma|dois|duas|\d)\b/.test(flat(text))) return spoke
  // "Um x-egg e um x-bacon, tira a mostarda dos dois".
  const ends = /^(.+?) n?[oa]s (?:(dois|duas|tres|quatro|[2-4]) (ultim|primeir)[oa]s|(ultim|primeir)[oa]s (dois|duas|tres|quatro|[2-4])) ((?:sem|com|tira|tirar|retira|coloca|bota|poe|adiciona) .+)$/.exec(flat(text)), amount: Record<string, number> = { dois: 2, duas: 2, tres: 3, quatro: 4 }
  if (ends) {
    const n = amount[ends[2] ?? ends[5]] ?? Number(ends[2] ?? ends[5]), last = (ends[3] ?? ends[4]) === "ultim", from = last ? spoke.length - n : 0, means = ends[6].replace(/^(?:tira|tirar|retira) (?:[oa]s? )?/, "sem ").replace(/^(?:coloca|bota|poe|adiciona) (?:[oa]s? )?/, "com ")
    if (n < spoke.length && adds.every(e => e.quantity === 1)) return spoke.map((s, i) => { const at = s.search(/(?:^| )n?[oa]s (?:dois|duas|tres|quatro|[2-4]|ultim[oa]s|primeir[oa]s)\b/), bare = at < 0 ? s : s.slice(0, at); return i >= from && i < from + n ? bare + " " + means : bare })
  }
  const units = adds.reduce((n, e) => n + (e.quantity ?? 0), 0), back = /^(.+?) ((?:tira|tirar|tirando|retira|sem|coloca|bota|poe|adiciona|com) (?:[oa]s? )?[a-z ]+?) (?:d[oa]s|n[oa]s|em|pr[oa]s) (?:(dois|duas|tres|quatro|cinco|seis|[2-9])|todos|todas|ambos|ambas)(?: (?:lanches|sanduiches))?$/.exec(flat(text)), count_: Record<string, number> = { ...amount, cinco: 5, seis: 6 }
  if (back && !/\b(um|uma|outr[oa])\b/.test(back[2]) && (!back[3] || (count_[back[3]] ?? Number(back[3])) === adds.length && adds.at(-1)!.quantity !== adds.length || (count_[back[3]] ?? Number(back[3])) === units && units > adds.length && adds.every(e => products[e.product! - 1]?.removable.length))) return spoke.map(s => (s.includes(back[2]) ? s.slice(0, s.indexOf(back[2])).trim() : s) + " " + back[2].replace(/^(?:tira|tirar|tirando|retira) /, "sem ").replace(/^(?:coloca|bota|poe|adiciona) /, "com "))
  // "Dois x-egg e um guaravita, os lanches sem maionese": of every item that has something to take off or to add.
  const food = /^(.+?) (?:n?[oa]s )?(?:lanches|sanduiches|hamburgueres) ((?:sem|com) .+)$/.exec(flat(text))
  // "Um dos lanches" is only one of them.
  if (food && !/\b(d[oa]s|deles|um|uma|dois|duas|tres|\d+)$/.test(food[1]) && adds.filter(e => products[e.product! - 1]?.removable.length).length > 0) return spoke.map((s, i) => products[adds[i].product! - 1]?.removable.length ? (s.includes(food[2]) ? s : s + " " + food[2]) : s.replace(food[2], "").trim())
  const found = /^(.+?) (?:(?:(?<!\bx )tudo(?! de (?:uma (?:so )?vez|novo|bom))|(?:em |n[oa]s )?(?:todos|todas|tds|ambos|ambas))|n?[oa]s (dois|duas|tres|quatro|2|3|4))(?: (?:eles|elas|lanches))? ((?:sem|com|de|tira|tirar|retira|coloca|bota|poe|adiciona) .+)$/.exec(flat(text)), counts: Record<string, number> = { dois: 2, duas: 2, tres: 3, quatro: 4 }
  if (!found || (found[2] && ((counts[found[2]] ?? Number(found[2])) !== adds.length || adds.at(-1)!.quantity === adds.length))) return spoke
  // "Todos sem pimentão e dois deles também sem tomate": only the first part is about all of them.
  const every = found[3].replace(/ e?(?: |\b)(?:so )?(?:um|uma|dois|duas|tres|quatro|cinco|seis|\d+)(?: d?el[ea]s)?(?: tambem)? (?:sem|com) .*$/, "").trim(), means = every.replace(/^(?:tira|tirar|retira) (?:[oa]s? )?/, "sem ").replace(/^(?:coloca|bota|poe|adiciona) (?:[oa]s? )?/, "com ")
  return spoke.map(s => s.includes(every) ? s.replace(every, means) : s + " " + means)
}
/** "Quero três", after the price of one thing: nothing but how many. */
const onlyCounts = (text: string) => { const said = wordsOf(text); return said.some(w => /^(um|uma|dois|duas|tres|quatro|cinco|seis|\d{1,2})$/.test(w)) && said.every(w => /^(um|uma|dois|duas|tres|quatro|cinco|seis|\d{1,2}|me|ve|faz|vou)$/.test(w) || courtesy.has(w)) }
const stops = "(?:e|com|sem|vai|vem|fica|pode|tira\\w*|retira\\w*|poe|bota|coloca|quero|faz|manda|mas)"
/** "O que não tem cheddar vai sem ovo": the first words only say which item, and the form has it. Only with something ordered to point at. */
const unpointed = (cart: LiveCart, text: string) => cart.lines.length < 2 ? text
  : text.replace(new RegExp(`(?<![\\p{L}])((?:n|d)?[oa]) que (?:n[aã]o )?(?:tem|leva|vem com|vai com|(?:est[aá]|t[aá]|[eé]) (?:com|sem)) (?:(?!${stops}(?![\\p{L}]))[\\p{L}]+ ){1,3}(?=${stops}(?![\\p{L}]))`, "giu"), "$1 ")
/** "Escrevi bacon mas quero x-egg", and "em vez de catupiry pode pôr cheddar" of the catupiry in the order: what is given up is not asked for again. */
function retracted(cart: LiveCart, text: string) {
  const said = text.replace(/(?<![\p{L}])(?:eu )?(?:escrevi|digitei|falei|disse) (?:[\p{L}-]+ ){1,4}(?=(?:mas|e era|s[oó] que) )/giu, ""), extras = cart.lines.flatMap(l => Object.keys(l.changes)).filter(k => k.startsWith("+")).map(k => k.slice(1))
  return said.replace(/(?<![\p{L}])(?:em vez d|ao inv[eé]s d|no lugar d)[eoa]s? (?:[oa] )?([\p{L}]+(?: extra)?) (?=(?:pode|p[oõ]e|bota|coloca|quero|manda)(?![\p{L}]))/giu, (whole, name: string) => extras.some(e => like(wordsOf(name)[0] ?? "", wordsOf(e)[0])) ? "" : whole)
}
/** "Torce o nariz pra cebola, faz um x-egg sem ela": the ingredient named last before it. */
const pronoun = (text: string, products: MenuItem[]) => text.replace(/(?<![\p{L}])sem (?:el[ea]s?|isso|ess[ea]s?)(?![\p{L}])/giu, (whole, at: number) => { const before = [...products].sort((a, b) => b.name.length - a.name.length).reduce((said, p) => said.replaceAll(" " + flat(p.name) + " ", " | "), " " + flat(text.slice(0, at)) + " ").split(" "), names = [...new Set(products.flatMap(p => p.removable))], found = before.findLast(w => w.length > 2 && names.some(n => like(w, wordsOf(n)[0]))); return found ? "sem " + names.find(n => like(found, wordsOf(n)[0]))!.toLowerCase() : whole })
/** "Sem cebola em vez de sem tomate" and "falei sem tomate, não sem cebola": what the last words name is not left out. "Não, sem cebola" is. */
function unsaidAgain(text: string) {
  const what = `(?:(?!${stops}(?![\\p{L}]))[\\p{L}]+(?: +|(?=[^\\p{L}]|$)))+`
  const said = text.replace(new RegExp(`(?<![\\p{L}])(?:em vez de|ao inv[eé]s de|no lugar de) (?:ser |vir |ir )?(?:sem|tirar) ${what}`, "giu"), "")
  const denied = new RegExp(`(?<![\\p{L}])(?:e )?n[aã]o (?:era |[eé] |foi )?sem ${what}`, "giu")
  return said.replace(denied, (whole, at: number) => /(?<![\p{L}])sem(?![\p{L}])/iu.test(said.replace(denied, "")) && at > 0 ? "" : whole)
}

/**
 * Two lines of one product that were asked for together: in "dois cachorros sem milho, um sem ervilha e
 * 2 cocas" the first words are about both, and in "2 cachorros e 2 cocas, os dois sem milho" the last ones are.
 */
function ofThePair(spoke: string[] | null, adds: Decision["edits"], products: MenuItem[], text: string): string[] | null {
  if (!spoke) return spoke
  const out = [...spoke], said = flat(text), tail = /^(.+?) [oa]s (dois|duas|tres|quatro|[2-4])(?: [a-z]+)? ((?:sem|com) .+)$/.exec(said)
  for (const product of new Set(adds.map(e => products[e.product! - 1]))) {
    const lines = adds.flatMap((e, i) => products[e.product! - 1] === product ? [i] : []), total = lines.reduce((n, i) => n + (adds[i].quantity ?? 0), 0)
    if (!product || lines.length !== 2) continue
    const units = unitsOf(product, tail ? tail[1] : text), [head, one] = units
    if (!head || head.quantity !== total) continue
    if (tail) {
      const off = plainlyOff(product, tail[3])
      // "Os dois" may be of another sandwich there, unless the form has it on these two alone.
      const others = adds.filter((e, i) => !lines.includes(i) && plainlyOff(products[e.product! - 1], tail[3]).length), agreed = lines.every(i => off.every(n => adds[i].without.includes(n))) && !others.some(e => off.some(n => e.without.includes(n)))
      if (units.length === 1 && quantityReply(tail[2]) === total && off.length && (!others.length || agreed)) for (const i of lines) out[i] = [...head.words, tail[3]].join(" ")
      continue
    }
    const off = plainlyOff(product, head.words.join(" "))
    if (units.length !== 2 || !off.length || !/^(um|uma|1x?) (?:deles |delas )?(?:tambem |vai |e )?(sem|com) /.test(one.words.join(" ")) || off.some(n => one.words.some(w => like(w, wordsOf(n)[0])))) continue
    // The one that goes without more, or the last.
    const more = adds[lines[0]].without.length > adds[lines[1]].without.length ? 0 : 1
    if (adds[lines[more]].quantity !== one.quantity) continue
    out[lines[more]] = [...head.words, ...one.words].join(" ")
    out[lines[1 - more]] = head.words.join(" ")
  }
  return out
}

/**
 * The words of each item, by what they name and not only by their place: in "dois x-duplo e duas batatas, um dos lanches sem
 * maionese" the last words are of a burger. Null when some cannot be told.
 */
function aligned(spoke: string[] | null, adds: Decision["edits"], products: MenuItem[]): string[] | null {
  if (!spoke || adds.length < 2) return spoke
  const wanted = adds.map(e => products[e.product! - 1]), named = spoke.map(s => namedIn(s, products).filter(p => wanted.includes(p)))
  const told = adds.map((e, i) => wanted[i] ? [...e.without, ...e.extras.flatMap(x => wanted[i].extras[x.extra - 1]?.label ?? [])].map(n => wordsOf(n)[0]) : []), hits = (i: number, s: string) => told[i].filter(n => wordsOf(s).some(w => like(w, n))).length
  if (spoke.every((s, i) => (!named[i].length || named[i].includes(wanted[i])) && !spoke.some((other, j) => j !== i && wanted[j] === wanted[i] && hits(i, other) > hits(i, s) && hits(j, s) >= hits(j, other)))) return spoke
  const out: string[] = [], pairs = adds.flatMap((_, i) => spoke.map((s, j) => ({ i, j, score: (named[j].includes(wanted[i]) ? 4 : named[j].length ? -100 : 1) + 8 * hits(i, s) - (takenOff(s).length && !adds[i].without.length ? 3 : 0) }))).sort((x, y) => y.score - x.score || x.i - y.i || x.j - y.j)
  const used = new Set<number>()
  for (const { i, j, score } of pairs) if (score > -50 && out[i] === undefined && !used.has(j)) { out[i] = spoke[j]; used.add(j) }
  return used.size === adds.length ? out : null
}

function lineChecks(product: MenuItem, line: LiveLine, own: string, verify: boolean): Check[] {
  const issues = verify ? lineMismatches(product, line, own) : []
  for (const label of new Set(fixedIngredients(product, line.changes, own))) {
    // A fixed ingredient takes precedence if another half allows its removal.
    const i = issues.findIndex(issue => issue.kind === "ingredient" && issue.label === label)
    if (i >= 0) issues.splice(i, 1)
    issues.push({ kind: "fixed", label })
  }
  return issues.map(issue => ({ ...issue, id: randomUUID(), productId: product.id, name: product.name, line: line.id }))
}

export const checkQuestion = (check: Check): Answer => ({ asked: "check", ...words.clarify(check) })

/** Resolve only the pending detail. No prices, product indices or arbitrary edits come from the reply. */
export function clarify(cart: LiveCart, text: string, choice: string | null, { products, menu }: Sale): Answer | undefined {
  const review = cart.review!, check = review.checks[0], repeat = () => checkQuestion(check)
  const hand = (): Answer => ({ hand: "Detalhe do pedido para conferir", body: words.handoff })
  const product = products.find(p => p.id === check.productId)
  if (!product || menu.version !== review.version) return hand()
  const said = plain(text), offered = words.clarify(check).choices
  const picked = offered.find(c => choice ? c.id === choice : plain(c.title) === said)
  if (choice && !picked || !choice && /[?？❓❔]/u.test(text)) return repeat()
  if (picked?.id === taps.human.id) return hand()
  const yes = picked?.id.endsWith(":yes"), no = picked?.id.endsWith(":no")
  if (check.kind === "quantity") {
    const count = yes ? check.expected : no ? check.actual : quantityReply(text)
    const units = check.split && yes ? check.actual : count
    if (units === undefined || units === 0 && check.actual) return repeat()
    if (check.split && units !== check.actual) return hand()
    if (cart.lines.reduce((n, l) => n + l.quantity, 0) - check.actual + units > unitsLimit) return { hand: "Pedido grande", body: words.large }
    if (!check.actual && units) cart.lines.push({ id: randomUUID(), productId: product.id, name: product.name, quantity: units, changes: {} })
    else if (!check.split && check.actual) cart.lines.find(l => l.productId === product.id)!.quantity = units
  } else {
    const line = cart.lines.find(l => l.id === check.line && l.productId === product.id)
    if (!line) return hand()
    const changes = line.changes
    const leave = /^nao$|^(?:nao |nem )?(?:precisa|deixa)(?: (?:nao|deixa|assim|mesmo|como|ta|esta|quieto|obrigad[oa]))*$/.test(said)
    const keep = check.kind === "ingredient" && leave || /^(?:pode )?(?:manter|deixar)(?: o| a)?(?: ingrediente)?$/.test(said)
    if (check.kind === "fixed" || check.kind === "ingredient") {
      const label = plain(check.label)
      const withIt = keep || said === "com " + label || said === "manter " + label || said === "pode deixar " + label
      const without = said === "sem " + label || said === "tirar " + label || said === "tira " + label
      if (check.kind === "fixed") {
        if (without || said === "nao") return hand()
        if (!yes && !withIt) return repeat()
      } else if (yes || without) changes["-" + check.label] = "remove"
      else if (!no && !withIt) return repeat()
    } else if (check.kind === "extra") {
      const key = "+" + check.label
      if (yes || said === "com " + plain(check.label) || said === plain(check.label) + " extra" || said === plain(check.label) || /^(sim|isso|pode|quero|inclui|incluir|coloca|pode incluir|pode colocar)$/.test(said))
        changes[key] = check.whole ? "inteira" : String(check.count)
      else if (no || leave || said === "sem adicional" || said === "sem " + plain(check.label)) delete changes[key]
      else return repeat()
    } else if (check.kind === "option") {
      const only = check.options.filter(o => wordsOf(o.title).some(w => w.length > 3 && !wordsOf(check.options.find(x => x !== o)!.title).includes(w) && wordsOf(said).some(s => like(s, w))))
      const chosen = yes || /^(1|a primeira|primeira)$/.test(said) ? check.options[0] : no || /^(2|a segunda|segunda)$/.test(said) ? check.options[1] : only.length === 1 ? only[0] : undefined
      if (!chosen) return repeat()
      for (const key of check.drop) delete changes[key]
      Object.assign(changes, chosen.set)
    } else if (check.kind === "flavour") {
      const flavours = said.replace(/\b(?:meia|meio|metade|e|de)\b/g, " ").replace(/\s+/g, " ").trim(), group = product.groups.find(g => g.halves)
      // "Então só calabresa e atum, meio a meio" says it all, whatever was offered.
      const named = !picked && group && !/\b(sem|nao|com)\b/.test(said) ? flavoursIn(group, text).filter(o => !o.stockOut) : [], rest = named.reduce((s, o) => s.replace(" " + flat(o.label) + " ", " "), " " + flat(text) + " ").split(" ").filter(Boolean)
      if (named.length && named.length <= 2 && !check.without.length && rest.every(w => courtesy.has(w) || /^(e|entao|so|meia|meio|metade|a|cada|de|inteira|toda|sabor|sabores)$/.test(w)) && (named.length === 2 || !/\b(meia|meio|metade)\b/.test(said))) halfKeys.forEach((key, i) => { changes[key] = (named[i] ?? named[0]).label })
      else       if (yes || flavours === plain(check.flavours.join(" ")) || (check.flavours.length <= 2 && /^(1|a primeira|primeira)$/.test(said))) {
        if (check.flavours.length > 2) return hand()
        halfKeys.forEach((key, i) => { changes[key] = check.flavours[i] ?? check.flavours[0] })
        // A different half can introduce an ingredient that was absent from the original recipe.
        if (check.without.length) {
          const remaining = review.checks.slice(1).filter(c => !(c.kind === "fixed" || c.kind === "ingredient") || c.line !== line.id)
          review.checks = [check, ...lineChecks(product, line, "sem " + check.without.join(" "), true), ...remaining]
        }
      } else if (!no && flavours !== plain(check.current.join(" ")) && !(check.flavours.length <= 2 && /^(2|a segunda|segunda)$/.test(said))) return repeat()
    }
  }
  review.checks.shift()
  if (review.checks.length) return checkQuestion(review.checks[0])
  delete cart.review
  delete cart.asked
  delete cart.before
}

/** The next thing missing in the items, with the product back on the same menu the customer will be charged from. */
function itemsAnswer(cart: LiveCart, { menu, products }: Sale): Answer | null {
  if (!cart.lines.length) return { body: words.items, asked: "items", choices: [taps.menu] }
  for (const line of cart.lines) {
    const item = products.find(p => p.id === line.productId)
    const drop = () => { cart.lines = cart.lines.filter(l => l !== line) }
    if (!item) { drop(); return { body: words.changed(line.name), asked: "items" } }
    const defaults = initialChoices(item, menu.items)
    for (const group of item.groups) {
      if (group.options.some(o => line.changes["#" + o.id])) continue
      for (const option of group.options) {
        const key = "#" + option.id
        if (defaults[key]) line.changes[key] = defaults[key]
      }
    }
    let prepared
    try { prepared = prepare(item, withRemovals(line.changes, item.missing), true, menu.items) } catch (error) {
      const limit = error instanceof Error && error.message.includes("Limite")
      drop()
      return { body: words.refusedItem(limit ? `${item.name} aceita menos opções do que isso.` : `Uma opção de ${item.name} mudou.`), asked: "items" }
    }
    if (prepared.missing.length) {
      const group = item.groups.find(g => g.label === prepared.missing[0])
      return group ? { body: words.choose(item.name, group.label, group.options.filter(o => !o.stockOut).map(o => o.label)), asked: "choice",
        // A tap picks one thing. Halves and several units are written.
        ...(group.halves || (group.max ?? 1) > 1 ? {} : { choices: taps.say(group.options.filter(o => !o.stockOut).map(o => o.label)) }) } : { body: words.lost, hand: "Combo com opções" }
    }
  }
  return null
}

const bare = (street: string) => plain(street).replace(/^(rua|r|avenida|av|travessa|tv|estrada|est) /, "")
/** A phone may be off by a street or two, and a number on the map is often an estimate. */
const farMetres = 500
/** Whether the map knows the written address and it is nowhere near the location. What the map does not know proves nothing. */
async function farApart(point: Point, address: LiveAddress) {
  const street = bare(address.street), find = async (query: string) => (await lookup({ action: "search", query, number: address.number }) ?? []).filter(r => bare(r.street) === street)
  const exact = await find(address.street + " " + address.district), doors = address.number === "S/N" ? [] : (await confirmed(exact, address.number)).filter(r => r.number && r.source !== "ambiguous")
  if (doors.some(d => metresBetween(d.point, point) <= farMetres)) return false
  if ([...await streetsWithin(point, farMetres)].some(name => bare(name) === street)) return doors.length === 1
  return exact.length > 0 || (await find(address.street)).length > 0
}

/**
 * The doors with this number, among streets of the same name. When the map knows the one street but not the number, Google
 * is asked, if the owner saved its key and left the search on (owner decision, 2026-12-27). It gets the address alone.
 */
export async function doorsOf(named: AddressMatch[], number: string, ask: typeof withGoogle = withGoogle) {
  const exact = (rows: AddressMatch[]) => rows.filter(r => r.number && r.source !== "ambiguous"), doors = exact(await confirmed(named, number))
  if (doors.length || named.length !== 1 || named[0].source || !/^\d/.test(number)) return doors
  return exact(await ask(named, number))
}

/** Finds the door, before any transaction: it reads files and other tables, and may ask Google for a missing number. */
export async function resolvePlace(cart: LiveCart): Promise<Answer | null> {
  if (cart.type !== "Delivery") return null
  const plan = await deliveryPlan(), address = cart.address
  if (!plan.version) return { body: words.lost, hand: "Entrega sem áreas configuradas" }
  // The team has settled it.
  if (cart.area && address?.street && address.number && (cart.area === "default" || plan.areas.some(a => a.active && a.id === cart.area))) return null
  if (cart.pin && cart.point) {
    if (cart.pin === "said" && address?.street && address.number && await farApart(cart.point, address)) return { body: words.where(address.street + ", " + address.number), asked: "where", choices: taps.where(pinKey(cart)) }
    if (!address?.street) {
      const problem = outOfReach(plan, cart)
      if (problem) return problem
      if (cart.near === undefined) {
        const [found] = await lookup({ action: "reverse", point: cart.point }) ?? []
        if (!found?.street) return { body: words.located, asked: "address" }
        cart.near = { street: found.street, district: found.district, city: found.city }
      }
      if (cart.near) return { body: words.near(cart.near.street, cart.near.district), asked: "near", choices: taps.near(pinKey(cart)) }
    }
  }
  if (!address?.street) return { body: words.street, asked: "address" }
  if (!address.number) return { body: words.number(address.street), asked: "number", choices: taps.say(["Sem número"]) }
  if (!plan.areas.some(a => a.active)) return address.district ? null : { body: words.street, asked: "address" }
  if (!cart.point) {
    const rows = address.number === "S/N" ? [] : await lookup({ action: "search", query: address.street + " " + address.district, number: address.number }) ?? []
    const street = bare(address.street), named = rows.filter(r => bare(r.street) === street)
    const doors = await doorsOf(named, address.number)
    const districts = [...new Set(named.map(r => r.district + " · " + r.city))]
    if (districts.length > 1) return { body: words.district(address.street, [...new Set(named.map(r => r.district))].slice(0, 4)), asked: "district", choices: taps.say([...new Set(named.map(r => r.district))].slice(0, 4)) }
    if (doors.length !== 1) return { body: words.pin, asked: "pin", choices: [taps.human] }
    cart.point = doors[0].point
    cart.address = { ...address, street: doors[0].street, district: doors[0].district, city: doors[0].city }
  }
  return outOfReach(plan, cart)
}

/** Null when the point is in exactly one area. */
function outOfReach(plan: DeliveryPlan, cart: LiveCart): Answer | null {
  const place = areaAt(plan, { areas: {} }, cart.point ?? null)
  if ("area" in place) return null
  if (place.problem.includes("limite")) return { body: words.borderline, hand: "Endereço no limite entre duas áreas" }
  dropPlace(cart)
  delete cart.type
  return { body: words.outside, asked: "address", choices: [{ ...taps.pickup, title: "Quero retirar" }, taps.human] }
}

const addressLine = (a: LiveAddress) => [a.street, a.number, a.complement, [a.district, a.city].filter(Boolean).join(" · ")].filter(Boolean).join(", ")

export type Priced = { order: NewRestaurantOrder; agreed: Agreed; summary: string; totalCents: number; when: number; pay: string; /** To be paid before it becomes an order. */ ahead?: Ahead }
/**
 * The next question, or the whole order priced by the same rules as the counter. It writes nothing. Run once for the
 * summary and again for the confirmation, in the transaction that creates the order.
 */
const isCard = (m: Pick<PayOption, "category">) => ["credit", "debit", "card"].includes(m.category)
/** The options a word may mean. "Pix" alone does not say whether now or at the door. */
export function askedAbout<T extends Pick<PayOption, "category" | "ahead"> & { base?: string }>(text: string, options: T[]): T[] {
  const said = normalize(text)
  return /\bpix\b/.test(said) ? options.filter(m => m.category === "pix") : /\b(cartao|credito|debito)\b/.test(said) ? options.filter(m => m.ahead === "card" || (isCard(m) && (/\bcartao\b/.test(said) || !m.base || said.includes(normalize(m.base))))) : options
}

/** The one way to pay that the words name, and the change for it. Nothing when they name two, none, or leave a choice. */
export function said<T extends Pick<PayOption, "category" | "ahead"> & { base?: string }>(text: string, options: T[]): { method: T; tender?: number | "exact" } | null {
  const words = normalize(text), kinds = [/\bdinheiro\b|\btroco\b|\bem especie\b/, /\bpix\b/, /\bcredito\b/, /\bdebito\b/].filter(kind => kind.test(words)).length
  if (kinds !== 1 || /\b(nao|sem) (tenho |aceit\w* |quero |e )?(dinheiro|pix|credito|debito)\b|\bcartao\b.*\bdinheiro\b|\bdinheiro\b.*\bcartao\b/.test(words)) return null
  if (!/\b(pix|credito|debito)\b/.test(words)) {
    const method = options.find(m => m.category === "cash"), note = /\btroco\s+(?:(?:p(?:a?ra)?|pro|de)\b\s*\/?\s*)?(?:uma? )?(?:nota )?(?:de )?(?:r\$\s*)?(\d{1,4}(?:[.,]\d{2})?)\b/.exec(words.replace(/p\/\s*/g, "para ")) ?? /\bdinheiro\b[^\d]{0,12}\b(?:nota de|com) (?:r\$\s*)?(\d{1,4}(?:[.,]\d{2})?)\b/.exec(words)
    if (!method) return null
    const given = /\b(sem troco|nao precisa de troco|trocado|certinho)\b/.test(words) ? "exact" as const : note ? tenderOf(note[1]) : null
    return { method, ...(given === null ? {} : { tender: given }) }
  }
  // "Crédito na entrega" leaves out paying by card now, and the form is not asked which.
  const door = /\b(na (entrega|retirada|hora)|no (local|balcao)|ao receber|quando (cheg|receb|retir|busc|entreg)\w*)\b/.test(words) && !/\b(agora|ja|adiantado|antes|online|link)\b/.test(words)
  const some = askedAbout(text, options).filter(m => !door || !m.ahead)
  return some.length === 1 && !whenUnsaid(text, options).length ? { method: some[0] } : null
}

/** The same Pix or card both now and at the door, when they did not say which. */
function whenUnsaid<T extends Pick<PayOption, "category" | "ahead"> & { base?: string }>(text: string, options: T[]): T[] {
  const said = normalize(text)
  if (!/\b(pix|cartao|credito|debito)\b/.test(said) || /\b(agora|ja|adiantado|antes|online|link|quando|cheg\w*|receb\w*|na hora|no local|na (entrega|retirada)|la|ai na)\b/.test(said)) return []
  const some = askedAbout(text, options)
  return some.some(m => m.ahead) && some.some(m => !m.ahead) ? some : []
}

type Shown = Pick<PayOption, "id" | "name" | "category" | "ahead"> & { label?: string; base?: string }
/** The kind of order may have been told in the same message, after the options were read. */
const labels = (options: Shown[], type?: LiveCart["type"]) => options.map(m => ({ id: m.id, name: (m.label ?? m.name).replace(/ ao receber$/, type === "Delivery" ? " na entrega" : type === "Pickup" ? " na retirada" : "$&") }))
export const payQuestion = (options: Shown[], type?: LiveCart["type"]): Answer => ({ asked: "payment", choices: taps.pay(labels(options, type)),
  body: options.length > 1 && options.every(m => isCard(m) && !m.ahead) ? words.card(labels(options, type).map(m => m.name.toLowerCase())) : words.method(labels(options, type).map(m => m.name.toLowerCase())) })
/**
 * Now or on delivery first, and only then how (owner decision, 2026-12-27): WhatsApp shows three buttons, and more become a
 * list to open. Without a provider there is only one question.
 */
export function askPayment(options: Shown[], type: LiveCart["type"], door = false): Answer {
  const now = options.filter(m => m.ahead), later = options.filter(m => !m.ahead), where = type === "Delivery" ? "na entrega" : type === "Pickup" ? "na retirada" : "ao receber"
  if (!now.length || !later.length || later.length === 1) return payQuestion(options, type)
  const names = later.map(m => ({ id: m.id, name: m.base ?? m.name }))
  if (door) return { asked: "payment", choices: taps.pay(names), body: words.methodAt(where, names.map(m => m.name.toLowerCase())) }
  return { asked: "payment", choices: [...taps.pay(labels(now)), taps.door(where[0].toUpperCase() + where.slice(1))], body: words.method([...labels(now).map(m => m.name.toLowerCase()), where]) }
}

export const pickQuestion = ({ titles }: Doubt): Answer => ({ body: words.whichItem(titles.filter(t => t !== "Todos")), asked: "target", choices: taps.say(titles) })
/** The items an answer to that question means. */
export function picked({ titles, lines }: Doubt, text: string): string[] | null {
  const said = wordsOf(text).filter(w => !/^(o|a|os|as|de|do|da|dos|das|no|na|nos|nas|em|e|so|quero|pode|ser|por|favor|item)$/.test(w)), exact = titles.findIndex(t => flat(t) === flat(text))
  if (exact >= 0) return lines[exact]
  if (!said.length) return null
  if (said.every(w => /^(todos|todas|dois|duas|ambos|ambas|tudo)$/.test(w))) return titles.includes("Todos") && (!said.some(w => /^(dois|duas|ambos|ambas)$/.test(w)) || titles.length === 3) ? lines[titles.indexOf("Todos")] : null
  const found = titles.flatMap((t, i) => t !== "Todos" && (said.every(w => wordsOf(t).some(own => like(w, own))) || wordsOf(t).join("") === said.join("")) ? [i] : [])
  return found.length === 1 ? lines[found[0]] : null
}

export async function nextStep(tx: Tx, chat: Pick<WaChat, "phone" | "name">, cart: LiveCart, now: number, place: Answer | null = null): Promise<Answer | Priced> {
  if (cart.pick) return pickQuestion(cart.pick)
  if (cart.review) return checkQuestion(cart.review.checks[0])
  const current = await sale(tx), { menu } = current
  const items = itemsAnswer(cart, current)
  if (items) return items
  if (place) return place
  if (!cart.type) return { body: words.type, asked: "type", choices: [taps.delivery, taps.pickup] }
  const methods = await payOptions(tx, cart.type), method = methods.find(m => m.id === cart.method)
  if (!methods.length) return { body: words.lost, hand: "Nenhuma forma de pagamento para o WhatsApp" }
  if (!method) { delete cart.method; return askPayment(methods, cart.type, cart.door) }
  delete cart.door

  const phone = phoneKey(chat.phone)
  const known = await tx.customer.findFirst({ where: { phone, shared: false, mergedIntoId: null, anonymizedAt: null, status: { not: "archived" } }, select: { id: true, name: true, version: true } })
  const name = known?.name ?? cart.name ?? tidy(chat.name, 40)
  if (!/\p{L}{2}/u.test(name)) return { body: words.name, asked: "name" }

  const out = await unavailableIngredients(tx), plan = await deliveryPlan(tx), at = new Date(now).toISOString()
  const base: NewRestaurantOrder = { id: randomUUID(), menuVersion: menu.version, source: "WhatsApp", customer: name, ...(known ? { customerId: known.id, customerVersion: known.version } : {}),
    orderType: cart.type, status: "new", total: 0, createdAt: at, promisedAt: at,
    lines: cart.lines.map(line => ({ ...line, id: randomUUID(), stations: [] })), ...(cart.type === "Pickup" && !method.ahead ? { preferredMethod: method.method } : {}) }
  let priced
  try {
    priced = priceOrder(base, menu.items, false, out)
    await checkDraftStock(tx, priced.lines)
  } catch (error) {
    // Written for people: which item, and why.
    if (error instanceof MenuInvalid) return { body: words.refusedItem(error.message.replace(/ Confira o estoque\.$/, "")), asked: "items" }
    return { body: words.lost, hand: "Item ou opção inválida" }
  }
  const chosen = cart.area ? quoteArea(plan, cart.point, cart.area) : null
  const area = cart.type !== "Delivery" || !cart.address ? null : chosen && (chosen.area || (cart.area === "default" && !chosen.matches.length)) ? { area: { id: chosen.area?.id ?? "default", name: chosen.area?.name ?? "", minutes: chosen.minutes, feeCents: chosen.feeCents, minimumCents: 0 } } : areaAt(plan, { areas: {} }, cart.point ?? null)
  if (area && !("area" in area)) return { body: words.pin, asked: "pin", choices: [taps.human] }
  const feeCents = area ? area.area.feeCents : 0, areaId = area && area.area.id !== "default" ? area.area.id : null
  const { pricing } = await priceSale(tx, { source: "WhatsApp", orderType: cart.type, method: method.method, areaId, feeCents },
    pricedLines(priced.lines, menu.items, "WhatsApp"), known?.id ?? null, { codes: [], rewards: [], choices: [], cashback: 0 }, { at: now })
  const totals = pricing.priced, totalCents = totals.totalCents, cash = method.category === "cash"
  if (cash && cart.tender === undefined) return { body: words.change(totalCents), asked: "change", choices: [taps.exact] }
  const given = cash ? cart.tender === "exact" ? totalCents : cart.tender! : null
  if (given !== null && given < totalCents) { delete cart.tender; return { body: words.short(totalCents, given), asked: "change" } }
  if (given !== null && given > totalCents + 20_000) { delete cart.tender; return { body: words.tooMuch(totalCents), asked: "change" } }

  // Nothing to pay means no code to make.
  if (method.ahead && totalCents <= 0) { delete cart.method; return askPayment(methods.filter(m => !m.ahead), cart.type) }
  const prep = prepMinutes(base.lines, menu.items) + kitchenDelay(await kitchenLoad(tx), ticketStations(priced.lines)), readyAt = now + prep * 60_000
  const change = given !== null && given > totalCents ? given : null
  const order: NewRestaurantOrder = { ...base, total: totalCents / 100, promisedAt: new Date(readyAt).toISOString(),
    benefits: { codes: [], rewards: [], choices: [], cashback: 0, expectedCents: totalCents },
    ...(change && !area ? { notes: "Troco para " + reais(change) } : {}) }
  if (area) {
    const { reference, ...place } = cart.address!
    order.delivery = locate(plan, { phone, address: addressLine({ ...place, reference }).slice(0, 240), reference: reference.slice(0, 160), fee: "0", minutes: 45, collection: method.ahead ? "prepaid" : method.method,
      tendered: given === null ? "" : (given / 100).toFixed(2) }, cart.point, areaId ?? cart.area)
    try { deliveryData({ ...order, total: (totalCents - totals.feeCents + totals.feeDiscountCents) / 100 }, plan) } catch { return { body: words.lost, hand: "Endereço ou taxa para conferir" } }
  }
  const when = area ? readyAt + area.area.minutes * 60_000 : readyAt

  const lines = priced.lines.map((line, i) => {
    const said = cart.lines[i], item = menu.items.find(p => p.id === line.productId)!
    const details = [...new Set(line.parts.map(p => p.instruction).filter(text => !!text && !/^[\d.,]+ (un|g|ml|porção) · /.test(text)))]
    // Left out by the restaurant, not by the customer. They must see it before agreeing.
    const gone = missingRemovals(item, out).filter(n => !said.changes["-" + n])
    return [`• ${line.quantity}× ${line.name} · ${reais(pricing.lines[i].units * pricing.lines[i].unitCents)}`,
      ...details.filter(d => !gone.some(n => plain(d!) === "sem " + plain(n))).map(d => "   " + d), ...(gone.length ? [`   Hoje sem ${gone.join(", ").toLowerCase()}, em falta`] : []), ...(line.notes ? ["   Obs.: " + line.notes] : [])].join("\n")
  })
  const pay = method.ahead ? `Pagamento: ${method.name}, pelo Mercado Pago` : `Pagamento na ${area ? "entrega" : "retirada"}: ${method.base}` + (cash ? change ? `, troco para ${reais(change)} (${reais(change - totalCents)} de troco)` : ", sem troco" : "")
  // The name of a registered customer is for the team. Whoever writes sees only the name they use.
  const called = cart.name ?? tidy(chat.name, 40)
  const more = totals.discountCents || totals.feeDiscountCents || area
  const summary = [...lines, "",
    ...(more ? ["Itens: " + reais(totals.itemsCents)] : []),
    ...totals.applied.filter(a => a.itemCents + a.feeCents > 0).map(a => `${a.name}: -${reais(a.itemCents + a.feeCents)}`),
    ...(area ? ["Entrega: " + (feeCents ? reais(feeCents) : "grátis")] : []),
    `*Total: ${reais(totalCents)}*`,
    area ? "Entregar em: " + order.delivery!.address + (order.delivery!.reference ? " (" + order.delivery!.reference + ")" : "") : "Retirar no restaurante",
    pay, ...(called ? ["Nome: " + called] : [])].join("\n")
  // A longer one would be cut, and the total is at the end.
  if (summary.length > 3_500) return { body: words.large, hand: "Pedido grande" }
  const { address } = cart, card = method.ahead === "card"
  const ahead: Ahead | undefined = method.ahead && { card, menuVersion: menu.version, areaVersion: plan.version, when, details: { name, phone, kind: area ? "delivery" : "pickup", notes: "",
    lines: priced.lines.map((l, i) => ({ id: l.id, productId: l.productId!, name: l.name, quantity: l.quantity, changes: l.changes ?? {}, notes: l.notes ?? "", unitCents: pricing.lines[i].unitCents, without: [] })),
    place: area && address ? { street: address.street, number: address.number, complement: address.complement, district: address.district, city: address.city, cep: "", reference: address.reference, instructions: "", point: cart.point ?? null } : null,
    area: area ? { id: area.area.id, name: area.area.name, minutes: area.area.minutes } : null, method: { id: method.method, name: method.name, cash: false, prepay: true, first: true, ...(card ? { card } : {}) }, tenderedCents: null,
    itemsCents: totals.itemsCents, discountCents: totals.discountCents, feeCents: totals.feeCents, feeDiscountCents: totals.feeDiscountCents, cashbackCents: 0, totalCents, offers: totals.applied.map(a => ({ name: a.name, cents: a.itemCents + a.feeCents })),
    asked: { codes: [], rewards: [], cashback: 0 }, prep, travel: area?.area.minutes ?? 0, table: null } }
  return { order, summary, totalCents, when, pay, ahead, agreed: { menu, plan, at: now, readyAt: new Date(readyAt), arrival: area ? new Date(when) : null, heldUntil: null, contactPhone: phone } }
}
