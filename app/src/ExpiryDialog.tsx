import { useState } from "react"
import { dateLabel } from "./finance"
import { quantityText } from "./forecast"
import type { Expiry, StockItem } from "./stock"
import { StockForm } from "./StockDialog"
import { Field } from "./ui"
import { useStockSave } from "./useStockSave"

/** Corrects the dates typed for one ingredient. An empty date stops following that entry. */
export default function ExpiryDialog({ item, entries, online, close }: { item: StockItem; entries: Expiry[]; online: boolean; close: (saved?: boolean) => void }) {
  const [dates, setDates] = useState(() => new Map(entries.map(e => [e.id, e.on])))
  const { busy, error, send } = useStockSave(() => close(true))
  const changed = entries.filter(e => dates.has(e.id) && dates.get(e.id) !== e.on)
  return <StockForm title={"Validades de " + item.name} online={online} busy={busy} error={error} submit="Salvar" disabled={!changed.length} close={() => close()}
    save={() => send({ action: "expiry", entries: changed.map(e => ({ id: e.id, expiresOn: dates.get(e.id) || null })) })}>
    {entries.map(e => <Field key={e.id} type="date" label={"Cerca de " + quantityText(e.left, item.unit) + " · " + dateLabel(e.on)} value={dates.get(e.id) ?? e.on} onChange={event => setDates(new Map(dates).set(e.id, event.target.value))} />)}
    <p>Conta o mais antigo como usado primeiro.</p>
  </StockForm>
}
