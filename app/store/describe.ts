import type { StoreItem } from "../src/store/model.ts"
/** The choices of a line in words, from the menu on screen. */
export function choiceLines(changes: Record<string, string>, items: StoreItem[], productId: string): string[] {
  const label = (id: string) => { for (const i of items) for (const g of i.groups) for (const o of g.options) if (o.id === id) return o.label; return null }
  const pick = (item: StoreItem | undefined, own: [string, string][]) => { const map = Object.fromEntries(own), out: string[] = [], [a, b] = [map["1ª metade"], map["2ª metade"]]
    if (a && a === b) out.push("Inteira: " + a); else { if (a) out.push("½ " + a); if (b) out.push("½ " + b) }
    for (const [k, v] of own) { if (k === "1ª metade" || k === "2ª metade") continue
      if (k.startsWith("-")) out.push("Sem " + k.slice(1).toLowerCase()); else if (k.startsWith("+")) out.push("+ " + (/^\d+$/.test(v) ? (v === "1" ? "" : v + "× ") + k.slice(1) : k.slice(1) + (v === "inteira" ? "" : " na " + v)))
      else if (k.startsWith("#")) { const name = label(k.slice(1)); if (name) out.push((v === "1" ? "" : v + "× ") + name) } else out.push(k + ": " + v) }
    return item ? out.map(t => item.name + " · " + t) : out }
  const inner = new Map<string, [string, string][]>(), own: [string, string][] = []
  for (const [key, value] of Object.entries(changes)) { const part = /^@([^:]+):(.*)$/.exec(key); if (part) inner.set(part[1], [...inner.get(part[1]) ?? [], [part[2], value]]); else own.push([key, value]) }
  void productId
  return [...pick(undefined, own), ...[...inner].flatMap(([id, list]) => pick(items.find(i => i.id === id), list))]
}
