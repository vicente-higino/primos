import { randomUUID } from "node:crypto"
import type { MenuItem } from "../../../src/catalog.ts"
import { normalize } from "../../../src/search.ts"
import { halfKeys, usesHalves } from "../../../src/recipes.ts"
import type { LiveLine } from "./cart.ts"
import { choicesOff, flat, like, plainlyOff, relishOff, takesBack, wordsOf } from "./listing.ts"
import { ordinal, spelled } from "./speech.ts"

/** Which items a correction may be about, when the words do not tell. `lines` is what each answer means. */
export type Doubt = { titles: string[]; lines: string[][] }
/** `last`: the items just spoken of, for "o outro" and "mais um desse". `loose`: nothing in the words named an item. */
export type Change = { lines: LiveLine[]; last: string[]; loose: boolean } | { doubt: Doubt }

const set = (words: string) => new Set(words.split(" "))
const numbers: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 }
export const numberOf = (word: string | undefined) => word === undefined ? undefined : Object.hasOwn(numbers, word) ? numbers[word] : /^\d{1,2}$/.test(word) && Number(word) > 0 ? Number(word) : undefined
const articles = set("o a os as"), glue = set("de do da dos das no na nos nas em ao aos por pelo pela para pra")
/** Said around a correction, and meaning nothing by itself. */
const around = set("digo nao e eh ah oi opa pera perai espera calma ops eita entao agora ai aliás alias mas so que na verdade pensando pensei bem melhor desculpa foi mal olha tambem por favor pf pfv pfvr ta errado eu queria tinha pedido mudei ideia ok sim isso amigo amiga moco moca viu tudo")
const corrects = /\b(na verdade|alias|pens(ando|ei|ar) (bem|melhor)|errad[oa]|ops|corrigindo|mudei de ideia|(nao|pera|perai|espera|calma)\b.*\b(faz|quero|sao|manda)|(nao|pera|perai|espera|calma|opa|ops|digo|quer dizer) (sao |so )?(\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez))\b/
const off = /^(sem|tir\w+|retir\w+|remov\w+|exclu\w+|menos)$/, dropping = /^(esquec(?:e|er|a|am)|cancel\w+|dispens\w+)$/, putting = /^(coloc\w+|bota\w*|poe|por|adicion\w+|acrescent\w+|inclu\w+|falt\w+)$/, keeping = /^(mant\w+|deix\w+|fic\w+)$/
const whole = /^(complet[oa]s?|normal|normais)$/
const kinds: [RegExp, RegExp][] = [[/^(lanches?|sanduiches?|hamburguer(es)?)$/, /^(sanduiches?|lanches?|hamburguer(es)?)/], [/^(bebidas?|refris?|refrigerantes?)$/, /^(bebidas?|refrigerantes?)/], [/^pizzas?$/, /^pizzas?/], [/^(batatas?|fritas|porc(ao|oes))$/, /^(batatas?|porcoes)/], [/^doces?$/, /^(doces?|sobremesas?)/]]

type Work = { lines: LiveLine[]; /** Units spoken of in this message, for "o outro". */ told: string[]; /** Those taken one by one, which another "um" is not about. */ apart: string[]; last: string[]; loose: boolean }
type Found = { lines: LiveLine[]; units?: number }
class Unread extends Error {}
class Unsure extends Error { doubt: Doubt; constructor(doubt: Doubt) { super(); this.doubt = doubt } }
const giveUp = (): never => { throw new Unread() }

