import type { MenuItem } from "./catalog.ts"
import { available, initialChoices, removableNames, type Choices } from "./recipes.ts"
import { normalize } from "./search.ts"

export type Candidate = { id: string; name: string; changes: Choices; removal?: string }
export type Suggestion = { quantity: number; options: Candidate[]; selected: string }
export type Proposal = { rows: Suggestion[]; warnings: string[]; question: string }

const numbers = new Map(Object.entries({ um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4,
  cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 }))
const words = (text: string) => normalize(text)
  .replace(/\bxis\b/g, "x").replace(/\bx[- ]?(tudo|egg|duplo|bacon|burguer)s?\b/g, "x $1")
  .replace(/\bhamburgueres\b/g, "hamburguer").replace(/\b(batata|pizza|lata|lanche|refrigerante)s\b/g, "$1")
  .replace(/\b(pequen[ao]|medi[ao]|grande)s\b/g, "$1")
  .replace(/[^a-z0-9]+/g, " ").trim()

// Matching is intentionally narrow. No prices, payment, customer details or raw message
// fragments become draft fields. A partial name never silently chooses a size.
export function suggestItems(message: string, items: MenuItem[]): Proposal {
  const rows: Suggestion[] = []
  const warnings = new Set<string>()
  const ask = "Pode confirmar os itens, as quantidades e as alterações que deseja?"
  const text = normalize(message).replace(/\bs\s*\/\s*(?=[a-z])/g, "sem ")
  if (/(?:^|\s)-\s*\d|\d[,.]\d/.test(text))
    return { rows, warnings: ["Confira a quantidade com o cliente."], question: ask }
  if (/\b(nao|cancela\w*|desist\w*|trocar|alerg\w*|atendente|humano|pessoa|ou)\b/.test(text))
    return { rows, warnings: ["Confirme a intenção do cliente com a equipe."], question: ask }
  const catalog = items.map(item => ({
    item, name: words(item.name), short: words(item.name.replace(/\s*\(?\d+\s*(cm|g|ml)\)?$/i, "")),
  }))
  for (const part of text.split(/[,;.!?+\n]|\be\b/)) {
    const phrase = words(part.replace(/\b(\d+)x\s+/g, "$1 ")).replace(/^(?:(?:oi|ola|fala chefe|boa noite|boa tarde|bom dia|por favor|eu|quero|queria|gostaria de|me manda|manda|pode mandar|vou querer)\b\s*)+/, "")
      .replace(/\s+(?:(?:ai )?(?:pfv|por favor)|pra retirada|para retirar|para viagem|pra viagem|para entrega)$/, "")
    if (!phrase) continue
    const first = phrase.split(" ")[0]
    const count = numbers.get(first) ?? (/^\d+$/.test(first) ? Number(first) : undefined)
    if (count !== undefined && (count < 1 || count > 99)) {
      warnings.add("Confira a quantidade com o cliente.")
      continue
    }
    const request = (count === undefined ? phrase : phrase.slice(first.length).trim()).replace(/^porcao de /, "")
    const [name, removal, ...extra] = request.split(" sem ")
    if (!name || extra.length || /^(sem|menos|retirar)\b/.test(name)) {
      warnings.add("Confira as alterações com o cliente.")
      continue
    }
    const exact = catalog.filter(p => p.name === name || p.short === name)
    const matches = exact.length ? exact : catalog.filter(p => p.name.startsWith(name + " ") ||
      (name === "lanche" && normalize(p.item.category) === "sanduiches"))
    if (!matches.length) {
      warnings.add("Há trechos sem correspondência. Confira a mensagem completa.")
      continue
    }
    const options: Candidate[] = []
    for (const { item } of matches) {
      if (!available(item, items)) continue
      const changes = initialChoices(item, items)
      const names = removal ? removableNames(item, changes).filter(n =>
        words(n) === removal || words(n).replace(/ cru[a]?$/, "") === removal) : []
      if (removal && names.length !== 1) continue
      if (removal) changes["-" + names[0]] = "remove"
      options.push({ id: item.id, name: item.name, changes, removal: names[0] })
    }
    if (!options.length) {
      warnings.add("Produto ou alteração indisponível. Combine outra opção com o cliente.")
      continue
    }
    if (rows.length >= 12)
      return { rows: [], warnings: ["Pedido longo. Revise os itens com a equipe."], question: ask }
    rows.push({ quantity: count ?? 1, options, selected: exact.length === 1 ? options[0].id : "" })
  }
  const unclear = rows.find(row => !row.selected)
  const question = unclear && unclear.options.length <= 4
    ? "Qual opção você prefere? " + unclear.options.map(o => o.name).join(" ou ") + "?"
    : ask
  return { rows, warnings: [...warnings], question }
}
