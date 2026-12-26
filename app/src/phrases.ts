import type { Station } from "./domain.ts"

/** What cooks are most often asked, by station. Packing and drinks have nothing to ask. */
const byStation: Partial<Record<Station, string[]>> = {
  Grill: ["Bem passado", "Ao ponto", "Cortar ao meio", "Molho à parte"],
  HotDog: ["Cortar ao meio", "Molho à parte"],
  Pizza: ["Bem assada", "Pouco assada", "Cortar em quadrados"],
  Fryer: ["Bem frita", "Sem sal", "Molho à parte"],
  Drinks: [], Packing: [],
}
export const orderPhrases = ["Mandar talheres", "Mandar sachês", "Embalar separado"]

/** The phrases for an item made at these stations. A station the restaurant created gets the ones that fit any food. */
export const itemPhrases = (stations: readonly Station[]) => [...new Set(stations.flatMap(s => byStation[s] ?? ["Cortar ao meio", "Molho à parte"]))].slice(0, 6)

const found = (phrase: string) => new RegExp(`(^|\\n|,)[^\\S\\n]*${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\S\\n]*(?=,|\\n|$)`, "i")
export const hasPhrase = (text: string, phrase: string) => found(phrase).test(text)

/** Adds a phrase after what was typed, or takes it out. Everything else stays as written. */
export function togglePhrase(text: string, phrase: string) {
  if (!hasPhrase(text, phrase)) return text.trim() ? text.trimEnd().replace(/,$/, "") + ", " + phrase : phrase
  return text.replace(found(phrase), (_, before: string) => before === "\n" ? "\n" : "").replace(/(^|\n)[^\S\n]*,[^\S\n]*/, "$1")
}

const table = /^Mesa \d{1,3}$/
export const isTable = (name: string) => table.test(name.trim())