const titleOf = (line: LiveLine) => {
  const { changes } = line, without = Object.keys(changes).filter(k => k.startsWith("-")).map(k => k.slice(1).toLowerCase()), chosen = [...new Set(Object.entries(changes).filter(([k]) => !/^[-+#]/.test(k)).map(([, v]) => v))].filter(v => !/^sem /i.test(v)), more = Object.keys(changes).filter(k => k.startsWith("+")).map(k => k.slice(1).toLowerCase())
  return [line.name.replace(/ \(?\d+ ?cm\)?$/, ""), chosen.join(" e "), without.length > 2 ? "sem " + without.slice(0, 2).join(", ") + "…" : without.length ? "sem " + without.join(" e ") : "", more.length ? "com " + more.join(" e ") : ""].filter(Boolean).join(" ").slice(0, 60)
}

/**
 * Reads a correction of the order in the cart without the model: "faz três", "só o primeiro sem cebola", "troca a coca por
 * guaraná". Every word has to be understood, or nothing is: null sends the message to be read whole. When only the item is
 * missing it comes back as a doubt, and the same words are read again with `only`, the items of the answer.
 */
export function change(cart: { lines: LiveLine[]; last?: string[] }, items: MenuItem[], text: string, only?: string[]): Change | null {
  if (!cart.lines.length || /[?？]/u.test(text)) return null
  const direct = normalize(text).replace(/[.!]+$/, "").trim()
  const quantity = /^(aumenta|diminui|reduz) (?:pra|para) (\d{1,2}|[a-z]+)(?: unidades?)?$/.exec(direct)
  if (quantity) {
    const count = numberOf(quantity[2]), line = cart.lines[0]
    if (cart.lines.length !== 1 || !count || count > 30 || (quantity[1] === "aumenta" ? count <= line.quantity : count >= line.quantity)) return null
    return { lines: [{ ...line, quantity: count }], last: [line.id], loose: true }
  }
  const size = /^(?:melhor|muda (?:o tamanho )?(?:pra|para)) (?:a )?([a-z]+)$/.exec(direct)
  const flavour = /^(?:muda|troca) (?:o )?sabor (?:pra|para|por) ([a-z]+(?: [a-z]+)*)$/.exec(direct)
  if (flavour || (size && !numberOf(size[1]) && cart.lines.some(l => l.changes[halfKeys[0]]))) return changePizza(cart.lines, items, size?.[1], flavour?.[1])
  const undo = /^(?:nao precisa mais d[oa] ([a-z ]+)|pode por ([a-z ]+) sim,? mudei de ideia)$/.exec(direct)
  if (undo) {
    const line = cart.lines[0], sign = undo[1] ? "+" : "-"
    if (cart.lines.length !== 1 || line.quantity !== 1) return null
    const keys = Object.keys(line.changes).filter(k => k.startsWith(sign) && flat(k.slice(1)) === flat(undo[1] ?? undo[2]))
    if (keys.length !== 1) return null
    const changes = { ...line.changes }
    delete changes[keys[0]]
    return { lines: [{ ...line, changes }], last: [line.id], loose: true }
  }
  // "Melhor, um com cebola e o outro sem": the last word is told by the first.
  text = text.replace(/\b(uma?) (com|sem) ([\p{L} ]+?),? e (?:[oa] )?(outr[oa]) (sem|com)[.! ]*$/iu, (whole, one, how, what, other, then) => how.toLowerCase() === then.toLowerCase() ? whole : `${one} ${how} ${what} e o ${other} ${then} ${what}`)
    // "A de atum troca por mussarela".
    .replace(/^(?:e )?([oa] (?:de )?[\p{L} -]+?) (?:troca|muda|vira) (?:por|pra|para) (?=\p{L})/iu, "troca $1 por ").replace(/^troca ([oa]) de /i, "troca $1 ").replace(/^(troca (?:[oa] )?)metade (?:de |do |da )?/i, "$1")
  // "Só um com ovo, o outro normal", of two that have it.
  const oneOnly = /^so (?:um|uma) (com|sem) ([a-z ]+?),? (?:e )?(?:[oa] )?outr[oa] (?:normal|complet[oa])[.! ]*$/.exec(normalize(text)), pairOf = cart.lines.filter(l => l.quantity === 2)
  if (oneOnly && pairOf.length === 1 && cart.lines.length === 1) {
    const [line] = pairOf, keys = Object.keys(line.changes).filter(k => /^[-+]/.test(k))
    if (keys.length !== 1 || keys[0][0] !== (oneOnly[1] === "com" ? "+" : "-") || flat(keys[0].slice(1)) !== flat(oneOnly[2])) return null
    const plain = { ...line, id: randomUUID(), quantity: 1, changes: Object.fromEntries(Object.entries(line.changes).filter(([k]) => k !== keys[0])) }
    return { lines: [{ ...line, quantity: 1 }, plain], last: [plain.id], loose: false }
  }
  // "É sem ervilha, não é sem milho" takes nothing of the second off.
  if (takesBack(text)) return null
  // "Um de cada sem cebola" is one of each item, and the longer rules share them out.
  if (/\b(?:um|uma|1) de cada\b.*\b(?:sem|com)\b/.test(normalize(text))) return null
  if (/^e (?:um|uma) (?:sem|com)\b/.test(normalize(text)) && cart.lines.some(l => l.quantity > 1)) return null
  text = text.replace(/^esqueci de (?:falar|avisar|dizer)[,: ]+(?=sem )/i, "")
  // "Tira um de cada".
  if (/^(?:tira|tirar|diminui|remove|menos) (?:1|um|uma) (?:de|em) cada(?: um| uma)?(?: por favor)?[.! ]*$/.test(spelled(text).trim()) && cart.lines.length > 1) return { lines: cart.lines.map(l => ({ ...l, quantity: l.quantity - 1 })).filter(l => l.quantity > 0), last: [], loose: false }
  const said = spelled(text).replace(/^esqueci(?: de)?[ ,]+(?=(?:inclu|adicion|acrescent|coloc|bota))/, "").replace(/\b((?:primeir|segund|terceir|ultim)[oa]) (?:lanche |item )?(?:vai sem|tira|sem)\b/g, "$1 sem").replace(/\b(?:igual|iguais) (?:a |ao |aos |as )?(?:ess[ea]s?|est[ea]s?|dess[ea]s?)\b/g, "desse"), work: Work = { lines: cart.lines.map(l => ({ ...l, changes: { ...l.changes } })), told: [], apart: [], last: [], loose: false }
  // "Não tira a cebola" is the opposite of "não, tira a cebola", and "tira tudo do x-tudo" is not the item.
  if (/\b(nao|nem) (?:precisa |e pra |e para |pode )?(tir|retir|remov|coloc|bot|poe|troc|mud|adicion|acrescent|volt|cancel|esquec|deix|faz|manda)/.test(said) || /\btudo\b/.test(said.replace(/\bx ?-?tudos?\b/g, "").replace(/\bcom tudo\b/g, ""))) return null
  try {
    const clauses = split(said)
    if (!clauses.length) return null
    const marked = corrects.test(flat(text)) || /^(so|somente|apenas) (um|uma|dois|duas|tres|quatro|cinco|\d{1,2})( mesmo)?$/.test(flat(text))
    let before: string[] | undefined
    for (const words of clauses) before = clause(work, items, words, { marked: marked || clauses.length > 1 && before !== undefined, only, before, cart, whole: clauses }) ?? before
    // "Esquece a pizza, mantém os lanches": whatever is kept must still be there, which `keep` has checked.
    const lines = joined(work.lines.filter(l => l.quantity > 0))
    if (JSON.stringify(lines.map(strip)) === JSON.stringify(cart.lines.map(strip)) && !clauses.some(c => keeping.test(c[0]) || whole.test(c.at(-1)!))) return null
    return { lines, last: work.last.filter(id => lines.some(l => l.id === id)), loose: work.loose }
  } catch (error) {
    if (error instanceof Unsure) return only ? null : { doubt: error.doubt }
    if (error instanceof Unread) return null
    throw error
  }
}
const bareName = (words: string[]) => words.filter(w => !articles.has(w)).join(" ")
const strip = ({ productId, quantity, changes, notes }: LiveLine) => [productId, quantity, Object.entries(changes).sort(), notes ?? ""]
/** Two lines of the same thing are one again, so the summary stays short. */
function joined(lines: LiveLine[]) {
  const kept: LiveLine[] = []
  for (const line of lines) {
    const alike = kept.find(k => JSON.stringify([k.productId, Object.entries(k.changes).sort(), k.notes ?? ""]) === JSON.stringify([line.productId, Object.entries(line.changes).sort(), line.notes ?? ""]))
    if (alike) alike.quantity += line.quantity
    else kept.push(line)
  }
  return kept
}

/** What of a recipe these words would leave out. Null when one of them is not an ingredient of it. */
export function leaves(p: MenuItem, list: string[]): string[] | null {
  const said = list.filter(w => !articles.has(w) && !/^(e|nem|sem|de)$/.test(w)), phrase = "sem " + said.join(" ")
  // "Molhos" may be either kind, and only the customer knows.
  if (!said.length || said.includes("molhos")) return null
  const names = [...new Set([...plainlyOff(p, phrase), ...relishOff(p, phrase)])], spoken = names.flatMap(wordsOf)
  return names.length && wordsOf(said.join(" ")).every(w => /^(molho|vinagrete|cr[ua]a?)$/.test(w) || spoken.some(o => like(w, o))) ? names : null
}

/** Never carry option IDs or removals across sizes, or overwrite two different flavours with one. */
function changePizza(lines: LiveLine[], items: MenuItem[], size?: string, flavour?: string): Change | null {
  const line = lines[0], pizza = items.find(p => p.id === line.productId)
  if (lines.length !== 1 || line.quantity !== 1 || !pizza || line.notes || !usesHalves(pizza)) return null
  const changes = { ...line.changes }
  if (Object.keys(changes).length !== 2 || !halfKeys.every(k => changes[k])) return null
  let next = pizza
  if (size) {
    const name = flat(pizza.name).replace(/ [a-z]+ \d+ ?cm$/, " " + size)
    const found = items.filter(p => p.category === pizza.category && flat(p.name).replace(/ \d+ ?cm$/, "") === name && usesHalves(p))
    if (found.length !== 1 || found[0] === pizza) return null
    next = found[0]
  }
  const choices = next.groups.filter(g => g.halves)
  if (choices.length !== 1) return null
  if (flavour) {
    const options = choices[0].options.filter(o => flat(o.label) === flat(flavour))
    if (options.length !== 1 || changes[halfKeys[0]] !== changes[halfKeys[1]] || changes[halfKeys[0]] === options[0].label) return null
    for (const key of halfKeys) changes[key] = options[0].label
  }
  if (!halfKeys.every(k => choices[0].options.filter(o => !o.stockOut && o.label === changes[k]).length === 1)) return null
  return { lines: [{ ...line, changes, productId: next.id, name: next.name }], last: [line.id], loose: true }
}

/** Cut at the punctuation, and at an "e" before what starts another change. */
function split(said: string): string[][] {
  const parts = said.split(/[,;.!\n]+/).map(p => p.replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean)).filter(p => p.length), out: string[][] = []
  for (const part of parts) {
    let from = 0
    part.forEach((w, i) => {
      const next = part[i + 1], after = part[i + 2]
      // "Um sem cebola e sem tomate" is one item.
      if (i > from && next && /^(e|mas)$/.test(w) && next !== "sem" && (off.test(next) || dropping.test(next) || putting.test(next) || keeping.test(next) || /^(outr[oa]s?|faz|troc\w+|mais)$/.test(next) || (numberOf(next) !== undefined && after !== undefined) || (articles.has(next) && after !== undefined && part.slice(i + 2).some(x => /^(sem|com)$/.test(x) || whole.test(x))))) { out.push(part.slice(from, i)); from = i + 1 }
    })
    out.push(part.slice(from))
  }
  return out.map(words => { let i = 0; while (i < words.length && around.has(words[i]) && !(words[i] === "so" && i + 1 < words.length && !around.has(words[i + 1]))) i++; const rest = words.slice(i); while (rest.length > 1 && /^(tambem|mesmo|pf|pfv|pfvr|ta|viu|ai)$/.test(rest.at(-1)!)) rest.pop(); return rest.join(" ").replace(/ por favor$/, "").split(" ").filter(Boolean) }).filter(words => words.length)
}

type Context = { marked: boolean; only?: string[]; /** The items of the clause before, which a bare list goes on about. */ before?: string[]; cart: { lines: LiveLine[]; last?: string[] }; whole: string[][] }
function clause(work: Work, items: MenuItem[], given: string[], c: Context): string[] | undefined {
  let words = given
  const product = (line: LiveLine) => items.find(p => p.id === line.productId) ?? giveUp()
  const live = () => work.lines.filter(l => l.quantity > 0)
  const byId = (ids: string[]) => ids.flatMap(id => live().find(l => l.id === id) ?? [])
  /** Takes some units of a line apart, so only they change. */
  const units = (line: LiveLine, count: number): LiveLine => {
    if (count > line.quantity) return giveUp()
    if (count === line.quantity) return line
    const apart = { ...line, id: randomUUID(), quantity: count, changes: { ...line.changes } }
    line.quantity -= count
    work.lines.splice(work.lines.indexOf(line), 0, apart)
    return apart
  }
  const touch = (lines: LiveLine[]) => { const ids = lines.map(l => l.id); work.told.push(...ids); work.last = ids; return ids }
  const unsure = (pool: LiveLine[], all = false): never => {
    const titles = pool.map(titleOf)
    // Two that read the same cannot be told apart by name, nor more than fit in a list.
    if (new Set(titles).size < titles.length || pool.length < 2 || pool.length > 8) return giveUp()
    throw new Unsure({ titles: all ? [...titles, "Todos"] : titles, lines: [...pool.map(l => [l.id]), ...(all ? [pool.map(l => l.id)] : [])] })
  }
  /** The item a change is about when no word names one. */
  const usual = (pool: LiveLine[], all = false): Found => {
    if (c.only) return { lines: byId(c.only).filter(l => pool.includes(l)) }
    if (pool.length === 1) { work.loose ||= live().length > 1; return { lines: pool } }
    return pool.length ? unsure(pool, all) : giveUp()
  }
  const total = (lines: LiveLine[]) => lines.reduce((sum, l) => sum + l.quantity, 0)

  /** The items some words point at, among those the change could be made to. Null when the words are about something else. */
  function refer(list: string[], pool: LiveLine[]): Found | null {
    const said = list.filter(w => !articles.has(w) && !glue.has(w) && !/^(so|somente|apenas|deles|delas|unidades?|cada)$/.test(w)), all = live()
    if (!said.length) return null
    const [first, ...rest] = said, at = ordinal(first)
    const among = rest.length ? named(rest, pool) : null
    if (rest.length && (at !== undefined || numberOf(first) !== undefined || /^(outr[oa]s?|todos|todas|ambos)$/.test(first)) && !among) return null
    const here = among?.lines ?? pool
    if (at !== undefined) {
      if (here.length === 1 && here[0].quantity > 1) return Math.abs(at) <= here[0].quantity ? { lines: here, units: 1 } : null
      const line = (rest.length ? here : all).at(at < 0 ? -1 : at - 1)
      return line && pool.includes(line) ? line.quantity > 1 && !rest.length && here.some(l => l !== line) ? unsure(here) : { lines: [line] } : pool.length > 1 ? unsure(pool) : null
    }
    if (/^outr[oa]$/.test(first)) {
      const told = work.told.length ? work.told : c.cart.last ?? [], left = here.filter(l => !told.includes(l.id))
      if (!told.length) return null
      return left.length === 1 ? { lines: left, units: 1 } : left.length ? unsure(left) : null
    }
    if (/^outr[oa]s$/.test(first)) { const told = work.told.length ? work.told : c.cart.last ?? [], left = here.filter(l => !told.includes(l.id)); return told.length && left.length ? { lines: left } : null }
    if (/^(todos|todas|ambos|ambas|tudo)$/.test(first)) return { lines: here }
    const count = numberOf(first)
    if (count !== undefined) {
      // "Dos dois" is both, and "dois sem cebola" of three is two of them.
      const free = here.filter(l => !work.apart.includes(l.id)), sum = total(free)
      if (count > 1 && (total(here) === count || (here.length === count && list.some(w => articles.has(w) || /^[dn]os$/.test(w))))) return { lines: here }
      if (free.length === 1) return count <= free[0].quantity ? { lines: free, units: count } : null
      return count === 1 && free.length > 1 && sum > 1 ? unsure(free) : null
    }
    if (/^(ess[ea]s?|est[ea]s?|dess[ea]s?|dest[ea]s?|mesm[oa]s?|igual|iguais|isso|disso)$/.test(first) && !rest.length) {
      const last = byId(c.cart.last ?? [])
      if (all.length === 1) return { lines: all }
      return last.length === 1 && pool.includes(last[0]) ? { lines: last } : pool.length > 1 ? unsure(pool) : { lines: pool }
    }
    return named(said, pool)
  }
  /** By the name on the menu, what was chosen in it, or its kind. */
  function named(said: string[], pool: LiveLine[]): Found | null {
    const kind = said.length === 1 ? kinds.find(([word]) => word.test(said[0])) : undefined
    const joinedName = said.join("").replace(/s$/, ""), exact = pool.filter(l => wordsOf(l.name).join("").replace(/s$/, "") === joinedName)
    const about = (l: LiveLine) => [...wordsOf(l.name), ...Object.entries(l.changes).filter(([k]) => !/^[-+#]/.test(k) && !((halfKeys as readonly string[]).includes(k) && !said.some(w => /^pizzas?$/.test(w)))).flatMap(([, v]) => wordsOf(v))]
    const found = exact.length ? exact : kind ? pool.filter(l => kind[1].test(flat(product(l).category)) || wordsOf(l.name).some(w => kind[0].test(w))) : pool.filter(l => said.every(w => w.length > 1 && about(l).some(own => like(w, own))) || wordsOf(l.name).join("").startsWith(joinedName) && joinedName.length > 3)
    if (!found.length) return null
    const plural = /s$/.test(said.at(-1)!) && !/s$/.test(wordsOf(found[0].name).join(""))
    if (found.length > 1 && !plural) {
      if (c.only) { const chosen = byId(c.only).filter(l => found.includes(l)); if (chosen.length) return { lines: chosen } }
      return unsure(found, true)
    }
    return { lines: found }
  }
  const pick = ({ lines, units: count }: Found) => {
    if (count === undefined) return lines
    const taken = lines.length === 1 ? units(lines[0], count) : giveUp()
    work.apart.push(taken.id)
    return [taken]
  }

  const without = (line: LiveLine, list: string[]) => leaves(product(line), list)
  /** An add-on of a line by its name. Never one the recipe already has, which is for the longer rules to settle. */
  const extra = (line: LiveLine, list: string[]): { label: string; count: number } | null => {
    const p = product(line), said = list.filter(w => !articles.has(w) && !/^(extras?|adiciona(l|is)|de|mais)$/.test(w)), count = numberOf(said[0]), name = (count === undefined ? said : said.slice(1)).join(" ").replace(/s$/, "")
    const found = p.extras.filter(e => flat(e.label).replace(/s$/, "") === name && !e.stockOut)
    if (found.length !== 1 || line.changes["+" + found[0].label] || (p.removable.some(r => wordsOf(r)[0] === wordsOf(found[0].label)[0]) && !list.some(w => /^(extras?|adicional|adicionais)$/.test(w))) || (count !== undefined && usesHalves(p))) return null
    return { label: found[0].label, count: count ?? 1 }
  }
  const named_ = (p: MenuItem, list: string[]) => { const name = list.filter(w => !articles.has(w) && numberOf(w) === undefined).join(" ").replace(/s$/, ""); return p.extras.some(e => flat(e.label).replace(/s$/, "") === name) }
  const back = (line: LiveLine, list: string[]): string[] | null => { const names = without(line, list); return names?.every(n => line.changes["-" + n]) ? names : null }
  type Act = { can: (line: LiveLine) => boolean; run: (line: LiveLine) => void }
  const leave = (list: string[]): Act => ({ can: l => !!without(l, list) || !!added(l, list), run: l => { const plus = added(l, list); if (plus) delete l.changes["+" + plus]; else for (const n of without(l, list)!) l.changes["-" + n] = "remove" } })
  /** "Tira o cheddar" of an add-on they had asked for takes the add-on off, before anything of the recipe. */
  const added = (line: LiveLine, list: string[]) => Object.keys(line.changes).filter(k => k.startsWith("+")).map(k => k.slice(1)).find(label => flat(label) === list.filter(w => !articles.has(w) && !/^(extras?|adicional|ess[ea]|aquel[ea])$/.test(w)).join(" "))
  const give = (list: string[], pay: boolean): Act => ({ can: l => !!back(l, list) || (pay && !!extra(l, list)), run: l => { const names = back(l, list); if (names) for (const n of names) delete l.changes["-" + n]; else { const e = extra(l, list)!; l.changes["+" + e.label] = usesHalves(product(l)) ? "inteira" : String(e.count) } } })
  const complete: Act = { can: l => product(l).removable.length > 0, run: l => { for (const k of Object.keys(l.changes)) if (k.startsWith("-")) delete l.changes[k] } }
  /** Reads "a cebola do x-egg" and "cheddar em um": the act first, and then whom it is for. */
  function acting(list: string[], act: (what: string[]) => Act, bare?: string[]): LiveLine[] {
    for (let i = list.length - 1; i > 0; i--) {
      if (!glue.has(list[i]) && list[i] !== "so") continue
      const what = act(list.slice(0, i).filter((w, at, all) => !(w === "so" && at === all.length - 1))), pool = live().filter(what.can)
      if (!pool.length) continue
      const found = refer(list.slice(i + 1), pool)
      if (!found) continue
      const lines = pick(found)
      if (!lines.every(what.can)) return giveUp()
      lines.forEach(what.run)
      return lines
    }
    const what = act(list), pool = live().filter(what.can)
    if (!pool.length) return giveUp()
    // It would be paid for, so another item that also takes it is reason enough to ask.
    const paid = pool.some(l => !back(l, list) && extra(l, list) && !added(l, list)) ? live().filter(l => named_(product(l), list)) : []
    if (!bare && !c.only && paid.length > 1) return unsure(paid)
    const { lines } = bare ? { lines: byId(bare).filter(what.can) } : usual(pool, true)
    if (!lines.length) return giveUp()
    lines.forEach(what.run)
    return lines
  }
  const remove = (found: Found) => { const lines = pick(found); for (const l of lines) l.quantity = 0; return lines }
  /** A product of the menu by its whole name, when it needs no choice. */
  const onMenu = (list: string[]): MenuItem | null => { const name = list.filter(w => !articles.has(w)).join("").replace(/s$/, ""), found = items.filter(p => [flat(p.name), flat(p.name).replace(/ \d+ ?(g|ml|cm|l)$/, "")].some(n => n.replaceAll(" ", "").replace(/s$/, "") === name)); return found.length === 1 && found[0].groups.every(g => g.defaultLabel || (g.min ?? 1) === 0) ? found[0] : null }
  const plus = (p: MenuItem, quantity: number) => { const line: LiveLine = { id: randomUUID(), productId: p.id, name: p.name, quantity, changes: {} }; work.lines.push(line); return [line] }

  // "Tira", with nothing after it, once they have said of what.
  if (words.length === 1 && (off.test(words[0]) && words[0] !== "sem" && words[0] !== "menos" || dropping.test(words[0]))) return touch(remove(usual(live())))

  // "Troca a coca por guaraná", "em vez da coca quero guaravita", "ops, era x-bacon".
  const trade = swapped(words)
  if (trade) {
    const [from, to] = trade, found = from ? half(from) ?? refer(from, live()) : { lines: c.only ? byId(c.only) : live() }
    if (!found || found.lines.length !== 1) return found && found.lines.length > 1 && !from ? unsure(found.lines) : giveUp()
    const [line] = pick(found), p = product(line), wanted = to.filter(w => !articles.has(w) && numberOf(w) !== 1)
    const same = p.groups.flatMap(g => g.options.filter(o => !o.stockOut && !/^sem /i.test(o.label) && flat(o.label) === wanted.join(" ")).map(option => ({ g, option })))
    const next = onMenu(wanted) ?? sibling(p, wanted)
    if (same.length === 1 && !next) { const { g, option } = same[0]; if (!g.halves && (g.max ?? 1) > 1) return giveUp(); 
      // One flavour of the two, and the other half stays.
      const keys = !g.halves ? [g.label] : from ? halfKeys.filter(key => flat(line.changes[key] ?? "") === bareName(from)) : line.changes[halfKeys[0]] === line.changes[halfKeys[1]] ? halfKeys : []
      if (!keys.length) return giveUp()
      for (const key of keys) line.changes[key] = option.label
      return touch([line])
    }
    if (!next || same.length) return giveUp()
    const kept = Object.entries(line.changes).filter(([k]) => k.startsWith("-") ? next.removable.includes(k.slice(1)) : k.startsWith("+") && next.extras.some(e => e.label === k.slice(1) && !e.stockOut))
    Object.assign(line, { productId: next.id, name: next.name, changes: next.id === p.id ? line.changes : Object.fromEntries(kept) })
    return touch([line])
  }
  /** The pizza that has this flavour, whole or in one half. */
  function half(from: string[]): Found | null { const lines = live().filter(l => halfKeys.some(key => flat(l.changes[key] ?? "") === bareName(from))); return lines.length > 1 ? unsure(lines) : lines.length ? { lines } : null }
  function sibling(p: MenuItem, wanted: string[]): MenuItem | null {
    // "Por uma pequena": the one of the same kind whose name has that word.
    const found = items.filter(i => i !== p && i.category === p.category && !i.groups.length && !p.groups.length && wanted.length === 1 && wanted[0].length > 3 && wordsOf(i.name).includes(wanted[0]) && wordsOf(i.name)[0] === wordsOf(p.name)[0])
    return found.length === 1 ? found[0] : null
  }

  // "Deixa só o x-tudo", "fica só com os lanches", "mantém os lanches".
  if (keeping.test(words[0]) && words.length > 1) {
    const list = words.slice(1).filter(w => w !== "com"), solo = list.some(w => /^(so|somente|apenas)$/.test(w)), of = list.filter(w => !/^(so|somente|apenas)$/.test(w))
    let found: Found | null = null
    if (!whole.test(of.at(-1)!)) try { found = refer(of, live()) } catch (error) { throw error instanceof Unsure ? new Unread() : error }
    if (found && found.units === undefined && !of.some(w => numberOf(w))) {
      if (!solo) return found.lines.every(l => l.quantity > 0) ? touch(found.lines) : giveUp()
      for (const l of live()) if (!found.lines.includes(l)) l.quantity = 0
      return touch(found.lines)
    }
  }
  if (words[0] === "pode" && words.length > 1) words = words.slice(1)

  if (off.test(words[0]) || dropping.test(words[0])) {
    const list = words.slice(1).filter((w, i) => !(i === 0 && w === "fora"))
    if (!list.length) return giveUp()
    // "Tira o refri" of a pizza has rules of its own.
    if (live().some(l => choicesOff(product(l), l.changes, "sem " + list.join(" ")).length)) return giveUp()
    // "Tira a batata" beside a portion of fries is not about the straw potato of the sandwich.
    const alone = list.filter(w => !articles.has(w)), portion = alone.length === 1 && live().some(l => wordsOf(l.name)[0] === alone[0]) && !live().some(l => product(l).removable.some(n => flat(n) === alone[0]))
    if (off.test(words[0]) && !portion && live().some(l => list.some((_, i) => without(l, list.slice(0, i + 1)) || added(l, list.slice(0, i + 1))))) return touch(acting(list, leave))
    if (words[0] === "sem" || words[0] === "menos") return giveUp()
    const found = refer(list, live())
    if (found?.units === undefined && found && numberOf(list.find(w => !articles.has(w))) === 1 && found.lines.length === 1) return touch(remove({ lines: found.lines, units: 1 }))
    return found ? touch(remove(found)) : giveUp()
  }
  if (/^volt\w+$/.test(words[0])) return touch(acting(words.slice(1).filter(w => w !== "com"), list => give(list, false)))

  // "Mais um", "mais um desse", "coloca mais dois x-bacon".
  const more = words.indexOf("mais")
  if (more >= 0 && more <= 1 && (more === 0 || putting.test(words[0]) || /^(quero|manda|faz|me)$/.test(words[0]))) {
    const count = numberOf(words[more + 1])
    // "Mais um igual, mas sem ovo": only the new one is without it.
    if (!count || c.whole.some(w => w !== given && /^(sem|com|so)$/.test(w[0]))) return giveUp()
    const list = words.slice(more + 2), named_ = onMenu(list), found = list.length && !named_ ? refer(list, live()) : null
    if (list.length && list.every(w => !/^(de|do|da|ess[ea]s?|dess[ea]s?|dest[ea]s?|igual|iguais|mesm[oa]|segund[oa]|primeir[oa]|ultim[oa]|terceir[oa])$/.test(w))) {
      // By its name it is one as it comes on the menu, whatever was asked of the first.
      if (named_) return touch(plus(named_, count))
      if (found?.lines.length === 1 && !Object.keys(found.lines[0].changes).some(k => /^[-+]/.test(k))) { found.lines[0].quantity += count; return touch(found.lines) }
      return giveUp()
    }
    const lines = found ? found.lines : list.length ? giveUp() : usual(live()).lines
    if (lines.length !== 1) return giveUp()
    if (!list.length) work.loose = true
    lines[0].quantity += count
    return touch(lines)
  }
  if (putting.test(words[0]) && words.length > 1) {
    const list = words.slice(1).filter(w => !/^(de|volta|novo)$/.test(w) || !words.includes("volta") && !words.includes("novo"))
    const count = numberOf(list[0]), p = onMenu(count === undefined ? list : list.slice(1))
    if (p) return touch(plus(p, count ?? 1))
    return touch(acting(list, what => give(what, true)))
  }

  // "Na verdade faz três", "são duas guaravitas", "muda pra um x-tudo só".
  const asks = words.filter(w => !/^(so|somente|apenas|mesmo|unidades?|total|ao|todo)$/.test(w)), verb = /^(faz|faca|sao|seriam?|era|eram|vai|vao|muda|deixa|quero|manda|bota)$/.test(asks[0]), rest = verb ? asks.slice(1).filter(w => !/^(ser|pra|para)$/.test(w)) : asks, count = numberOf(rest[0])
  if (count !== undefined && !rest.some(w => /^(sem|com|deles|delas)$/.test(w) || whole.test(w)) && (c.marked || (verb && asks[0] !== "quero" && asks[0] !== "manda"))) {
    const found = rest.length > 1 ? refer(rest.slice(1), live()) : usual(live())
    if (!found || found.lines.length !== 1 || found.units !== undefined) return found && found.lines.length > 1 ? unsure(found.lines) : giveUp()
    found.lines[0].quantity = count
    return touch(found.lines)
  }

  // "O outro sem molho", "um completo", "os dois sem molho", "o x-tudo sem cebola", or only "sem cebola".
  const cut = words.findIndex(w => /^(sem|com|menos)$/.test(w) || whole.test(w))
  if (cut >= 0) {
    const [head, tail] = [words.slice(0, cut).filter(w => !/^(quero|faz|manda|pode|ser|deixa|vai|vem|vir|ele|ela)$/.test(w)), words.slice(cut)]
    const act = whole.test(tail[0]) ? tail.length === 1 ? complete : giveUp() : tail[0] === "com" ? tail.length === 2 && tail[1] === "tudo" ? complete : give(tail.slice(1), true) : leave(tail.slice(1))
    if (!head.length) { const lines = act === complete ? usual(live().filter(act.can)).lines : acting(tail.slice(1), tail[0] === "com" ? list => give(list, true) : leave, undefined); if (act === complete) lines.forEach(act.run); return touch(lines) }
    const found = refer(head, live().filter(act.can)) ?? giveUp()
    // "Um x-tudo sem cebola" beside the one there is may well be another.
    if (head.length > 1 && numberOf(head[0]) === 1 && !/^(d?ess[ea]s?|deles|delas)$/.test(head[1]) && found.lines.length === 1 && found.lines[0].quantity === 1) return giveUp()
    const lines = pick(found)
    lines.forEach(act.run)
    return touch(lines)
  }
  // A list goes on: "tira a cebola, o tomate".
  if (c.before && words.length <= 8 && c.whole.some(w => off.test(w[0]))) return touch(acting(words, leave, c.before))
  return giveUp()
}

/** What is given up and what comes in its place. Without the first, it is the only item there is. */
function swapped(words: string[]): [from: string[] | null, to: string[]] | null {
  const at = (test: RegExp, from = 0) => words.findIndex((w, i) => i >= from && test.test(w))
  if (/^(?:troc\w+|muda|mudar|substitui|substituir)$/.test(words[0])) { const cut = at(/^(por|pelo|pela|pelos|pelas|pra|para)$/, 1); return cut > (/^mud/.test(words[0]) ? 1 : 0) && cut < words.length - 1 ? [cut === 1 ? null : words.slice(1, cut), words.slice(cut + 1)] : null }
  const said = words.join(" "), instead = /^(?:em vez|ao inves|no lugar) (?:de |d[oa]s? )?(.+?) (?:quero|coloca|bota|poe|manda|me ve) (.+)$/.exec(said) ?? null
  if (instead) return [instead[1].split(" "), instead[2].split(" ")]
  const after = /^(?:quero |coloca |bota |poe |manda )?(.+?) (?:em vez|ao inves|no lugar) (?:de |d[oa]s? )?(.+)$/.exec(said)
  if (after) return [after[2].split(" "), after[1].split(" ")]
  // "A coca pode ser pepsi", "a batata vai ser pequena".
  const becomes = /^(?:[oa]s? )(.+?) (?:pode ser|vai ser|agora e|muda pra|vira) (?:[oa] |uma? )?(.+)$/.exec(said)
  if (becomes) return [becomes[1].split(" "), becomes[2].split(" ")]
  if (words[0] === "era" && words.length > 1 && numberOf(words[1]) === undefined) return [null, words.slice(1).filter(w => w !== "pra" && w !== "para")]
  return null
}
