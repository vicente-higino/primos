import { useState } from "react"
import Button from "@mui/material/Button"
import SearchField from "./SearchField"
import { normalize } from "./search"
import type { Group, Menu, MenuItem } from "./catalog"
import GroupEditor, { type Use } from "./GroupEditor"
import { optionPrices } from "./menuGroups"
import { ChoiceGroup, Summary } from "./ui"

const money = (amount: number) => amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
const filters = [["all", "Todos"], ["linked", "Vinculados"], ["loose", "Sem vínculo"]] as const
type Entry = { key: string; group: Group; linked: boolean; uses: Use[] }

/** One row per option group; a linked group is one row with every product that uses it. */
function entries(items: MenuItem[]): Entry[] {
  const links = new Map<string, Entry>()
  const list: Entry[] = []
  for (const item of items) for (const group of item.groups) {
    const shared = group.linkId && links.get(group.linkId)
    if (shared) { shared.uses.push({ item, group }); continue }
    const entry = { key: group.linkId ?? item.id + "\u0000" + group.label, group, linked: !!group.linkId, uses: [{ item, group }] }
    if (group.linkId) links.set(group.linkId, entry)
    list.push(entry)
  }
  // A link left with one product is shown as an ordinary group.
  for (const entry of list) entry.linked &&= entry.uses.length > 1
  return list.sort((a, b) => a.group.label.localeCompare(b.group.label, "pt-BR") || a.uses[0].item.name.localeCompare(b.uses[0].item.name, "pt-BR"))
}

export default function GroupBoard({ menu, online, open }: {
  menu: Menu; online: boolean; open: (item: MenuItem, group: string) => void
}) {
  const items = menu.items
  const [editing, setEditing] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<typeof filters[number][0]>("all")
  const all = entries(items)
  const query = normalize(search.trim())
  const shown = all.filter(entry => (filter === "all" || (filter === "linked") === entry.linked)
    && [entry.group.label, ...entry.group.options.map(o => o.label), ...entry.uses.map(u => u.item.name)].some(text => normalize(text).includes(query)))
  const editingEntry = editing === null ? undefined : all.find(entry => entry.key === editing)
  return <>
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-center gap-3 max-[660px]:grid-cols-1">
      <SearchField label="Buscar grupo, opção ou produto" value={search} update={setSearch} />
      <ChoiceGroup compact label="Vínculo" value={filter} change={setFilter} options={filters} className="[&>span:first-child]:sr-only" />
    </div>
    <Summary><span role="status">{shown.length} de {all.length} grupos</span></Summary>
    {!shown.length && <p className="text-muted">Nenhum grupo</p>}
    {shown.map(({ key, group, linked, uses }) => {
      const samePrices = uses.every(u => optionPrices(u.group) === optionPrices(uses[0].group))
      const prices = group.options.map(o => o.price), low = Math.min(...prices), high = Math.max(...prices)
      const range = !samePrices ? " · Preços diferentes por produto" : " · " + (low === high ? money(low) : money(low) + " a " + money(high)) + (group.halves ? " por metade" : "")
      return <article key={key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-3 border-0 border-b border-solid border-rule px-4 py-3 [overflow-wrap:anywhere] max-[760px]:grid-cols-1 max-[660px]:px-1">
        <div>
          <strong>{group.label}</strong>{linked && <span className="ml-2 rounded bg-[#eef3f8] px-1.5 py-0.5 text-[.85rem] font-semibold">Vinculado · {uses.length}</span>}
          <small className="block text-muted">{group.halves ? "Meio a meio" : (group.min ?? 1) + " a " + (group.max ?? 1)} · {group.options.length} {group.options.length === 1 ? "opção" : "opções"}{range}</small>
          <small className="block">{group.options.map(o => o.label).join(" · ")}</small>
        </div>
        <div className="flex flex-wrap gap-2 max-[760px]:justify-start">
          <Button type="button" variant="contained" color="primary" className="min-h-12" disabled={!online} aria-label={"Editar grupo " + group.label + (linked ? "" : " de " + uses[0].item.name)}
            onClick={() => setEditing(key)}>Editar grupo</Button>
          {uses.map(({ item }) => <Button key={item.id} type="button" className="min-h-12" disabled={!online} aria-label={`Editar ${group.label} em ${item.name}`}
            onClick={() => open(item, group.label)}>{item.name}{item.availability === "archived" && " (arquivado)"}</Button>)}
        </div>
      </article>
    })}
    {editingEntry && <GroupEditor key={editingEntry.key} uses={editingEntry.uses} menu={menu} online={online} close={() => setEditing(null)} />}
  </>
}
