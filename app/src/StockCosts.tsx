import { useMemo, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import type { Menu, MenuItem } from "./catalog"
import { quantityText } from "./forecast"
import { Options } from "./MenuPicker"
import { previewLine } from "./recipes"
import { normalize } from "./search"
import SearchField from "./SearchField"
import { estimateCost, ingredientKey, standardChoices, type StockItem } from "./stock"
import { metrics } from "./styles"
import { money } from "./ticketLabels"
import { Empty, FilterButton, FilterGroup } from "./ui"

const percent = (margin: number | null) => margin === null ? "—" : margin.toFixed(1).replace(".", ",") + "%"

/** Cost of the standard choices. Null while a product has choices nobody can make for it. */
function costOf(item: MenuItem, items: MenuItem[], stock: StockItem[], choices = standardChoices(item, items)) {
  const line = { id: item.id, productId: item.id, name: item.name, quantity: 1, changes: choices }
  return previewLine(line, items).missing.length ? null : estimateCost(item, items, stock, choices)
}

/** Every product with its margin, lowest first. One tap opens the ingredients and the choices. */
export default function StockCosts({ menu, stock }: { menu: Menu; stock: StockItem[] }) {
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
    <Cost key={open.id + ":" + menu.version} item={open} items={menu.items} stock={stock} />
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

function Cost({ item, items, stock }: { item: MenuItem; items: MenuItem[]; stock: StockItem[] }) {
  const [choices, setChoices] = useState(() => standardChoices(item, items))
  const line = { id: item.id, productId: item.id, name: item.name, quantity: 1, changes: choices }
  const estimate = costOf(item, items, stock, choices)
  return <div className="grid grid-cols-2 items-start gap-[18px] max-[650px]:grid-cols-1 max-[650px]:gap-3 [&>div]:bg-white [&>div]:p-4 [&>div]:[overflow-wrap:anywhere]">
    <div>
      {estimate ? <>
        <div className={`${metrics} mb-4`}>
          <span>Preço<strong>{money(estimate.price)}</strong></span>
          <span>Custo{estimate.missing.length ? " parcial" : ""}<strong>{money(estimate.cost)}</strong></span>
          {!estimate.missing.length && <>
            <span>Resultado<strong>{money(estimate.profit)}</strong></span>
            <span>Margem<strong>{percent(estimate.margin)}</strong></span>
          </>}
        </div>
        {!!estimate.missing.length && <p role="status">Cadastre os ingredientes sem custo para calcular a margem.</p>}
        {estimate.parts.filter(p => p.amount).map((p, i) => {
          const entry = stock.find(s => s.key === ingredientKey(p.name, p.unit))
          return <div key={i} className="flex flex-wrap items-center justify-between gap-2.5 border-0 border-b border-solid border-rule py-3">
            <span>{p.name} · {quantityText(p.amount, p.unit)}{p.packaging && " · levar e entrega"}</span>
            {entry ? <b>{money(entry.unitCost * p.amount)}</b> : <span className="text-danger">Sem custo</span>}
          </div>
        })}
      </> : <p>Complete as opções para calcular o custo.</p>}
    </div>
    <div className="max-[650px]:row-start-1">
      <Typography variant="h2">Personalização</Typography>
      <Options menuItems={items} line={line} hideNotes update={l => setChoices(l.changes)} />
    </div>
  </div>
}
