import { useState } from "react"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { demand, partsFor } from "./recipes"
import type { OrderLine, RestaurantOrder, Station } from "./domain"
import { menuLabel } from "./ticketLabels"

const labels = { remove: "Sem", extra: "Extra de", add: "Com" }

function Modifiers({ line, station }: { line: OrderLine; station?: Station }) {
  const count = station === "Grill" ? partsFor(line).reduce((sum, part) =>
    part.name === "Hambúrguer" ? sum + part.amount * line.quantity : sum, 0) : 0
  const seen = new Set<string>()
  return <>
    {count > 0 && <small className="patty-count">{count} {count === 1 ? "hambúrguer" : "hambúrgueres"} no total</small>}
    {line.parts?.map((part, index) => {
      if (station && station !== "Packing" && part.station !== station) return null
      const text = part.instruction ?? (part.change && labels[part.change] + " " + part.name.toLowerCase())
      const key = JSON.stringify([part.component, text])
      if (seen.has(key)) return null
      seen.add(key)
      return text && <strong key={index} className="note">{text}</strong>
    })}
  </>
}

export function TicketLine({ line, station, demo }: { line: OrderLine; station?: Station; demo: boolean }) {
  const drink = station === "Drinks" && line.stations.includes("Pizza") && !line.parts?.some(p => p.component) && line.parts?.filter(p => p.station === "Drinks" && p.amount > 0).length === 1
    ? line.parts?.find(p => p.station === "Drinks" && p.amount > 0) : undefined
  const quantity = line.quantity * (drink?.amount ?? 1)
  return <li>
    <b>{quantity}×</b>
    <div>
      {drink ? drink.name : menuLabel(line.name)}
      {drink ? <small className="side-drink">Com {line.name}</small> : <Modifiers line={line} station={station} />}
      {line.notes && <strong className="note">{demo && line.notes === "No onion" ? "Sem cebola" : line.notes}</strong>}
    </div>
  </li>
}

export function Demand({ orders, station }: { orders: RestaurantOrder[]; station?: Station }) {
  const [search, setSearch] = useState("")
  const totals = demand(orders, station)
  const filtered = totals.filter(([name]) => normalize(name).includes(normalize(search)))
  const patties = totals.find(([name]) => name === "Hambúrguer (un)")?.[1]
  const estimated = orders.some(order => order.lines.some(line => !line.parts))
  if (!totals.length) return null
  return <details className="demand">
    <summary>Ingredientes da fila {patties && <b>{patties} {patties === 1 ? "hambúrguer" : "hambúrgueres"}</b>}</summary>
    {(totals.length > 6 || search) && <SearchField label="Buscar ingrediente" value={search} update={setSearch} />}
    {!filtered.length && <p role="status">Nenhum ingrediente encontrado.</p>}
    <dl>{filtered.map(([name, amount]) => <div key={name}><dt>{name}</dt><dd>{amount}</dd></div>)}</dl>
    <small>Quantidades da fila atual. Sem baixa no estoque.{estimated && " Itens antigos usam estimativas do cardápio."}</small>
  </details>
}
