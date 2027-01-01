import Checkbox from "@mui/material/Checkbox"
import { cents, unusualChange, type CashEntry } from "./cash"
import { money } from "./ticketLabels"
import { Field, FilterButton, FilterGroup } from "./ui"

const typed = (units: number) => (units / 100).toFixed(2).replace(".", ",")

/** The exact amount and the notes that cover it, one tap away. `exact` is what the first button fills in, when it is not the amount itself. */
export function CashNotes({ label, due, value, set, exact = typed(due) }: { label: string; due: number; value: string; set: (value: string) => void; exact?: string }) {
  const units = cents(value)
  return <FilterGroup label={label} className="grid grid-cols-[repeat(auto-fit,minmax(88px,1fr))] max-[760px]:grid-cols-2">
    <FilterButton type="button" className="px-1.5 max-[760px]:only:col-span-full" pressed={value === exact || units === due} onClick={() => set(exact)}>Valor exato</FilterButton>
    {[10, 20, 50, 100, 200].filter(note => note * 100 > due).slice(0, 3).map(note =>
      <FilterButton type="button" className="px-1.5" key={note} pressed={units === note * 100} onClick={() => set(String(note))}>R$ {note}</FilterButton>)}
  </FilterGroup>
}

/** In checkout the amounts stay with the register button. Other forms show them below the notes. */
export function CashChange({ due, value }: { due: number; value: string }) {
  const received = cents(value)
  if (received === null) return null
  const change = received - due
  return <div role="status" className={`flex flex-wrap items-baseline justify-between gap-x-5 rounded-md px-3 py-2 leading-tight [overflow-wrap:anywhere] ${change < 0 ? "bg-danger/10 text-danger" : "bg-ok/10"}`}>
    <div className="flex items-baseline justify-between gap-2 max-[440px]:w-full"><span>Recebido</span><b>{money(received / 100)}</b></div>
    <div className="flex items-baseline justify-between gap-2 max-[440px]:w-full">
      <strong className="text-[1.15rem]">{change < 0 ? "Falta" : "Troco"}</strong>
      <strong className="text-[1.7rem]">{money(Math.abs(change) / 100)}</strong>
    </div>
  </div>
}

/** Cash received, with the exact amount and the notes that cover it one tap away. */
export default function CashInput({ label = "Valor recebido (R$)", due, entry, update, separateChange }: {
  label?: string; due: number; entry: CashEntry; update: (entry: CashEntry) => void; separateChange?: boolean
}) {
  const { value, confirmed } = entry
  const received = cents(value)
  const invalid = !!value && received === null
  // Another amount needs its own confirmation.
  const set = (next: string) => update({ value: next, confirmed: false })
  return <>
    <Field label={label} required placeholder="0,00" value={value} onChange={e => set(e.target.value)}
      input={{ inputMode: "decimal", maxLength: 15 }} error={invalid} hint={invalid && "Use reais e até duas casas decimais."} />
    <CashNotes label="Preencher valor recebido" due={due} value={value} set={set} />
    {!separateChange && <CashChange due={due} value={value} />}
    {received !== null && unusualChange(due, received) && <label className="flex min-h-12 cursor-pointer items-center gap-1 font-semibold text-danger">
      <Checkbox color="error" checked={confirmed} onChange={e => update({ value, confirmed: e.target.checked })} />
      Troco alto. Confirmo {money(received / 100)} recebidos em dinheiro.
    </label>}
  </>
}
