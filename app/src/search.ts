export function normalize(text: string) {
  return text.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
}

/** The words of a search. Each must be found somewhere, in any order. */
export function searchTerms(query: string) {
  return normalize(query).split(/\s+/).filter(Boolean)
}

/** Whether every term appears in the given texts. */
export function matchesAll(texts: (string | false | undefined)[], terms: string[]) {
  const hay = normalize(texts.filter(Boolean).join(" \u0001 "))
  return terms.every(term => hay.includes(term))
}
