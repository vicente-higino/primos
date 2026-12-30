import { useId, useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { cents } from "../cash"
import { dateLabel } from "../finance"
import { addDays } from "../payments"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { ledgerLine, managementPanel, modalHeading, rowActions, summaryClass } from "../styles"
import { money } from "../ticketLabels"
import ReasonField from "../ReasonField"
import { ChoiceGroup, CloseButton, Empty, Field, Modal, SelectField, Loading } from "../ui"
import { useFinance } from "./context"
import { addMonths, drawerAccount, monthEnd, monthStart, type Category } from "./model"
import type { FlowDay, ResultGaps } from "./reports"

export const reais = (units: number) => money(units / 100)
/** As typed in a field: 1234,5 → "1234,50". */
export const typed = (units: number) => (units / 100).toFixed(2).replace(".", ",")
/** Centavos of a field, with a sign when the field accepts one. Null while it is not a value. */
export const read = (value: string) => { const text = value.trim(); const units = cents(text.replace(/^-/, "")); return units === null ? null : text.startsWith("-") ? -units : units }
export const percent = (value: number | null | undefined, digits = 1) => value === null || value === undefined ? "—" : value.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: digits })
export const quantityOf = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 3 })
export const shortDate = (day: string) => dateLabel(day).slice(0, 5)

export function Money({ label, value, change, hint, required = true, signed }: { label: string; value: string; change: (value: string) => void; hint?: ReactNode; required?: boolean; signed?: boolean }) {
  const wrong = !!value.trim() && (read(value) === null || (!signed && value.trim().startsWith("-")))
  return <Field label={label} required={required} value={value} error={wrong} hint={wrong ? "Valor inválido. Use reais, como 1250,90." : hint} input={{ inputMode: signed ? "text" : "decimal", maxLength: 16, autoComplete: "off" }} onChange={e => change(e.target.value)} />
}

export function Panel({ title, action, children, className = "" }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`${managementPanel} ${className}`} aria-label={typeof title === "string" ? title : undefined}>
    {(title || action) && <div className="mb-3 flex flex-wrap items-center justify-between gap-3">{title && <Typography variant="h2" className="mr-auto">{title}</Typography>}{action}</div>}
    {children}
  </section>
}
export function Line({ label, value, strong, tone = "" }: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: string }) {
  return <div className={`${ledgerLine} ${tone}`}><span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>{strong ? <strong className="whitespace-nowrap">{value}</strong> : <b className="whitespace-nowrap">{value}</b>}</div>
}
/** Loading, refused and empty, the same way everywhere. */
export function Loaded<T>({ what = "dados", data, failed, problem, children }: { /** Named while it loads: "Carregando contas…". */ what?: string; data: T | undefined; failed: boolean; problem?: string; children: (data: T) => ReactNode }) {
  const { online } = useLive()
  if (failed && !data) return <Notice severity="error">{problem || "Falha ao consultar. Confira a conexão e toque em Atualizar."}</Notice>
  if (!data) return !online ? <Empty>Aguarde a conexão.</Empty> : <Loading>Carregando {what}…</Loading>
  return <>{failed && <Notice severity="error">{problem || "Falha ao atualizar. Os dados podem estar desatualizados."}</Notice>}{children(data)}</>
}

export function Dialog({ title, busy, close, children, wide }: { title: string; busy?: boolean; close: () => void; children: ReactNode; wide?: boolean }) {
  const id = useId()
  return <Modal aria-labelledby={id} className={wide ? "w-[min(820px,96vw)]!" : ""} onCancel={e => busy ? e.preventDefault() : close()}>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 [overflow-wrap:anywhere]"><div className={modalHeading}><Typography variant="h2" id={id}>{title}</Typography><CloseButton disabled={busy} onClick={close} /></div>{children}</div>
  </Modal>
}
/** The end of a form: its error, then the action that records it. */
export function Submit({ error, busy, disabled, children, danger, back }: { error?: string; busy?: boolean; disabled?: boolean; children: ReactNode; danger?: boolean; back?: () => void }) {
  return <>{error && <p role="alert" className="text-danger!">{error}</p>}
    <div className={rowActions}>{back && <Button type="button" disabled={busy} onClick={back}>Voltar</Button>}
      <Button type="submit" variant={danger ? "outlined" : "contained"} color={danger ? "error" : "primary"} disabled={busy || disabled}>{busy ? "Registrando…" : children}</Button></div></>
}
/** A reason and one button, for corrections that keep their history. */
export function ReasonForm({ reasons, label = "Motivo", action, danger = true, busy, blocked, error, send, back }: { /** Common answers, as buttons. */ reasons: readonly string[]; label?: string; action: string; danger?: boolean; busy: boolean; blocked: boolean; error: string; send: (reason: string) => void; back: () => void }) {
  const [reason, setReason] = useState("")
  return <form className="my-3 grid gap-3 border-0 border-s-4 border-solid border-accent ps-3" onSubmit={e => { e.preventDefault(); send(reason) }}>
    <ReasonField label={label} reasons={reasons} value={reason} change={setReason} />
    <Submit error={error} busy={busy} disabled={blocked || !reason.trim()} danger={danger} back={back}>{action}</Submit>
  </form>
}

