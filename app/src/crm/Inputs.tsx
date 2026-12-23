import { useId, useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { cents } from "../cash"
import { matchesAll, searchTerms } from "../search"
import { checkLabel } from "../styles"
import { Field, FilterButton, FilterGroup } from "../ui"

type NumberProps = { label: string; value: number | undefined; change: (value: number | undefined) => void; required?: boolean; hint?: ReactNode; className?: string }

/** Text the operator types, kept as typed, with the number behind it. Zero shows as empty unless `zero`. */
function NumberInput({ label, value, change, required, hint, className, parse, show, wrong, mode, zero, max }: NumberProps & {
  parse: (text: string) => number | null; show: (value: number) => string; wrong: string; mode: "decimal" | "numeric"; zero?: boolean; max: number
}) {
  const [text, setText] = useState(value === undefined || (value === 0 && !zero) ? "" : show(value))
  const invalid = !!text.trim() && parse(text.trim()) === null
  return <Field label={label} required={required} value={text} error={invalid} hint={invalid ? wrong : hint} className={className} input={{ inputMode: mode, maxLength: max, autoComplete: "off" }}
    onChange={event => { const next = event.target.value; setText(next); change(next.trim() ? parse(next.trim()) ?? undefined : undefined) }} />
}
/** Centavos behind reais. */
export function MoneyInput(props: NumberProps & { zero?: boolean }) {
  return <NumberInput {...props} label={props.label + " (R$)"} mode="decimal" max={12} parse={cents} show={v => (v / 100).toFixed(2).replace(".", ",")} wrong="Use reais, como 12,50." />
}
/** Hundredths of a percent behind "12,5". */
export function PercentInput({ most = 10_000, ...props }: NumberProps & { zero?: boolean; most?: number }) {
  const parse = (text: string) => { const units = cents(text); return units === null || units > most ? null : units }
  return <NumberInput {...props} label={props.label + " (%)"} mode="decimal" max={6} parse={parse} show={v => (v / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2, useGrouping: false })} wrong={`Use até ${most / 100}, como 12,5.`} />
}
export function CountInput({ least = 0, most = 1_000_000, ...props }: NumberProps & { zero?: boolean; least?: number; most?: number }) {
  const parse = (text: string) => /^\d+$/.test(text) && Number(text) >= least && Number(text) <= most ? Number(text) : null
  return <NumberInput {...props} mode="numeric" max={8} parse={parse} show={String} wrong={least > 0 ? `Use um número a partir de ${least}.` : "Use um número inteiro."} />
}
export function DayInput({ label, value, change, min }: { label: string; value: string | undefined; change: (day: string | undefined) => void; min?: string }) {
  return <Field label={label} type="date" value={value ?? ""} input={{ min }} onChange={event => change(event.target.value || undefined)} />
}
export function Check({ label, value, change }: { label: ReactNode; value: boolean; change: (value: boolean) => void }) {
  return <label className={checkLabel}><Checkbox color="success" checked={value} onChange={event => change(event.target.checked)} /><span>{label}</span></label>
}

export type Option<T> = { id: T; name: string; detail?: string }
/**
 * Several choices from a list. Short lists show every option; longer ones show what was chosen and a search,
 * so products are found by typing instead of scrolling.
 */
export function Picks<T extends string | number>({ label, options, value, change, short = 12, empty }: { label: string; options: Option<T>[]; value: T[]; change: (value: T[]) => void; short?: number; empty?: string }) {
  const id = useId(), [search, setSearch] = useState("")
  const toggle = (option: T) => change(value.includes(option) ? value.filter(v => v !== option) : [...value, option])
  const button = (option: Option<T>) => <FilterButton key={option.id} type="button" className="max-[660px]:flex-none!" pressed={value.includes(option.id)} onClick={() => toggle(option.id)}>{option.name}</FilterButton>
  if (!options.length && !value.length) return <div role="group" aria-label={label}><b className="text-[.94rem]">{label}</b><p className="m-0! text-muted">{empty ?? "Nada cadastrado."}</p></div>
  // What was removed from the menu or archived still shows, so it can be taken out.
  const gone = value.filter(v => !options.some(o => o.id === v)).map(v => ({ id: v, name: "Item removido" }))
  if (options.length <= short) return <div className="grid gap-1.5"><b className="text-[.94rem]">{label}</b><FilterGroup label={label}>{[...options, ...gone].map(button)}</FilterGroup></div>
  const terms = searchTerms(search), found = terms.length ? options.filter(o => !value.includes(o.id) && matchesAll([o.name, o.detail], terms)).slice(0, 10) : []
  return <div className="grid min-w-0 gap-2">
    <Field id={id} label={label} type="search" placeholder="Digite para buscar" value={search} onChange={event => setSearch(event.target.value)} />
    {!!terms.length && <FilterGroup label={"Encontrados em " + label}>{found.map(button)}{!found.length && <span className="py-3 text-muted">Nada encontrado.</span>}</FilterGroup>}
    {value.length > 0 && <FilterGroup label={label + " escolhidos"}>{[...options.filter(o => value.includes(o.id)), ...gone].map(o => <Button key={o.id} type="button" aria-label={"Retirar " + o.name} onClick={() => toggle(o.id)}>{o.name} ×</Button>)}</FilterGroup>}
  </div>
}
