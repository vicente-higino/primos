import type { MenuItem } from "../catalog"
import { extraCount, halfKeys, initialChoices, prepare, usesHalves, type Choices } from "../recipes"
import { ChoiceGroup } from "../ui"
import { Picks } from "./Inputs"

/** One item of a simulated order, with the same option keys as a real order line. */
export type SimLine = { id: string; productId: string; quantity: number; changes: Choices }

export function startLine(item: MenuItem, items: MenuItem[], id: string): SimLine {
  const changes = initialChoices(item, items)
  // Single choices start on the default or the cheapest, so a product can be tried with one tap.
  const fill = (product: MenuItem, prefix: string) => {
    for (const g of product.groups) {
      if (!g.options.length) continue
      const first = g.defaultLabel ?? [...g.options].sort((a, b) => a.price - b.price)[0].label
      if (g.halves) for (const key of halfKeys) changes[prefix + key] ??= first
      else if ((g.max ?? 1) === 1) { if ((g.min ?? 1) > 0) changes[prefix + g.label] ??= first }
      else if (g.extraPrice === undefined) for (const o of g.options.slice(0, g.min ?? 1)) changes[prefix + "#" + o.id] ??= "1"
      else if ((g.min ?? 1) > 0 && !g.options.some(o => changes[prefix + "#" + o.id])) changes[prefix + "#" + g.options[0].id] = String(g.min ?? 1)
    }
  }
  fill(item, "")
  for (const c of item.components ?? []) { const child = items.find(i => i.id === c.productId); if (child) fill(child, "@" + child.id + ":") }
  return { id, productId: item.id, quantity: 1, changes }
}
export function lineProblem(line: SimLine, items: MenuItem[]) {
  const item = items.find(i => i.id === line.productId)
  if (!item) return "Item fora do cardápio."
  try { return prepare(item, line.changes, true, items).missing.length ? "Complete as opções." : "" } catch { return "Confira as opções e os limites." }
}

function Groups({ item, prefix, changes, set }: { item: MenuItem; prefix: string; changes: Choices; set: (part: Record<string, string | undefined>) => void }) {
  const only = (list: string[], all: string[], value: string) => set(Object.fromEntries(all.map(key => [key, list.includes(key) ? changes[key] ?? value : undefined])))
  const extras = item.extras.map(e => prefix + "+" + e.label), one = usesHalves(item) ? "inteira" : "1"
  return <>
    {item.groups.map(g => g.halves ? halfKeys.map(half => <ChoiceGroup key={g.label + half} label={half} maxButtons={12} value={changes[prefix + half] ?? g.defaultLabel ?? ""} options={g.options.map(o => [o.label, o.label] as const)} change={v => set({ [prefix + half]: v })} />)
      : (g.max ?? 1) === 1 ? <ChoiceGroup key={g.label} label={g.label} maxButtons={12} value={changes[prefix + g.label] ?? g.defaultLabel ?? ""} options={g.options.map(o => [o.label, o.label] as const)} change={v => set({ [prefix + g.label]: v })} />
      : <Picks key={g.label} label={`${g.label} (até ${g.max})`} options={g.options.map(o => ({ id: prefix + "#" + o.id, name: o.label }))} value={g.options.map(o => prefix + "#" + o.id).filter(k => changes[k])} change={list => only(list, g.options.map(o => prefix + "#" + o.id), "1")} />)}
    {item.limit > 0 && item.extras.length > 0 && extraCount(item, one) > 0 && <Picks label={`Adicionais (até ${item.limit})`} options={item.extras.map((e, i) => ({ id: extras[i], name: e.label }))} value={extras.filter(k => changes[k])} change={list => only(list, extras, one)} />}
  </>
}
export default function LineForm({ line, items, change }: { line: SimLine; items: MenuItem[]; change: (line: SimLine) => void }) {
  const item = items.find(i => i.id === line.productId)
  if (!item) return null
  const set = (part: Record<string, string | undefined>) => change({ ...line, changes: Object.fromEntries(Object.entries({ ...line.changes, ...part }).filter((e): e is [string, string] => e[1] !== undefined)) })
  return <div className="grid min-w-0 gap-3"><Groups item={item} prefix="" changes={line.changes} set={set} />
    {(item.components ?? []).map(c => { const child = items.find(i => i.id === c.productId); return child && (child.groups.length > 0 || child.extras.length > 0) && <fieldset key={c.productId} className="m-0 grid min-w-0 gap-3 border-0 border-s-4 border-solid border-rule p-0 ps-3"><legend className="sr-only">{child.name}</legend><b>{child.name}</b><Groups item={child} prefix={"@" + child.id + ":"} changes={line.changes} set={set} /></fieldset> })}</div>
}
