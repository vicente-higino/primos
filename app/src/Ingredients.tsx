import { partsFor } from "./recipes"
import { amountText, demandKey } from "./queuePicks"
import type { OrderLine, Station } from "./domain"
import { menuLabel } from "./ticketLabels"

const labels = { remove: "Sem", extra: "Extra de", add: "Com" }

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

/** The note for the whole order, highlighted like line notes on kitchen tickets. */
export function OrderNote({ notes, kitchen = false }: { notes?: string; kitchen?: boolean }) {
  return notes ? <p className={`m-0 font-semibold text-warning ${kitchen ? "mt-3 bg-[#fff0cd] px-[7px] py-[3px]" : ""}`}>
    <span className="font-normal">Obs. do pedido · </span>{notes}</p> : null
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