export function AccountChoice({ label = "Conta", value, change, except, drawer = true, error }: { label?: string; value: string; change: (id: string) => void; except?: string; drawer?: boolean; error?: string }) {
  const { lists } = useFinance(), accounts = lists.accounts.filter(a => a.id !== except && (drawer || a.id !== drawerAccount))
  return <ChoiceGroup label={label} value={value} change={change} maxButtons={6} placeholder="Escolha a conta" error={error}
    options={accounts.map(a => [a.id, a.name, a.ready ? { ...(a.id === drawerAccount && !lists.drawerOpen ? { detail: "Fechado" } : {}) } : { disabled: true, detail: "Sem saldo inicial" }] as const)} />
}
export function CategorySelect({ value, change, income, label = "Categoria", all, filter }: { value: string; change: (id: string) => void; income?: boolean; label?: string; all?: string; filter?: (c: Category) => boolean }) {
  const { lists } = useFinance(), shown = lists.categories.filter(c => (income === undefined || c.income === income) && (c.id === value || (!c.archived && !c.automatic)) && (!filter || filter(c)))
  const parents = shown.filter(c => !c.parentId)
  return <SelectField label={label} required={!all} value={value} onChange={e => change(e.target.value as string)}>
    <option value="" disabled={!all}>{all ?? "Escolha a categoria"}</option>
    {parents.map(p => <optgroup key={p.id} label={p.name}><option value={p.id}>{p.name} · geral</option>{shown.filter(c => c.parentId === p.id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
  </SelectField>
}
export function CenterSelect({ value, change, all }: { value: string; change: (id: string) => void; all?: string }) {
  const { lists } = useFinance()
  return <SelectField label="Centro de custo" value={value} onChange={e => change(e.target.value as string)}><option value="">{all ?? "Nenhum"}</option>{lists.centers.filter(c => !c.archived || c.id === value).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</SelectField>
}
export function SupplierSelect({ value, change, empty = "Sem cadastro" }: { value: string; change: (id: string) => void; empty?: string }) {
  const { lists } = useFinance()
  return <SelectField label="Fornecedor" value={value} onChange={e => change(e.target.value as string)}><option value="">{empty}</option>{lists.suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>
}

// ---- Periods

export type Period = { choice: string; from: string; to: string }
const names = { today: "Hoje", week: "7 dias", thirty: "30 dias", month: "Este mês", last: "Mês passado", quarter: "Trimestre", year: "Este ano", custom: "Escolher" } as const
export type PeriodName = keyof typeof names
export function periodOf(choice: PeriodName, today: string): Period {
  const month = monthStart(today), quarter = addMonths(month, -((Number(today.slice(5, 7)) - 1) % 3)), last = addMonths(month, -1)
  const [from, to] = choice === "today" ? [today, today] : choice === "week" ? [addDays(today, -6), today] : choice === "thirty" ? [addDays(today, -29), today] : choice === "last" ? [last, monthEnd(last)] : choice === "quarter" ? [quarter, today] : choice === "year" ? [today.slice(0, 4) + "-01-01", today] : [month, today]
  return { choice, from, to }
}
/** The same stretch before: the previous month for a month, otherwise the same number of days. */
export function previousOf({ from, to }: Pick<Period, "from" | "to">) {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
  if (from.endsWith("-01")) { const before = addMonths(from, -(to === monthEnd(to) ? (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1 : 1)); return { from: before, to: to === monthEnd(to) ? addDays(from, -1) : [addMonths(to, -1), addDays(from, -1)].sort()[0] } }
  return { from: addDays(from, -days - 1), to: addDays(from, -1) }
}
export function PeriodPicker({ value, change, options = ["month", "last", "quarter", "year", "custom"] }: { value: Period; change: (value: Period) => void; options?: PeriodName[] }) {
  const { lists: { today } } = useFinance()
  return <div className="grid gap-3"><ChoiceGroup label="Período" value={value.choice} change={choice => change(choice === "custom" ? { ...value, choice } : periodOf(choice as PeriodName, today))} options={options.map(o => [o, names[o]] as const)} />
    {value.choice === "custom" && <div className="grid grid-cols-2 gap-3"><Field type="date" label="De" value={value.from} input={{ min: "2020-01-01" }} onChange={e => e.target.value && change({ ...value, from: e.target.value })} /><Field type="date" label="Até" value={value.to} input={{ min: value.from }} onChange={e => e.target.value && change({ ...value, to: e.target.value })} /></div>}
  </div>
}

// ---- What a figure does not include

export function Gaps({ gaps }: { gaps: Partial<ResultGaps> }) {
  const plural = (n: number | undefined, one: string, many: string) => n ? `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}` : ""
  const list = [gaps.personnel && "Despesas com pessoal fora da conta: sem permissão", plural(gaps.withoutStock, "pedido sem consumo no estoque", "pedidos sem consumo no estoque"), plural(gaps.uncosted, "movimento de estoque sem custo", "movimentos de estoque sem custo"), plural(gaps.untracked, "ingrediente sem controle de estoque", "ingredientes sem controle de estoque"),
    plural(gaps.unrated, "entrega sem valor de entregador", "entregas sem valor de entregador"), plural(gaps.unknownFees, "recebimento sem taxa cadastrada", "recebimentos sem taxa cadastrada"), plural(gaps.estimatedBills, "conta com valor estimado", "contas com valor estimado"), plural(gaps.unbilled, "compra sem conta a pagar", "compras sem conta a pagar"),
    gaps.online?.orders ? `${gaps.online.orders} pedidos pagos no iFood fora da receita · ${reais(gaps.online.total)}` : ""].filter(Boolean)
  if (!list.length && !gaps.openPeriod) return null
  return <Notice severity="warning">{list.length ? "Dados incompletos. Este não é o lucro definitivo." : "Período em andamento."}
    {list.length > 0 && <details><summary className={summaryClass}>{gaps.openPeriod ? "Período em andamento · " : ""}{list.length} {list.length === 1 ? "pendência" : "pendências"}</summary><ul className="m-0 grid list-none gap-1 p-0 pb-2">{list.map(item => <li key={String(item)}>{item}</li>)}</ul></details>}</Notice>
}

// ---- Projected balance

/** One balance over time against zero. The table under it holds the same numbers. */
export function BalanceChart({ days, today, forecast }: { days: FlowDay[]; today: string; forecast?: boolean }) {
  const [at, setAt] = useState<number>()
  if (days.length < 2) return null
  const W = 960, H = 200, left = 8, right = 8, top = 22, bottom = 26, values = days.flatMap(d => forecast ? [d.balance, d.estimated] : [d.balance]), high = Math.max(0, ...values), low = Math.min(0, ...values), range = high - low || 1
  const x = (i: number) => left + i / (days.length - 1) * (W - left - right), y = (v: number) => top + (high - v) / range * (H - top - bottom)
  const line = (key: "balance" | "estimated") => days.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(d[key]).toFixed(1)}`).join("")
  const now = days.findIndex(d => d.day >= today), chosen = at === undefined ? undefined : days[at], lowest = days.reduce((a, d, i) => d.balance < days[a].balance ? i : a, 0)
  const move = (event: React.PointerEvent<SVGSVGElement>) => { const box = event.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(days.length - 1, Math.round(((event.clientX - box.left) / box.width * W - left) / (W - left - right) * (days.length - 1))))) }
  return <figure className="m-0 my-3">
    <div role="status" className="min-h-6 text-[.94rem]">{chosen ? <><b>{dateLabel(chosen.day)}</b> · Saldo {reais(chosen.balance)}{forecast && ` · Com vendas previstas ${reais(chosen.estimated)}`}</> : <span className="text-muted">Menor saldo {reais(days[lowest].balance)} em {dateLabel(days[lowest].day)}</span>}</div>
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full touch-pan-y" role="img" aria-label={`Saldo de ${dateLabel(days[0].day)} a ${dateLabel(days.at(-1)!.day)}. Menor saldo ${reais(days[lowest].balance)} em ${dateLabel(days[lowest].day)}.`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(undefined)}>
      <line x1={left} x2={W - right} y1={y(0)} y2={y(0)} stroke="var(--color-muted)" strokeWidth="1" /><text x={W - right} y={y(0) - 5} textAnchor="end" fontSize="12" fill="var(--color-muted)">zero</text>
      {low < 0 && <rect x={left} width={W - left - right} y={y(0)} height={y(low) - y(0)} fill="var(--color-danger)" opacity=".08" />}
      {now > 0 && <><line x1={x(now)} x2={x(now)} y1={top} y2={H - bottom} stroke="var(--color-rule)" strokeWidth="1" /><text x={x(now) + 4} y={top - 8} fontSize="12" fill="var(--color-muted)">hoje</text></>}
      {forecast && <path d={line("estimated")} fill="none" stroke="var(--color-muted)" strokeWidth="2" strokeDasharray="5 5" />}
      <path d={line("balance")} fill="none" stroke="var(--color-info)" strokeWidth="2.5" strokeLinejoin="round" />
      {[0, days.length - 1].map(i => <text key={i} x={x(i)} y={H - 7} textAnchor={i ? "end" : "start"} fontSize="12" fill="var(--color-muted)">{shortDate(days[i].day)}</text>)}
      {at !== undefined && <><line x1={x(at)} x2={x(at)} y1={top} y2={H - bottom} stroke="var(--color-muted)" strokeWidth="1" /><circle cx={x(at)} cy={y(days[at].balance)} r="5" fill="var(--color-info)" stroke="white" strokeWidth="2" /></>}
    </svg>
    {forecast && <figcaption className="flex flex-wrap gap-x-5 gap-y-1 text-[.9rem]"><span><span aria-hidden className="mr-2 inline-block w-6 border-0 border-t-[3px] border-solid border-info align-middle" />Confirmado e compromissos</span><span><span aria-hidden className="mr-2 inline-block w-6 border-0 border-t-2 border-dashed border-muted align-middle" />Com vendas previstas (estimativa)</span></figcaption>}
  </figure>
}

/** A table that becomes labelled lines on a phone. */
export function DataTable({ columns, rows, label, open }: { label: string; columns: { title: string; end?: boolean }[]; rows: { key: string | number; cells: ReactNode[]; tone?: string }[]; open?: (key: string | number) => void }) {
  return <div role="region" aria-label={label} tabIndex={0} className="max-w-full overflow-x-auto"><table className="w-full border-collapse tabular-nums max-[760px]:block [&_td]:border-0 [&_td]:border-t [&_td]:border-solid [&_td]:border-rule [&_td]:py-2.5 [&_td]:pr-4 [&_th]:py-2 [&_th]:pr-4 [&_th]:align-bottom [&_th]:text-[.9rem] [&_th]:font-semibold [&_th]:text-muted">
    <thead className="max-[760px]:sr-only"><tr>{columns.map(c => <th key={c.title} scope="col" className={c.end ? "text-right" : "text-left"}>{c.title}</th>)}</tr></thead>
    <tbody className="max-[760px]:block">{rows.map(row => <tr key={row.key} className={`max-[760px]:block max-[760px]:border-0 max-[760px]:border-t max-[760px]:border-solid max-[760px]:border-rule max-[760px]:py-2.5 ${row.tone ?? ""}`}>
      {row.cells.map((cell, i) => <td key={i} className={`${columns[i].end ? "text-right whitespace-nowrap" : "[overflow-wrap:anywhere]"} max-[760px]:flex max-[760px]:justify-between max-[760px]:gap-3 max-[760px]:border-0! max-[760px]:py-1! max-[760px]:pr-0!`}>
        <span className={`text-muted min-[761px]:hidden ${i ? "" : "sr-only"}`}>{columns[i].title}</span><span className={i ? "" : "font-semibold"}>{i === 0 && open ? <Button variant="text" className="min-h-12 justify-start px-0 text-left underline" onClick={() => open(row.key)}>{cell}</Button> : cell}</span></td>)}
    </tr>)}</tbody></table></div>
}
export function More({ offset, more, step, change }: { offset: number; more: boolean; step: number; change: (offset: number) => void }) {
  return offset > 0 || more ? <div className="mt-3 flex flex-wrap gap-3">{offset > 0 && <Button onClick={() => change(Math.max(0, offset - step))}>Anteriores</Button>}{more && <Button onClick={() => change(offset + step)}>Próximos</Button>}</div> : null
}
