import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { cents, unusualChange, type CashEntry } from "./cash"
import { money } from "./ticketLabels"
import { Field, FilterGroup } from "./ui"

/** Cash received, with the exact amount and the notes that cover it one tap away, and the change in large figures. */
export default function CashInput({ label = "Valor recebido (R$)", due, entry, update }: {
  label?: string; due: number; entry: CashEntry; update: (entry: CashEntry) => void
}) {
  const { value, confirmed } = entry
  const received = cents(value)
  const invalid = !!value && received === null
  const change = (received ?? 0) - due
  // Another amount needs its own confirmation.
  const set = (next: string) => update({ value: next, confirmed: false })
  return <>
    <Field label={label} required placeholder="0,00" value={value} onChange={e => set(e.target.value)}
      input={{ inputMode: "decimal", maxLength: 15 }} error={invalid} hint={invalid && "Use reais e até duas casas decimais."} />
    <FilterGroup label="Preencher valor recebido" className="grid grid-cols-[repeat(auto-fit,minmax(88px,1fr))] max-[760px]:grid-cols-2">
      <Button type="button" className="px-1.5 max-[760px]:only:col-span-full" onClick={() => set((due / 100).toFixed(2).replace(".", ","))}>Valor exato</Button>
      {[10, 20, 50, 100, 200].filter(note => note * 100 > due).slice(0, 3).map(note =>
        <Button type="button" className="px-1.5" key={note} onClick={() => set(String(note))}>R$ {note}</Button>)}
    </FilterGroup>
    {received !== null && <div role="status" className={`grid grid-cols-[auto_1fr] items-baseline gap-x-3 rounded-md p-3 ${change < 0 ? "bg-danger/10 text-danger" : "bg-ok/10"}`}>
      <span>Recebido</span><b className="text-right">{money(received / 100)}</b>
      <strong className="text-[1.15rem]">{change < 0 ? "Falta" : "Troco"}</strong>
      <strong className="text-right text-[1.6rem]">{money(Math.abs(change) / 100)}</strong>
    </div>}
    {received !== null && unusualChange(due, received) && <label className="flex min-h-12 cursor-pointer items-center gap-1 font-semibold text-danger">
      <Checkbox color="error" checked={confirmed} onChange={e => update({ value, confirmed: e.target.checked })} />
      Troco alto. Confirmo {money(received / 100)} recebidos em dinheiro.
    </label>}
  </>
}
