import { useState } from "react"
import Button from "@mui/material/Button"
import SearchField from "./SearchField"
import { normalize } from "./search"
import type { Menu, MenuItem, Option } from "./catalog"
import GroupEditor, { type Use } from "./GroupEditor"
import ExtrasEditor from "./ExtrasEditor"
import FlavourEditor from "./FlavourEditor"
import FlavourJoin from "./FlavourJoin"
import type { Lists, SizeList } from "./flavours"
import { channels } from "./channelPrices"
import { sourceLabels } from "./ticketLabels"
import { groupLimitParts, newLinkId, optionPrices } from "./menuGroups"
import { usesHalves } from "./recipes"
import type { Station } from "./domain"
import { useStations } from "./useStations"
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
const byChannel = (entry: Pick<Entry, "prices">) => entry.prices.some(list => list.some(o => o.prices))

/** Keep product order within each set of shared serving sizes and extra charges. */
function productRows(entry: Entry) {
  const rows = new Map<string, { label: string; detail?: string; items: MenuItem[] }>()
  for (const { group, item } of entry.uses ?? []) {
    const parts = groupLimitParts(group)
    const key = parts.join(" · ")
    const row = rows.get(key)
    if (row) row.items.push(item)
    else rows.set(key, { label: parts[0], detail: parts[1], items: [item] })
  }
  return [...rows]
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
function words(entry: Entry, stationName: (id: Station) => string) {
  const optionText = entry.options.flatMap(o => [o.label, ...o.parts.map(p => p.name), stationName(o.station ?? o.parts[0]?.station ?? entry.products[0].station)])
  const prices = entry.prices.flat().flatMap(o => [o.price, ...Object.values(o.prices ?? {})]).flatMap(price => [money(price), price.toFixed(2).replace(".", ","), String(price)])
  const states = [entry.linked ? "vinculado" : "sem vínculo", entry.halves && "meio a meio por metade", entry.uses ? "grupo" : "adicional adicionais", byChannel(entry) && "preços por canal"]
  return normalize([entry.title, entry.summary, ...optionText, ...entry.products.flatMap(p => [p.name, p.category]), ...prices, ...states].filter(Boolean).join(" \u0001 "))
}

export default function GroupBoard({ menu, online, open }: {
  menu: Menu; online: boolean; open: (item: MenuItem, group: string) => void
}) {
  const { stationName } = useStations()
  const items = menu.items
  const [kind, setKind] = useState<typeof kinds[number][0]>("groups")
  const [editing, storeEditing] = useState<string | null>(null)
  // An untouched editor follows the published menu. The first change keeps the version it started from.
  const [held, setHeld] = useState<number | null>(null)
  const setEditing = (key: string | null) => { storeEditing(key); setHeld(null) }
  const hold = () => setHeld(from => from ?? menu.version)
  const [joining, setJoining] = useState(false)
  const [joined, setJoined] = useState<{ sizes: SizeList[]; lists: Lists; linkId: string } | null>(null)
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<typeof filters[number][0]>("all")
  const all = (kind === "groups" ? groupEntries(items) : extraEntries(items))
    .map(entry => ({ ...entry, linked: entry.linked && entry.products.length > 1 }))
    .sort((a, b) => a.title.localeCompare(b.title, "pt-BR") || a.products[0].name.localeCompare(b.products[0].name, "pt-BR"))
  const terms = normalize(search.trim()).split(/\s+/).filter(Boolean)
  const shown = all.filter(entry => (filter === "all" || (filter === "linked") === entry.linked)
    && terms.every(term => words(entry, stationName).includes(term)))
  // Point at the options that matched through their own name or ingredients, when the row's title and products did not.
  const found = (entry: Entry) => {
    const outer = normalize([entry.title, ...entry.products.map(p => p.name + " " + p.category)].join(" "))
    const inner = terms.filter(term => !outer.includes(term))
    if (!inner.length) return []
    return entry.options.filter(o => inner.some(term => normalize(o.label + " " + o.parts.map(p => p.name).join(" ")).includes(term))).map(o => o.label)
  }
  // In menu order, so sizes read as on the menu.
  const flavours = all.filter(entry => entry.uses && entry.halves).sort((a, b) => items.indexOf(a.products[0]) - items.indexOf(b.products[0]))
  const noun = kind === "groups" ? "grupos" : "conjuntos de adicionais"
  const editingEntry = editing === null ? undefined : all.find(entry => entry.key === editing)
  // Pizza flavours used by several sizes are edited side by side.
  const shared = !!editingEntry?.uses && editingEntry.halves && editingEntry.uses.length > 1
  return <>
    <ChoiceGroup compact label="Mostrar" value={kind} change={choice => { setKind(choice); setEditing(null) }} options={kinds}
      className="mb-3 max-w-[420px] [&>span:first-child]:sr-only" />
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-center gap-3 max-[660px]:grid-cols-1">
      <SearchField label={kind === "groups" ? "Buscar grupo, opção, ingrediente ou produto" : "Buscar adicional, ingrediente ou produto"} value={search} update={setSearch} />
      <ChoiceGroup compact label="Vínculo" value={filter} change={setFilter} options={filters} className="[&>span:first-child]:sr-only" />
    </div>
    <Summary><span role="status">{shown.length} de {all.length} {noun}</span>
      {flavours.length > 1 && <Button type="button" className="min-h-12" disabled={!online} onClick={() => setJoining(true)}>Unir sabores</Button>}</Summary>
    {!shown.length && <p className="text-muted">Nada encontrado</p>}
    {shown.map(entry => {
      const { key, title, summary, options, linked, products, uses } = entry
      const hits = found(entry)
      const name = uses ? "grupo " + title : "adicionais"
      const rows = productRows(entry)
      const varied = rows.length > 1
      const compact = !varied && products.length <= 3
      const productGrid = "grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-2 min-[1024px]:grid-cols-5"
      const productButton = (item: MenuItem) => <Button key={item.id} type="button" className="min-h-12 min-w-0 px-2 [overflow-wrap:anywhere]" disabled={!online}
        aria-label={`Editar ${name} em ${item.name}`} onClick={() => open(item, uses ? title : "")}>
        {item.name}{item.availability === "archived" && " (arquivado)"}
      </Button>
      return <article key={key} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-0 border-b border-solid border-rule p-4 [overflow-wrap:anywhere] max-[660px]:px-1 ${compact ? "min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" : ""}`}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <strong className="text-[1.1rem]">{title}</strong>{linked && <span className="rounded bg-[#eef3f8] px-1.5 py-0.5 text-[.85rem] font-semibold">Vinculado · {products.length}</span>}
        </div>
        <Button type="button" variant="contained" color="primary" className="col-[-2/-1] row-start-1 min-h-12 max-[660px]:px-2.5 min-[660px]:row-span-2" disabled={!online}
          aria-label={"Editar " + name + (linked ? "" : " de " + products[0].name)} onClick={() => setEditing(key)}>{uses ? "Editar grupo" : "Editar adicionais"}</Button>
        <div className="col-start-1 row-start-2 max-[660px]:col-span-full">
          <small className="block text-muted">{rows.length === 1 && rows[0][0] + " · "}{summary}{range(entry)}{byChannel(entry) && " · Preços por canal: " + channels.filter(source => entry.prices.some(list => list.some(o => o.prices?.[source] !== undefined))).map(source => sourceLabels[source]).join(", ")}</small>
          <small className="block">{options.map(o => o.label).join(" · ")}</small>
          {hits.length > 0 && <small className="block font-semibold text-ok">Encontrado em: {hits.slice(0, 6).join(", ")}{hits.length > 6 && " e mais " + (hits.length - 6)}</small>}
        </div>
        {varied ? rows.map(([limits, row]) =>
          <div key={limits} role="group" aria-label={limits} className="col-span-full grid items-center gap-x-4 gap-y-2 pt-2 min-[760px]:grid-cols-[220px_minmax(0,1fr)]">
            <div className="flex flex-wrap items-baseline gap-x-2 min-[760px]:block">
              <strong>{row.label}</strong>
              {row.detail && <small className="block text-muted">{row.detail}</small>}
            </div>
            <div className={productGrid}>{row.items.map(productButton)}</div>
          </div>
        ) : <div className={compact
          ? "flex flex-wrap gap-2 max-[900px]:col-span-full max-[900px]:pt-2 max-[900px]:[&>button]:flex-[1_1_128px] min-[900px]:col-start-2 min-[900px]:row-span-2 min-[900px]:row-start-1 min-[900px]:justify-end min-[900px]:[&>button]:min-w-[136px]"
          : `col-span-full pt-2 ${productGrid}`}>
          {products.map(productButton)}
        </div>}
      </article>
    })}
    {joining && <FlavourJoin sources={flavours.map(entry => ({ key: entry.key, sizes: entry.uses! }))} close={() => setJoining(false)}
      join={(sizes, lists) => { setJoining(false); setJoined({ sizes, lists, linkId: sizes.find(s => s.group.linkId)?.group.linkId ?? newLinkId() }) }} />}
    {joined && <FlavourEditor sizes={joined.sizes} joined={joined.lists} linkId={joined.linkId} menu={menu} online={online} hold={() => {}} close={() => setJoined(null)} />}
    {shared && <FlavourEditor key={editingEntry.key + ":" + (held ?? menu.version)} sizes={editingEntry.uses!} linkId={editingEntry.uses![0].group.linkId!} hold={hold} menu={menu} online={online} close={() => setEditing(null)} />}
    {editingEntry?.uses && !shared && <GroupEditor key={editingEntry.key + ":" + (held ?? menu.version)} hold={hold} uses={editingEntry.uses} menu={menu} online={online} close={() => setEditing(null)} />}
    {editingEntry && !editingEntry.uses && <ExtrasEditor key={editingEntry.key + ":" + (held ?? menu.version)} hold={hold} products={editingEntry.products} menu={menu} online={online} close={() => setEditing(null)} />}
  </>
}
