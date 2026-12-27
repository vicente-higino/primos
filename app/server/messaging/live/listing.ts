import type { MenuItem } from "../../../src/catalog.ts"
import { normalize } from "../../../src/search.ts"
import { spoken } from "./prices.ts"

const flat = (text: string) => normalize(text).replace(/[^a-z0-9]+/g, " ").trim(), wordsOf = (text: string) => flat(text).split(" ").filter(Boolean)
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}
/** "maio" is maionese, "chedar" is cheddar and "ovos" is ovo. */
function like(said: string, word: string) {
  if (said === word || said === word + "s" || (said.length >= 4 && word.startsWith(said))) return true
  return said[0] === word[0] && word.length >= 5 && said.length >= 4 && distance(said, word) <= (word.length >= 8 ? 2 : 1)
}
/** Which words of a name were written. Without the first, nothing was. */
function heard(said: string[], label: string) {
  const [first, ...others] = wordsOf(label)
  return first && said.some(w => like(w, first)) ? [first, ...others.filter(o => said.some(w => like(w, o)))] : []
}

/**
 * Whether the customer spoke of an add-on at all. Without this, one the model made up would be charged. "Queijo" where the
 * recipe has "Queijo ralado" is what already comes, and not a "Queijo prato" to pay for.
 */
export function mentioned(product: MenuItem, label: string, text: string) {
  const own = heard(wordsOf(text), label)
  if (!own.length) return false
  if (own.length === wordsOf(label).length || spoken(product.name, label, text).more) return true
  return ![...product.removable, ...product.parts.map(p => p.name)].some(name => flat(name) !== flat(label) && own.every(w => wordsOf(name).includes(w)))
}
/** Words that ask for something to be left out. Otherwise a removal the model made up would reach the kitchen. */
export const takesOff = (text: string) => /\b(sem|tir\w*|retir\w*|remov\w*|menos|nao|nada|so|somente|apenas|pur[oa]|sec[oa]|simples|troc\w*|alerg\w*)\b/.test(flat(text))

const quantities = new Set("um uma dois duas tres quatro cinco seis sete oito nove dez".split(" ")), beside = new Set("com c mais sem e de extra numero n".split(" "))
/** From here on it is about paying or delivering. "Rua do Milho" is no ingredient. */
const elsewhere = /^(rua|r|av|avenida|travessa|estrada|bairro|entreg\w*|pag\w*|cartao|credito|debito|pix|dinheiro|troco|retirad\w*|buscar|nome|endereco)$/
/** The words about each of the items, when they can be told apart. */
export function parts(text: string, count: number): string[] | null {
  const said = wordsOf(text), end = said.findIndex((w, i) => i > 0 && elsewhere.test(w)), own = end < 0 ? said : said.slice(0, end)
  if (count === 1) return [own.join(" ")]
  const cut: string[][] = []
  own.forEach((w, i) => { if (!cut.length || ((quantities.has(w) || /^\d{1,2}x?$/.test(w)) && !(i > 0 && beside.has(own[i - 1]) && own[i - 1] !== "e"))) cut.push([w]); else cut.at(-1)!.push(w) })
  return cut.length === count ? cut.map(c => c.join(" ")) : null
}

export type Listing = { keep: string[]; remove: string[]; /** One alone may be praise for what already comes. */ sure: boolean }
/**
 * "Linguiça com milho, maionese e batata" asks for those and nothing else (owner decision, 2026-12-27, for every product). It holds for what
 * comes free in the recipe: naming it has no other reason. "X-tudo com bacon e ovo" stays whole, since those are also sold
 * as add-ons, and whatever is sold as one is never taken off here.
 */
export function listed(product: MenuItem, part: string): Listing | null {
  const said = wordsOf(` ${flat(part)} `.replaceAll(` ${flat(product.name)} `, " "))
  if (said.some((w, i) => /^(mais|extras?|bastante|muit[oa]|caprich\w*|reforc\w*|dobro|troc\w*|lugar|complet[oa]s?|normal)$/.test(w) || (w === "tudo" && i > 0 && ["com", "c"].includes(said[i - 1])))) return null
  const wanted: string[] = []
  let off = false, opened = false, only = false
  for (const w of said) {
    if (/^(sem|tir\w*|retir\w*|menos|nao)$/.test(w)) off = true
    else if (/^(com|c)$/.test(w)) { off = false; opened = true }
    else if (/^(so|somente|apenas)$/.test(w)) { off = false; only = true }
    else if (!off) wanted.push(w)
  }
  // "Queijo prato" is not also "Queijo ralado".
  const whole = (name: string) => heard(wanted, name).length === wordsOf(name).length, names = [...new Set([...product.removable, ...product.extras.map(e => e.label)])]
  const spokenOf = (name: string) => heard(wanted, name).length > 0 && (whole(name) || !names.some(other => other !== name && wordsOf(other)[0] === wordsOf(name)[0] && whole(other)))
  const sold = (name: string) => product.extras.some(e => flat(e.label) === flat(name)), free = product.removable.filter(name => !sold(name)), named = free.filter(name => spokenOf(name))
  if (!named.length || named.length === free.length || !(named.length > 1 || only || opened)) return null
  return { keep: product.removable.filter(name => sold(name) || named.includes(name)), remove: free.filter(name => !named.includes(name)), sure: named.length > 1 || only }
}
