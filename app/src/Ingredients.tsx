import { useState } from "react"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { demand, partsFor } from "./recipes"
import type { OrderLine, RestaurantOrder, Station } from "./domain"
import { menuLabel } from "./ticketLabels"
import { summaryClass } from "./styles"

const labels = { remove: "Sem", extra: "Extra de", add: "Com" }

function Modifiers({ line, station, note }: { line: OrderLine; station?: Station; note: string }) {
  const count = station === "Grill" ? partsFor(line).reduce((sum, part) =>
    part.name === "Hambúrguer" ? sum + part.amount * line.quantity : sum, 0) : 0
  const seen = new Set<string>()
  return <>
    {count > 0 && <small className="block text-ok">{count} {count === 1 ? "hambúrguer" : "hambúrgueres"} no total</small>}
    {line.parts?.map((part, index) => {
      if (station && station !== "Packing" && part.station !== station) return null
      const text = part.instruction ?? (part.change && labels[part.change] + " " + part.name.toLowerCase())
      const key = JSON.stringify([part.component, text])
      if (seen.has(key)) return null
      seen.add(key)
      return text && <strong key={index} className={note}>{text}</strong>
    })}
  </>
}

/** One order line. Kitchen tickets highlight notes so cooks spot them at a glance. */
export function TicketLine({ line, station, demo, kitchen = false }: { line: OrderLine; station?: Station; demo: boolean; kitchen?: boolean }) {
  const note = kitchen ? "mt-1 block bg-[#fff0cd] px-[7px] py-[3px] text-warning" : "block text-warning"
  const drink = station === "Drinks" && line.stations.includes("Pizza") && !line.parts?.some(p => p.component) && line.parts?.filter(p => p.station === "Drinks" && p.amount > 0).length === 1
    ? line.parts?.find(p => p.station === "Drinks" && p.amount > 0) : undefined
  const quantity = line.quantity * (drink?.amount ?? 1)
  return <li className="mb-2 flex gap-2.5 font-semibold">
    <b className="min-w-[2ch]">{quantity}×</b>
    <div>
      {drink ? drink.name : menuLabel(line.name)}
      {drink ? <small className="block text-muted">Com {line.name}</small> : <Modifiers line={line} station={station} note={note} />}
      {line.notes && <strong className={note}>{demo && line.notes === "No onion" ? "Sem cebola" : line.notes}</strong>}
    </div>
  </li>
}

export function Demand({ orders, station, large = false }: { orders: RestaurantOrder[]; station?: Station; large?: boolean }) {
  const [search, setSearch] = useState("")
  const totals = demand(orders, station)
  const filtered = totals.filter(([name]) => normalize(name).includes(normalize(search)))
  const patties = totals.find(([name]) => name === "Hambúrguer (un)")?.[1]
  const estimated = orders.some(order => order.lines.some(line => !line.parts))
  if (!totals.length) return null
  return <details className="mb-[18px] border-y border-rule bg-white px-3.5">
    <summary className={`${summaryClass} ${large ? "min-h-14 text-[1.12rem]" : ""}`}>Ingredientes da fila {patties && <b className="ml-3 inline-block text-ink">{patties} {patties === 1 ? "hambúrguer" : "hambúrgueres"}</b>}</summary>
    {(totals.length > 6 || search) && <SearchField className="mt-1 mb-3.5 max-w-[480px]" label="Buscar ingrediente" value={search} update={setSearch} />}
    {!filtered.length && <p role="status">Nenhum ingrediente encontrado.</p>}
    <dl className="m-0 grid grid-cols-[repeat(auto-fill,minmax(min(100%,235px),1fr))] gap-x-7">{filtered.map(([name, amount]) =>
      <div key={name} className="flex items-center justify-between gap-2 border-t border-rule py-[7px]"><dt className="[overflow-wrap:anywhere]">{name}</dt><dd className="m-0 text-[1.1rem] font-bold">{amount}</dd></div>)}</dl>
    <small className="block py-2.5 text-muted">Quantidades da fila atual. Sem baixa no estoque.{estimated && " Itens antigos usam estimativas do cardápio."}</small>
  </details>
}
