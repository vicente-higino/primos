import { useState } from "react"
import Button from "@mui/material/Button"
import SearchField from "./SearchField"
import { normalize } from "./search"
import type { Menu, MenuItem, Option } from "./catalog"
import GroupEditor, { type Use } from "./GroupEditor"
import ExtrasEditor from "./ExtrasEditor"
import { groupLimits, optionPrices } from "./menuGroups"
import { usesHalves } from "./recipes"
import { stationNames } from "./ticketLabels"
import { ChoiceGroup, Summary } from "./ui"

const money = (amount: number) => amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
const filters = [["all", "Todos"], ["linked", "Vinculados"], ["loose", "Sem vínculo"]] as const
const kinds = [["groups", "Grupos"], ["extras", "Adicionais"]] as const

/** One row: an option group or a product's add-ons. Linked ones are one row with every product that uses them. */
type Entry = {
  key: string; title: string; summary: string; options: Option[]; linked: boolean; products: MenuItem[]
  /** Pricing is per product: the same option may cost differently in each. */
  prices: Option[][]; halves: boolean; uses?: Use[]
}

function range(entry: Pick<Entry, "options" | "prices" | "halves">) {
  if (!entry.options.length) return ""
  if (entry.prices.some(list => optionPrices({ label: "", options: list }) !== optionPrices({ label: "", options: entry.prices[0] }))) return " · Preços diferentes por produto"
  const prices = entry.options.map(o => o.price), low = Math.min(...prices), high = Math.max(...prices)
  return " · " + (low === high ? money(low) : money(low) + " a " + money(high)) + (entry.halves ? " por metade" : "")
}

function groupEntries(items: MenuItem[]): Entry[] {
  const links = new Map<string, Entry>()
  const list: Entry[] = []
  for (const item of items) for (const group of item.groups) {
    const shared = group.linkId && links.get(group.linkId)
    if (shared) { shared.uses!.push({ item, group }); shared.products.push(item); shared.prices.push(group.options); continue }
    const count = group.options.length + (group.options.length === 1 ? " opção" : " opções")
    const entry: Entry = { key: "g" + (group.linkId ?? item.id + "\u0000" + group.label), title: group.label, options: group.options,
      summary: count,
      linked: !!group.linkId, products: [item], prices: [group.options], halves: !!group.halves, uses: [{ item, group }] }
    if (group.linkId) links.set(group.linkId, entry)
    list.push(entry)
  }
  return list
}

function extraEntries(items: MenuItem[]): Entry[] {
  const links = new Map<string, Entry>()
  const list: Entry[] = []
  for (const item of items.filter(p => p.extras.length)) {
    const shared = item.extrasLinkId && links.get(item.extrasLinkId)
    if (shared) { shared.products.push(item); shared.prices.push(item.extras); continue }
    const entry: Entry = { key: "e" + (item.extrasLinkId ?? item.id), title: item.name, options: item.extras,
      summary: item.extras.length + (item.extras.length === 1 ? " adicional" : " adicionais") + " · até " + item.limit,
      linked: !!item.extrasLinkId, products: [item], prices: [item.extras], halves: usesHalves(item) }
    if (item.extrasLinkId) links.set(item.extrasLinkId, entry)
    list.push(entry)
  }
  // Add-ons have no name of their own: the products that use them tell the rows apart.
  for (const entry of list) entry.title = entry.products.map(p => p.name).join(", ")
  return list
}

/**
 * Everything a search can match: names, products and their categories, ingredients, stations, prices and states.
 * Each typed word must be found somewhere, in any order.
 */
function words(entry: Entry) {
  const optionText = entry.options.flatMap(o => [o.label, ...o.parts.map(p => p.name), stationNames[o.station ?? o.parts[0]?.station ?? entry.products[0].station]])
  const prices = entry.prices.flat().flatMap(o => [money(o.price), o.price.toFixed(2).replace(".", ","), String(o.price)])
  const states = [entry.linked ? "vinculado" : "sem vínculo", entry.halves && "meio a meio por metade", entry.uses ? "grupo" : "adicional adicionais"]
  return normalize([entry.title, entry.summary, ...optionText, ...entry.products.flatMap(p => [p.name, p.category]), ...prices, ...states].filter(Boolean).join(" \u0001 "))
}

