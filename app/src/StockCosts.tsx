import { useMemo, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import type { Menu } from "./catalog"
import CostSheet, { costOf } from "./CostSheet"
import { normalize } from "./search"
import SearchField from "./SearchField"
import type { StockItem } from "./stock"
import { money } from "./ticketLabels"
import { Empty, FilterButton, FilterGroup } from "./ui"

const percent = (margin: number | null) => margin === null ? "—" : margin.toFixed(1).replace(".", ",") + "%"

/** Every product with its margin, lowest first. One tap opens the ingredients and the choices. */
export default function StockCosts({ menu, stock, edit }: { menu: Menu; stock: StockItem[]; /** Opens a product in Cardápio, for whoever may change it. */ edit?: (id: string) => void }) {
  const [product, setProduct] = useState("")
  const [query, setQuery] = useState("")
  const [chosen, setView] = useState<"margin" | "missing">()
  const rows = useMemo(() => menu.items.filter(i => i.availability !== "archived" && (i.components ?? []).every(c =>
    menu.items.some(p => p.id === c.productId && p.availability === "active"))).map(item => ({ item, estimate: costOf(item, menu.items, stock) })), [menu, stock])
  const missing = rows.filter(r => !r.estimate || r.estimate.missing.length)
  const complete = rows.filter(r => !missing.includes(r)).sort((a, b) => (a.estimate!.margin ?? -Infinity) - (b.estimate!.margin ?? -Infinity) || a.item.name.localeCompare(b.item.name, "pt-BR"))
  const view = chosen ?? (complete.length ? "margin" : "missing")
  const open = rows.find(r => r.item.id === product)?.item
  if (open) return <section aria-label={"Custo de " + open.name} className="grid grid-cols-[minmax(0,1fr)] gap-[18px]">
    <Button className="justify-self-start" onClick={() => setProduct("")}>Voltar aos produtos</Button>
    <Typography variant="h2">{open.name}</Typography>
    <CostSheet key={open.id + ":" + menu.version} item={open} items={menu.items} stock={stock} edit={edit && (() => edit(open.id))} />
  </section>
  const list = (view === "margin" ? complete : missing).filter(r => normalize(r.item.name).includes(normalize(query)))
  return <section aria-label="Custos" className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <SearchField className="max-w-[480px]" label="Buscar produto" value={query} update={setQuery} />
    <FilterGroup label="Produtos">
      <FilterButton pressed={view === "margin"} count={complete.length} onClick={() => setView("margin")}>Menor margem</FilterButton>
      <FilterButton pressed={view === "missing"} count={missing.length} onClick={() => setView("missing")}>Sem custo</FilterButton>
    </FilterGroup>
    {!list.length && <Empty>Nenhum produto neste filtro.</Empty>}
    <div>{list.map(({ item, estimate }) => <button type="button" key={item.id} onClick={() => setProduct(item.id)}
      className="flex min-h-14 w-full cursor-pointer flex-wrap items-center justify-between gap-x-6 gap-y-1 border-0 border-t border-solid border-rule bg-white px-4 py-3 text-left font-[inherit] text-inherit [overflow-wrap:anywhere] hover:bg-[#f6f7f4] focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-pressed">
      <b className="min-w-0 flex-[1_1_200px]">{item.name}</b>
      {estimate && !estimate.missing.length ? <>
        <span className="text-muted">{money(estimate.price)} − {money(estimate.cost)}</span>
        <strong className={(estimate.margin ?? 0) <= 0 ? "text-danger" : ""}>{percent(estimate.margin)}</strong>
      </> : <span className="text-warning">{estimate ? "Sem custo: " + estimate.missing.slice(0, 3).join(", ") + (estimate.missing.length > 3 ? " +" + (estimate.missing.length - 3) : "") : "Depende das opções"}</span>}
    </button>)}</div>
  </section>
}
