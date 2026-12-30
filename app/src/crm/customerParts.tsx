import { useEffect, useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import { ApiError, request } from "../api"
import { periodOf, type Period, type PeriodName } from "../financial/parts"
import { dateLabel } from "../finance"
import { useLive } from "../live"
import SearchField from "../SearchField"
import { Notice } from "../Shell"
import { ChoiceGroup, Field } from "../ui"
import { useCrm } from "./context"
import type { CustomerPage, CustomerRow, RhythmView, Tag } from "./model"
import { rhythms, usualText, type Rhythm } from "./rhythm"

export const when = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })
export const phoneText = (phone: string) => phone.replace(/^(\d\d)(\d{4,5})(\d{4})$/, "($1) $2-$3")
export const plural = (n: number, one: string, many: string) => n.toLocaleString("pt-BR") + " " + (n === 1 ? one : many)
export const dayOrNone = (day: string | null, none = "—") => day ? dateLabel(day) : none

/** A search sent in the body, so names and phones never reach an address. The last answer stays while the next loads. */
export function usePost<T>(path: string | null, body: object) {
  const { refresh } = useCrm(), { online } = useLive()
  const text = JSON.stringify(body)
  const [result, setResult] = useState<{ key: string; data: T }>()
  const [failure, setFailure] = useState<{ key: string; problem: string }>()
  const key = path + text
  useEffect(() => {
    if (!online || path === null) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      request<T>("/api/crm/" + path, { method: "POST", body: text, signal: controller.signal }).then(data => {
        if (controller.signal.aborted) return
        setResult({ key, data })
        setFailure(undefined)
      }).catch(reason => {
        if (!controller.signal.aborted) setFailure({ key, problem: reason instanceof ApiError ? reason.message : "" })
      })
    }, 200)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [path, text, key, online, refresh])
  return { data: result?.data, current: result?.key === key, failed: failure?.key === key, problem: failure?.problem }
}

const tagTones: Record<string, string> = {
  neutral: "border-rule bg-chip", ok: "border-ok text-ok", info: "border-info text-info", warning: "border-warning text-warning", danger: "border-danger text-danger", new: "border-new text-new",
}
export function TagMark({ name, tone }: { name: string; tone: string }) {
  return <span className={`inline-block rounded border border-solid px-2 py-0.5 text-[.88rem] font-semibold ${tagTones[tone] ?? tagTones.neutral}`}>{name}</span>
}
export function Tags({ ids, tags }: { ids: number[]; tags: Tag[] }) {
  const shown = tags.filter(t => ids.includes(t.id) && !t.archived)
  return shown.length ? <span className="flex flex-wrap gap-1.5">{shown.map(t => <TagMark key={t.id} name={t.name} tone={t.tone} />)}</span> : null
}

const rhythmTone: Partial<Record<Rhythm, string>> = { late: "text-warning", far: "text-danger", falling: "text-warning" }
/** The customer's usual interval, and the status when it asks for attention. */
export function RhythmMark({ value }: { value: RhythmView | null }) {
  if (!value || value.status === "unknown") return <span className="text-muted">{value ? "Poucas compras" : "—"}</span>
  const text = usualText(value.usual)!
  return <span className="block">{text.charAt(0).toUpperCase() + text.slice(1)}{value.status !== "steady" && <span className={"block text-[.9rem] font-semibold " + rhythmTone[value.status]}>{rhythms[value.status]}</span>}</span>
}

/** Several options, each its own on and off button. */
export function MultiChoice<T extends string | number>({ label, options, values, change }: { label: string; options: readonly (readonly [T, string])[]; values: T[]; change: (values: T[]) => void }) {
  return <div role="group" aria-label={label} className="grid gap-1.5">
    <span className="text-[.94rem] font-semibold">{label}</span>
    {options.length ? <div className="flex max-h-[40dvh] flex-wrap gap-2 overflow-auto [&_.Mui-focusVisible]:outline-offset-[-3px]">
      {options.map(([value, text]) => <Button key={value} type="button" aria-pressed={values.includes(value)} className="min-h-12 aria-pressed:border-pressed aria-pressed:bg-pressed aria-pressed:text-white"
        onClick={() => change(values.includes(value) ? values.filter(v => v !== value) : [...values, value])}>{text}</Button>)}
    </div> : <p className="text-muted">Nada cadastrado.</p>}
  </div>
}

/** Finds one customer by name or phone and hands it over. */
export function CustomerPicker({ label, choose, except = [] }: { label: string; choose: (row: CustomerRow) => void; except?: number[] }) {
  const [search, setSearch] = useState("")
  const { data, failed } = usePost<CustomerPage>(search.trim().length > 1 ? "customers" : null, { search: search.trim() })
  const rows = search.trim().length > 1 ? data?.rows.filter(r => !except.includes(r.id)).slice(0, 8) : undefined
  return <div className="grid gap-2">
    <SearchField label={label} value={search} update={setSearch} />
    {failed && <Notice severity="error">Falha ao buscar.</Notice>}
    {rows && <div role="group" aria-label="Clientes encontrados" className="grid gap-2">
      {rows.map(r => <Button key={r.id} type="button" className="flex min-h-12 justify-between gap-3 text-left" onClick={() => { choose(r); setSearch("") }}><span>{r.name}</span><span>{phoneText(r.phone)}</span></Button>)}
      {!rows.length && <p>Nenhum cliente encontrado.</p>}
    </div>}
  </div>
}

const names: [PeriodName, string][] = [["today", "Hoje"], ["week", "7 dias"], ["thirty", "30 dias"], ["month", "Este mês"], ["last", "Mês passado"], ["quarter", "Trimestre"], ["year", "Este ano"], ["custom", "Escolher"]]
export function PeriodPicker({ value, change }: { value: Period; change: (value: Period) => void }) {
  const { lists: { today } } = useCrm()
  return <div className="grid gap-3">
    <ChoiceGroup label="Período" value={value.choice} options={names} change={choice => change(choice === "custom" ? { ...value, choice } : periodOf(choice as PeriodName, today))} />
    {value.choice === "custom" && <div className="grid grid-cols-2 gap-3">
      <Field type="date" label="De" value={value.from} input={{ max: value.to }} onChange={e => e.target.value && change({ ...value, from: e.target.value })} />
      <Field type="date" label="Até" value={value.to} input={{ min: value.from, max: today }} onChange={e => e.target.value && change({ ...value, to: e.target.value })} />
    </div>}
  </div>
}

/** A figure with its name, as a button when it leads somewhere. */
export function Figure({ label, value, detail, open }: { label: string; value: ReactNode; detail?: ReactNode; open?: () => void }) {
  const inside = <><span className="text-[.94rem] font-normal">{label}</span><strong className="text-[1.5rem] leading-tight">{value}</strong>{detail && <small className="font-normal text-muted">{detail}</small>}</>
  const layout = "grid min-h-24 content-start justify-start justify-items-start gap-1 p-3 text-left [overflow-wrap:anywhere]"
  return open ? <Button className={layout} onClick={open}>{inside}</Button> : <div className={`${layout} rounded-md border border-solid border-rule bg-white`}>{inside}</div>
}
export const figures = "grid grid-cols-2 gap-3 min-[761px]:grid-cols-4"
