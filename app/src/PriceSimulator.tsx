import { useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { cents } from "./cash"
import type { RecipeRow } from "./financial/profitability"
import { readPercent, simulate } from "./financial/simulator"
import { amountText, larger, parseAmount } from "./stock"
import { Notice } from "./Shell"
import { actionLine, ledgerLine, summaryClass } from "./styles"
import { money } from "./ticketLabels"
import { Field, PlainInput } from "./ui"

const typed = (value: number) => (value / 100).toFixed(2).replace(".", ",")
const reais = (value: number) => money(value / 100)
const signed = (value: number, text: string) => (value > 0 ? "+" : "") + text
const percent = (value: number | null) => value === null ? "—" : value.toLocaleString("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 })
const count = (value: number) => value.toLocaleString("pt-BR") + (value === 1 ? " unidade" : " unidades")
const scale = (row: RecipeRow) => larger[row.unit] ? 1000 : 1
/** A quantity or a cost as typed, zero included. Null while it is not a value. */
const amount = (text: string) => /^\d{1,9}([.,]\d{1,6})?$/.test(text.trim()) ? parseAmount(text.trim()) : null

type Typed = { price: string; target: string; volume: string; percent: string; fixed: string; rows: Record<string, { quantity?: string; cost?: string }> }

/**
 * Tries a price against today's recipe. Everything typed lives here and goes nowhere: no request, nothing kept in the browser.
 * `price` in centavos. `volume` is a month of sales when the screen knows it.
 */
export default function PriceSimulator({ name, price, rows, volume, percent: charged, edit }: { name: string; price: number; rows: RecipeRow[]; volume?: number; /** Share of the price the channel keeps, to start with. */ percent?: number; /** Opens the product in Cardápio. */ edit?: () => void }) {
  const start: Typed = { price: typed(price), target: "", volume: volume ? String(volume) : "", percent: charged ? amountText(Math.round(charged * 10_000) / 100) : "", fixed: "", rows: {} }
  const [form, setForm] = useState(start), set = (part: Partial<Typed>) => setForm({ ...form, ...part })
  const change = (row: RecipeRow, part: { quantity?: string; cost?: string }) => set({ rows: { ...form.rows, [row.key]: { ...form.rows[row.key], ...part } } })
  const quantityOf = (row: RecipeRow) => form.rows[row.key]?.quantity ?? amountText(row.quantity), costOf = (row: RecipeRow) => form.rows[row.key]?.cost ?? (row.unitCost === null ? "" : amountText(row.unitCost * scale(row)))
  const tried = rows.map(row => ({ row, quantity: amount(quantityOf(row)), cost: amount(costOf(row)) }))
  const wrong = tried.filter(t => t.quantity === null || t.cost === null && costOf(t.row).trim()), missing = tried.filter(t => !costOf(t.row).trim() && t.quantity !== 0)
  const next = cents(form.price), target = form.target.trim() ? readPercent(form.target) : null, rate = form.percent.trim() ? readPercent(form.percent) : 0, fixed = form.fixed.trim() ? cents(form.fixed) : 0, units = form.volume.trim() ? Number(form.volume) : null
  const badTarget = !!form.target.trim() && target === null, unknown = rows.some(row => row.unitCost === null)
  const now = rows.reduce((sum, row) => sum + (row.unitCost ?? 0) * row.quantity * 100, 0), cost = tried.reduce((sum, t) => sum + (t.quantity ?? 0) * (t.cost ?? 0) / scale(t.row) * 100, 0)
  const ready = next !== null && rate !== null && fixed !== null && !wrong.length && !missing.length && rows.length > 0
  // Without today's cost there is nothing to compare with, only the new price.
  const r = ready ? simulate({ current: { price, cost: unknown ? cost : now }, proposed: { price: next, cost }, percent: rate, fixed, target, volume: units ?? 0 }) : null
  const touched = JSON.stringify(form) !== JSON.stringify(start), extras = (rate ?? 0) > 0 || (fixed ?? 0) > 0
  const line = (label: string, before: string, after: string, difference = "", tone = "") => <tr key={label}><th scope="row" className="border-0 border-t border-solid border-rule py-2.5 pr-3 text-left font-normal">{label}</th>
    <td className="border-0 border-t border-solid border-rule py-2.5 pr-3 text-right whitespace-nowrap">{before}</td><td className={`border-0 border-t border-solid border-rule py-2.5 text-right font-bold whitespace-nowrap ${tone}`}>{after}{difference && <small className="block font-normal">{difference}</small>}</td></tr>
  const answer = (label: ReactNode, value: ReactNode, action?: ReactNode) => <div className={ledgerLine + " items-center!"}><span className="min-w-0">{label}</span><span className="flex flex-wrap items-center gap-3"><b>{value}</b>{action}</span></div>
  return <section aria-label={"Simular preço de " + name} className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><Typography variant="h3" className="text-[1.15rem]">Simulação <span className="font-normal text-muted">· nada é salvo</span></Typography><Button disabled={!touched} onClick={() => setForm(start)}>Recomeçar</Button></div>
    <div className="grid grid-cols-2 gap-3 min-[900px]:grid-cols-3">
      <Field label="Novo preço (R$)" value={form.price} error={next === null} input={{ inputMode: "decimal", maxLength: 12, autoComplete: "off" }} onChange={e => set({ price: e.target.value })} />
      <Field label="Margem desejada (%)" value={form.target} error={badTarget} input={{ inputMode: "decimal", maxLength: 6, autoComplete: "off" }} onChange={e => set({ target: e.target.value })} />
      <Field label="Unidades por mês" value={form.volume} className="max-[899px]:col-span-2" input={{ inputMode: "numeric", maxLength: 7, autoComplete: "off" }} onChange={e => set({ volume: e.target.value.replace(/\D/g, "") })} />
    </div>
    <details><summary className={summaryClass}>Mudar ingredientes{tried.some(t => form.rows[t.row.key]) && " · alterados"}</summary><div className="grid gap-3 pb-2">
      {tried.map(({ row, quantity, cost: each }) => <div key={row.key} role="group" aria-label={row.name} className="grid grid-cols-2 items-end gap-x-3 gap-y-1 border-0 border-t border-solid border-rule pt-3 sm:grid-cols-[minmax(0,1fr)_150px_170px]">
        <b className="col-span-full min-w-0 self-center sm:col-span-1">{row.name}{row.packaging && <small className="font-normal text-muted"> · embalagem</small>}</b>
        <label className="grid gap-1 text-[.9rem]"><span>Quantidade ({row.unit})</span><PlainInput label={`Quantidade de ${row.name} (${row.unit})`} value={quantityOf(row)} error={quantity === null} input={{ inputMode: "decimal", maxLength: 12, autoComplete: "off" }} onChange={e => change(row, { quantity: e.target.value })} /></label>
        <label className="grid gap-1 text-[.9rem]"><span>Custo (R$ por {larger[row.unit] ?? row.unit})</span><PlainInput label={`Custo de ${row.name} por ${larger[row.unit] ?? row.unit}`} value={costOf(row)} error={each === null} input={{ inputMode: "decimal", maxLength: 12, autoComplete: "off" }} onChange={e => change(row, { cost: e.target.value })} /></label>
      </div>)}</div></details>
    <details><summary className={summaryClass}>Outras despesas{extras && " · incluídas"}</summary><div className="grid grid-cols-2 gap-3 pb-2">
      <Field label="Parte do preço (%)" value={form.percent} error={rate === null} hint={charged ? "Comissão do iFood" : "Hipótese: taxa ou comissão"} input={{ inputMode: "decimal", maxLength: 6, autoComplete: "off" }} onChange={e => set({ percent: e.target.value })} />
      <Field label="Por unidade (R$)" value={form.fixed} error={fixed === null} hint="Hipótese: entrega ou brinde" input={{ inputMode: "decimal", maxLength: 12, autoComplete: "off" }} onChange={e => set({ fixed: e.target.value })} />
    </div></details>
    <div aria-live="polite">{!r ? <Notice severity="warning">{missing.length ? `Falta o custo de ${missing.slice(0, 3).map(t => t.row.name).join(", ")}${missing.length > 3 ? ` e mais ${missing.length - 3}` : ""}. Informe em Mudar ingredientes.` : !rows.length ? "Este produto não tem receita. Cadastre os ingredientes para simular." : "Confira os valores marcados."}</Notice> : <>
      <table className="w-full border-collapse tabular-nums"><caption className="sr-only">Hoje e com a simulação</caption><thead><tr className="text-[.9rem] text-muted"><td /><th scope="col" className="pb-1 pr-3 text-right font-semibold">Hoje</th><th scope="col" className="pb-1 text-right font-semibold">Simulado</th></tr></thead><tbody>
        {line("Preço", reais(r.now.price), reais(r.next.price))}
        {line("Ingredientes e embalagem", unknown ? "Incompleto" : reais(r.now.cost), reais(r.next.cost))}
        {extras && line("Outras despesas", reais(r.now.price - r.now.cost - r.now.unit), reais(r.next.price - r.next.cost - r.next.unit))}
        {line("Contribuição por unidade", unknown ? "—" : reais(r.now.unit), reais(r.next.unit), unknown ? "" : signed(Math.round(r.difference.unit), reais(r.difference.unit)), r.next.unit < 0 ? "text-danger" : "")}
        {line(extras ? "Margem após essas despesas" : "Margem bruta", unknown ? "—" : percent(r.now.margin), percent(r.next.margin), "", r.next.unit < 0 ? "text-danger" : "")}
        {units !== null && units > 0 && line(`Contribuição com ${count(units)}`, unknown ? "—" : reais(r.now.monthly), reais(r.next.monthly), unknown ? "" : signed(Math.round(r.difference.monthly), reais(r.difference.monthly)), r.next.monthly < 0 ? "text-danger" : "")}
      </tbody></table>
      <div className="mt-3">
        {r.required !== null && answer(`Preço para margem de ${percent(target)}`, reais(r.required), <Button disabled={r.required === next} onClick={() => set({ price: typed(r.required!) })}>Usar</Button>)}
        {r.impossible && <Notice severity="warning">Nenhum preço chega a {percent(target)} de margem com essas despesas.</Notice>}
        {r.breakEven !== null ? answer("Preço mínimo para não perder", reais(r.breakEven)) : <Notice severity="warning">Essas despesas levam o preço inteiro. Nenhum preço cobre o custo.</Notice>}
        {!unknown && !!units && r.spare !== null && r.spare > 0 && answer("Pode vender a menos e manter a contribuição de hoje", count(r.spare))}
        {!unknown && !!units && r.extra !== null && answer("Precisa vender a mais para manter a contribuição de hoje", count(r.extra))}
      </div>
      {!!units && <small className="mt-2 block text-muted">Considera as unidades informadas nos dois casos. Não prevê se os clientes vão comprar mais ou menos.</small>}</>}</div>
    {edit && <div className={actionLine}><Button onClick={edit}>Abrir no Cardápio</Button></div>}
  </section>
}
