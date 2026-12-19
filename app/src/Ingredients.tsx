import { useState } from "react"
import Checkbox from "@mui/material/Checkbox"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { demand, partsFor } from "./recipes"
import { changeIngredient } from "./api"
import { demandKey, pinnedFor, type useIngredientList } from "./queuePicks"
import type { IngredientEntry } from "./catalog"
import type { OrderLine, RestaurantOrder, Station } from "./domain"
import { menuLabel } from "./ticketLabels"
import { checkLabel, summaryClass } from "./styles"

const labels = { remove: "Sem", extra: "Extra de", add: "Com" }

const amountText = (amount: number, unit: string) => (Math.round(amount * 1000) / 1000) + (unit === "un" ? "" : " " + unit)

function Modifiers({ line, station, note, pinned }: { line: OrderLine; station?: Station; note: string; pinned?: Set<string> }) {
  // Per-line totals of the ingredients this station checked for its summary.
  const totals = new Map<string, { name: string; unit: string; amount: number }>()
  if (station && pinned?.size) for (const part of partsFor(line)) {
    if (!part.amount || (station !== "Packing" && part.station !== station) || !pinned.has(demandKey(part))) continue
    const total = totals.get(demandKey(part)) ?? { name: part.name, unit: part.unit, amount: 0 }
    total.amount += part.amount * line.quantity
    totals.set(demandKey(part), total)
  }
  const seen = new Set<string>()
  return <>
    {[...totals].map(([key, { name, unit, amount }]) => <small key={key} className="block text-ok">{name} · {amountText(amount, unit)} no total</small>)}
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
export function TicketLine({ line, station, demo, kitchen = false, pinned }: {
  line: OrderLine; station?: Station; demo: boolean; kitchen?: boolean
  /** Kitchen tickets: ingredients the station checked for its summary, as demand keys. */
  pinned?: Set<string>
}) {
  const note = kitchen ? "mt-1 block bg-[#fff0cd] px-[7px] py-[3px] text-warning" : "block text-warning"
  const drink = station === "Drinks" && line.stations.includes("Pizza") && !line.parts?.some(p => p.component) && line.parts?.filter(p => p.station === "Drinks" && p.amount > 0).length === 1
    ? line.parts?.find(p => p.station === "Drinks" && p.amount > 0) : undefined
  const quantity = line.quantity * (drink?.amount ?? 1)
  return <li className="mb-2 flex gap-2.5 font-semibold">
    <b className="min-w-[2ch]">{quantity}×</b>
    <div>
      {drink ? drink.name : menuLabel(line.name)}
      {drink ? <small className="block text-muted">Com {line.name}</small> : <Modifiers line={line} station={station} note={note} pinned={pinned} />}
      {line.notes && <strong className={note}>{demo && line.notes === "No onion" ? "Sem cebola" : line.notes}</strong>}
    </div>
  </li>
}

/**
 * Queue totals for a station. Each station checks the ingredients its summary line shows; the choice is
 * saved on the server, so every screen of that station shows the same ones. Without a station (Todas),
 * the summary shows every station's choices and nothing can be checked.
 */
export function Demand({ orders, station, online, ingredients, canPick = false, large = false }: {
  orders: RestaurantOrder[]; station?: Station; online: boolean
  /** From useIngredientList, shared with the tickets. */
  ingredients: ReturnType<typeof useIngredientList>
  /** KDS screen of this station, or ingredients.availability. */
  canPick?: boolean; large?: boolean
}) {
  const [search, setSearch] = useState("")
  const { list, setList, reload } = ingredients
  const [busy, setBusy] = useState<number | null>(null)
  const [failure, setFailure] = useState("")
  const totals = demand(orders, station)
  const filtered = totals.filter(([name]) => normalize(name).includes(normalize(search)))
  const estimated = orders.some(order => order.lines.some(line => !line.parts))
  const entries = new Map((list ?? []).filter(entry => !entry.hidden).map(entry => [demandKey(entry), entry]))
  const picked = pinnedFor(list, station)
  const pinned = totals.filter(([name]) => picked.has(name) && entries.has(name))
  const pickable = canPick && !!station && !!list
  async function pick(entry: IngredientEntry, highlighted: boolean) {
    if (!station || busy !== null || !online) return
    setBusy(entry.id); setFailure("")
    try {
      setList(await changeIngredient({ action: "highlight", id: entry.id, station, highlighted }))
    } catch (reason) {
      setFailure(reason instanceof Error ? reason.message : "Não foi possível salvar.")
    } finally { setBusy(null) }
  }
  if (!totals.length) return null
  return <details className="mb-[18px] border-y border-rule bg-white px-3.5" onToggle={event => { if (event.currentTarget.open) reload() }}>
    <summary className={`${summaryClass} ${large ? "min-h-14 text-[1.12rem]" : ""}`}>Ingredientes da fila
      {pinned.map(([name, amount]) => { const entry = entries.get(name)!
        return <span key={name} className="ml-3 inline-block text-ink">{entry.name} <b>{amountText(amount, entry.unit)}</b></span> })}
    </summary>
    {pickable && <p className="mt-0 mb-2 text-muted">Marque os ingredientes que esta estação acompanha no resumo.</p>}
    {(totals.length > 6 || search) && <SearchField className="mt-1 mb-3.5 max-w-[480px]" label="Buscar ingrediente" value={search} update={setSearch} />}
    {failure && <p className="m-0 text-danger" role="alert">{failure}</p>}
    {!filtered.length && <p role="status">Nenhum ingrediente encontrado.</p>}
    <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,235px),1fr))] gap-x-7 p-0">{filtered.map(([name, amount]) => {
      const entry = entries.get(name)
      const total = <b className="text-[1.1rem]">{amount}</b>
      return <li key={name} className="border-t border-rule">
        {pickable && entry
          ? <label className={`${checkLabel} justify-between gap-2 py-1`}>
            <span className="flex min-w-0 items-center gap-1 [overflow-wrap:anywhere]">
              <Checkbox color="success" checked={station ? entry.highlight.includes(station) : false} disabled={!online || busy !== null}
                onChange={event => void pick(entry, event.target.checked)} />{name}
            </span>{total}</label>
          : <div className="flex min-h-12 items-center justify-between gap-2 py-[7px]"><span className="[overflow-wrap:anywhere]">{name}</span>{total}</div>}
      </li>
    })}</ul>
    <small className="block py-2.5 text-muted">Quantidades da fila atual. Sem baixa no estoque.{estimated && " Itens antigos usam estimativas do cardápio."}</small>
  </details>
}