export default function GroupBoard({ menu, online, open }: {
  menu: Menu; online: boolean; open: (item: MenuItem, group: string) => void
}) {
  const items = menu.items
  const [kind, setKind] = useState<typeof kinds[number][0]>("groups")
  const [editing, setEditing] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<typeof filters[number][0]>("all")
  const all = (kind === "groups" ? groupEntries(items) : extraEntries(items))
    .map(entry => ({ ...entry, linked: entry.linked && entry.products.length > 1 }))
    .sort((a, b) => a.title.localeCompare(b.title, "pt-BR") || a.products[0].name.localeCompare(b.products[0].name, "pt-BR"))
  const terms = normalize(search.trim()).split(/\s+/).filter(Boolean)
  const shown = all.filter(entry => (filter === "all" || (filter === "linked") === entry.linked)
    && terms.every(term => words(entry).includes(term)))
  // Point at the options that matched through their own name or ingredients, when the row's title and products did not.
  const found = (entry: Entry) => {
    const outer = normalize([entry.title, ...entry.products.map(p => p.name + " " + p.category)].join(" "))
    const inner = terms.filter(term => !outer.includes(term))
    if (!inner.length) return []
    return entry.options.filter(o => inner.some(term => normalize(o.label + " " + o.parts.map(p => p.name).join(" ")).includes(term))).map(o => o.label)
  }
  const noun = kind === "groups" ? "grupos" : "conjuntos de adicionais"
  const editingEntry = editing === null ? undefined : all.find(entry => entry.key === editing)
  return <>
    <ChoiceGroup compact label="Mostrar" value={kind} change={choice => { setKind(choice); setEditing(null) }} options={kinds}
      className="mb-3 max-w-[420px] [&>span:first-child]:sr-only" />
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-center gap-3 max-[660px]:grid-cols-1">
      <SearchField label={kind === "groups" ? "Buscar grupo, opção, ingrediente ou produto" : "Buscar adicional, ingrediente ou produto"} value={search} update={setSearch} />
      <ChoiceGroup compact label="Vínculo" value={filter} change={setFilter} options={filters} className="[&>span:first-child]:sr-only" />
    </div>
    <Summary><span role="status">{shown.length} de {all.length} {noun}</span></Summary>
    {!shown.length && <p className="text-muted">Nada encontrado</p>}
    {shown.map(entry => {
      const { key, title, summary, options, linked, products, uses } = entry
      const hits = found(entry)
      const name = uses ? "grupo " + title : "adicionais"
      const limits = uses?.map(u => groupLimits(u.group))
      const varied = new Set(limits).size > 1
      return <article key={key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-3 border-0 border-b border-solid border-rule px-4 py-3 [overflow-wrap:anywhere] max-[760px]:grid-cols-1 max-[660px]:px-1">
        <div>
          <strong>{title}</strong>{linked && <span className="ml-2 rounded bg-[#eef3f8] px-1.5 py-0.5 text-[.85rem] font-semibold">Vinculado · {products.length}</span>}
          <small className="block text-muted">{limits && (varied ? "Quantidades por produto" : limits[0]) + " · "}{summary}{range(entry)}</small>
          <small className="block">{options.map(o => o.label).join(" · ")}</small>
          {hits.length > 0 && <small className="block font-semibold text-ok">Encontrado em: {hits.slice(0, 6).join(", ")}{hits.length > 6 && " e mais " + (hits.length - 6)}</small>}
        </div>
        <div className="flex flex-wrap gap-2 max-[760px]:justify-start">
          <Button type="button" variant="contained" color="primary" className="min-h-12" disabled={!online}
            aria-label={"Editar " + name + (linked ? "" : " de " + products[0].name)} onClick={() => setEditing(key)}>{uses ? "Editar grupo" : "Editar adicionais"}</Button>
          {products.map((item, i) => <Button key={item.id} type="button" className="min-h-12 flex-col gap-0" disabled={!online} aria-label={`Editar ${name} em ${item.name}`}
            onClick={() => open(item, uses ? title : "")}>{item.name}{item.availability === "archived" && " (arquivado)"}
            {varied && <small className="font-normal">{limits?.[i]}</small>}</Button>)}
        </div>
      </article>
    })}
    {editingEntry?.uses && <GroupEditor key={editingEntry.key} uses={editingEntry.uses} menu={menu} online={online} close={() => setEditing(null)} />}
    {editingEntry && !editingEntry.uses && <ExtrasEditor key={editingEntry.key} products={editingEntry.products} menu={menu} online={online} close={() => setEditing(null)} />}
  </>
}
