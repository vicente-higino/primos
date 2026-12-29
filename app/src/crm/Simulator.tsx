import { useState } from "react"
import Button from "@mui/material/Button"
import { ApiError, request } from "../api"
import { channelItems } from "../channelPrices"
import type { OrderSource } from "../domain"
import { DataTable, Line, Panel, percent, reais } from "../financial/parts"
import { useLive } from "../live"
import type { Choices } from "../recipes"
import { matchesAll, searchTerms } from "../search"
import SearchField from "../SearchField"
import { Notice } from "../Shell"
import { formRow, rowActions } from "../styles"
import { sourceLabels, typeLabels } from "../ticketLabels"
import { ChoiceGroup, Field, SelectField, Stepper } from "../ui"
import { useCrm } from "./context"
import type { Priced, Shopper } from "./engine"
import { Check, CountInput, DayInput, MoneyInput, Picks } from "./Inputs"
import LineForm, { lineProblem, startLine, type SimLine } from "./LineForm"
import type { CustomerPage } from "./model"
import { minuteOf } from "./engine"
import type { OrderType } from "./offers"

type Person = Omit<Shopper, "id">
/** A test the manager can repeat. Only made-up people are saved, never a real customer. */
type Scenario = {
  lines: SimLine[]; source: OrderSource; orderType: OrderType; method: string; areaId: string; feeCents: number; day: string; time: string
  who: "none" | "fictional" | "real"; person: Person; points: number; cashback: number
  codes: string; rewards: number[]; choices: number[]; useCashback: number
}
type Reply = { priced: Priced; lines: { id: string; name: string; units: number; unitCents: number }[]; earned: { points: number; cashback: number; stamps: number }; rewards: { offerId: number; name: string; points: number }[]
  costs: { ingredientsCents: number; missing: boolean; feeCents: number | null; contributionCents: number | null; margin: number | null } | null }

const storage = "primos.promotion-scenarios"
type Saved = { name: string; scenario: Scenario }
function readSaved(): Saved[] { try { const list: unknown = JSON.parse(localStorage.getItem(storage) ?? "[]"); return Array.isArray(list) ? list as Saved[] : [] } catch { return [] } }
function writeSaved(list: Saved[]) { try { localStorage.setItem(storage, JSON.stringify(list)); return true } catch { return false } }
const nobody: Person = { tags: [], segments: [], tier: null, enrolled: true, purchases: 0, spentCents: 0, firstOn: null, lastOn: null, registeredOn: null, birthday: null }
const localTime = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(11, 16)

function PersonFields({ value: p, change }: { value: Person; change: (value: Person) => void }) {
  const { lists } = useCrm(), set = (part: Partial<Person>) => change({ ...p, ...part })
  const born = p.birthday ? `2024-${String(p.birthday.month).padStart(2, "0")}-${String(p.birthday.day).padStart(2, "0")}` : undefined
  return <div className="grid min-w-0 gap-3">
    <div className={formRow}><CountInput label="Compras anteriores" zero value={p.purchases} change={v => set({ purchases: v ?? 0 })} /><MoneyInput label="Já gastou" value={p.spentCents} change={v => set({ spentCents: v ?? 0 })} />
      <DayInput label="Primeira compra" value={p.firstOn ?? undefined} change={v => set({ firstOn: v ?? null })} /><DayInput label="Última compra" value={p.lastOn ?? undefined} change={v => set({ lastOn: v ?? null })} />
      <DayInput label="Cadastro" value={p.registeredOn ?? undefined} change={v => set({ registeredOn: v ?? null })} /><DayInput label="Aniversário (o ano não conta)" value={born} change={v => set({ birthday: v ? { month: Number(v.slice(5, 7)), day: Number(v.slice(8, 10)) } : null })} /></div>
    {lists.tiers.length > 0 && <ChoiceGroup label="Nível" maxButtons={8} value={p.tier ?? "none"} options={[["none", "Nenhum"], ...lists.tiers.map(t => [t.id, t.name] as const)]} change={tier => set({ tier: tier === "none" ? null : tier })} />}
    {lists.segments.length > 0 && <Picks label="Segmentos" options={lists.segments} value={p.segments} change={segments => set({ segments })} />}
    {lists.tags.some(t => !t.archived) && <Picks label="Etiquetas" options={lists.tags.filter(t => !t.archived)} value={p.tags} change={tags => set({ tags })} />}
    <Check label="Entrou na fidelidade" value={p.enrolled} change={enrolled => set({ enrolled })} />
  </div>
}
function CustomerSearch({ chosen, choose }: { chosen: { id: number; name: string } | undefined; choose: (customer: { id: number; name: string } | undefined) => void }) {
  const [search, setSearch] = useState(""), [found, setFound] = useState<CustomerPage["rows"]>(), [problem, setProblem] = useState("")
  async function look() { setProblem(""); try { setFound((await request<CustomerPage>("/api/crm/customers", { method: "POST", body: JSON.stringify({ search }) })).rows.slice(0, 8)) } catch (reason) { setProblem(reason instanceof ApiError ? reason.message : "Não foi possível buscar.") } }
  if (chosen) return <div className="flex flex-wrap items-center gap-3"><b>{chosen.name}</b><Button onClick={() => choose(undefined)}>Trocar</Button></div>
  return <div className="grid gap-2"><Field label="Nome ou telefone" type="search" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void look() } }} action={<Button className="min-h-14" disabled={!search.trim()} onClick={() => void look()}>Buscar</Button>} />
    {problem && <p role="alert" className="text-danger!">{problem}</p>}{found?.map(c => <Button key={c.id} className="justify-start text-left" onClick={() => choose(c)}>{c.name}</Button>)}{found && !found.length && <span className="text-muted">Ninguém encontrado.</span>}</div>
}

const row = (label: string, cents: number, strong = false) => <Line label={label} value={reais(cents)} strong={strong} />
function Answer({ reply }: { reply: Reply }) {
  const { priced: p, lines, earned, costs } = reply, discounts = p.applied.reduce((sum, a) => sum + a.itemCents, 0)
  return <div className="grid min-w-0 gap-4">
    <Panel title="Total"><div>{row("Itens sem desconto", p.itemsCents)}{p.applied.map(a => <Line key={a.kind + a.offerId} label={a.name} value={a.itemCents + a.feeCents ? "− " + reais(a.itemCents + a.feeCents) : "Para depois"} tone="text-ok" />)}
      {p.cashbackCents > 0 && <Line label="Cashback" value={"− " + reais(p.cashbackCents)} tone="text-ok" />}{p.feeCents > 0 && row("Taxa de entrega", p.feeCents)}{row("Cliente paga", p.totalCents, true)}</div>{p.notes.map(n => <Notice key={n} severity="info">{n}</Notice>)}</Panel>
    <Panel title="Ganha depois de pago"><Line label="Pontos" value={earned.points.toLocaleString("pt-BR")} /><Line label="Cashback" value={reais(earned.cashback)} /><Line label="Selos" value={earned.stamps} /></Panel>
    {p.excluded.length > 0 && <Panel title="Não se aplicaram">{p.excluded.map((e, i) => <Line key={i} label={e.name} value={<span className="font-normal whitespace-normal text-muted">{e.reason}</span>} />)}</Panel>}
    {discounts + p.cashbackCents > 0 && <Panel title="Desconto por item"><DataTable label="Desconto por item" columns={[{ title: "Item" }, { title: "Preço", end: true }, { title: "Desconto", end: true }, { title: "Cashback", end: true }, { title: "Fica", end: true }]}
      rows={p.lines.map(l => { const line = lines.find(x => x.id === l.id)!; return { key: l.id, cells: [`${line.units}× ${line.name}`, reais(l.gross), reais(l.discount), reais(l.cashback), reais(l.gross - l.discount - l.cashback)] } })} /></Panel>}
    {costs && <Panel title="Custo estimado"><Line label={costs.missing ? "Ingredientes com custo cadastrado" : "Ingredientes"} value={reais(costs.ingredientsCents)} /><Line label="Taxa do pagamento" value={costs.feeCents === null ? "Desconhecida" : reais(costs.feeCents)} />
      <Line label="Sobra estimada" strong tone={costs.contributionCents !== null && costs.contributionCents < 0 ? "text-danger" : ""} value={costs.contributionCents === null ? "Faltam custos" : `${reais(costs.contributionCents)} · ${percent(costs.margin)}`} /></Panel>}
    {reply.rewards.length > 0 && <Panel title="Recompensas por pontos">{reply.rewards.map(r => <Line key={r.offerId} label={r.name} value={r.points.toLocaleString("pt-BR") + " pontos"} />)}</Panel>}
  </div>
}

export default function Simulator() {
  const { lists, access } = useCrm(), { menu, online, plan } = useLive(), items = menu?.items ?? []
  const [s, setScenario] = useState<Scenario>(() => ({ lines: [], source: "Counter", orderType: "Pickup", method: "", areaId: "default", feeCents: 0, day: lists.today, time: localTime(), who: "none", person: nobody, points: 0, cashback: 0, codes: "", rewards: [], choices: [], useCashback: 0 }))
  const [search, setSearch] = useState(""), [customer, setCustomer] = useState<{ id: number; name: string }>(), [reply, setReply] = useState<Reply>(), [problem, setProblem] = useState(""), [busy, setBusy] = useState(false), [version, setVersion] = useState(0)
  const [saved, setSaved] = useState(readSaved), [name, setName] = useState("")
  const set = (part: Partial<Scenario>) => { setScenario({ ...s, ...part }); setReply(undefined); setProblem("") }
  const terms = searchTerms(search), found = terms.length ? items.filter(i => i.availability === "active" && matchesAll([i.name, i.category], terms)).slice(0, 8) : []
  const incomplete = s.lines.map(l => lineProblem(l, items)).find(Boolean) ?? "", person = s.who !== "none", live = (kind: string) => lists.offers.filter(o => o.kind === kind && o.status === "active")
  const area = plan.areas.find(a => a.id === s.areaId), suggested = area?.feeCents ?? plan.feeCents
  function add(id: string) { const sold = channelItems(items, s.source), item = sold.find(i => i.id === id)!; set({ lines: [...s.lines, startLine(item, sold, "l" + Date.now().toString(36))] }); setSearch("") }
  function setLine(at: number, line: SimLine) { set({ lines: line.quantity ? s.lines.map((l, i) => i === at ? line : l) : s.lines.filter((_, i) => i !== at) }) }
  async function run() {
    setBusy(true); setProblem("")
    const known = s.who === "real" ? customer?.id ?? null : null
    try {
      setReply(await request<Reply>("/api/crm/simulate", { method: "POST", body: JSON.stringify({ source: s.source, orderType: s.orderType, method: s.method || null, areaId: s.orderType === "Delivery" ? s.areaId : null, feeCents: s.orderType === "Delivery" ? s.feeCents : 0, customerId: known, day: s.day, minute: minuteOf(s.time), points: s.points, cashback: s.cashback, shopper: s.who === "fictional" ? s.person : null,
        lines: s.lines.map(l => ({ id: l.id, productId: l.productId, name: items.find(i => i.id === l.productId)!.name, quantity: l.quantity, changes: l.changes satisfies Choices })),
        asked: { codes: s.codes.split(/[,;]+/).map(c => c.trim()).filter(Boolean).slice(0, 5), rewards: person ? s.rewards.map(offerId => ({ offerId })) : [], choices: s.choices, cashback: person ? s.useCashback : 0 } }) }))
    } catch (reason) { setProblem(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Tente novamente.") } finally { setBusy(false) }
  }
  function keep() {
    const list = [...saved.filter(x => x.name !== name.trim()), { name: name.trim(), scenario: s.who === "real" ? { ...s, who: "none" as const } : s }]
    if (writeSaved(list)) { setSaved(list); setName("") } else setProblem("Este navegador não permite salvar.")
  }
  if (!menu) return <Notice severity="info">O simulador precisa do cardápio. Sua função não abre pedidos.</Notice>
  return <div className="grid min-w-0 gap-4">
    <Notice severity="info">Simulação: nenhum pedido, cupom, saldo ou estoque é alterado.</Notice>
    <div key={version} className="grid min-w-0 items-start gap-4 min-[980px]:grid-cols-2">
      <div className="grid min-w-0 gap-4">
        {saved.length > 0 && <Panel title="Cenários salvos"><div className="grid gap-2">{saved.map(x => <div key={x.name} className="flex gap-2"><Button className="flex-1 justify-start text-left" onClick={() => { setScenario({ ...x.scenario, lines: x.scenario.lines.filter(l => items.some(i => i.id === l.productId)) }); setReply(undefined); setVersion(version + 1) }}>{x.name}</Button><Button aria-label={"Apagar cenário " + x.name} onClick={() => { const list = saved.filter(y => y !== x); if (writeSaved(list)) setSaved(list) }}>Apagar</Button></div>)}</div></Panel>}
        <Panel title="Itens"><div className="grid min-w-0 gap-3"><SearchField label="Buscar produto" value={search} update={setSearch} />{found.map(i => <Button key={i.id} className="justify-between text-left" onClick={() => add(i.id)}><span>{i.name}</span><span>{reais(Math.round((i.prices[s.source] ?? i.base) * 100))}</span></Button>)}{!!terms.length && !found.length && <span className="text-muted">Nada encontrado.</span>}
          {s.lines.map((l, i) => { const item = items.find(x => x.id === l.productId), issue = lineProblem(l, items); return <article key={l.id} aria-label={item?.name} className="grid min-w-0 gap-3 border-0 border-t border-solid border-rule pt-3">
            <div className="flex flex-wrap items-center justify-between gap-3"><b>{item?.name ?? "Item fora do cardápio"}</b><Stepper name={item?.name ?? "item"} value={l.quantity} decrease={() => setLine(i, { ...l, quantity: l.quantity - 1 })} increase={() => setLine(i, { ...l, quantity: l.quantity + 1 })} /></div>
            <LineForm line={l} items={items} change={next => setLine(i, next)} />{issue && <span role="alert" className="text-danger">{issue}</span>}</article> })}</div></Panel>
        <Panel title="Pedido"><div className="grid min-w-0 gap-3"><ChoiceGroup label="Tipo" value={s.orderType} options={(Object.keys(typeLabels) as OrderType[]).map(t => [t, typeLabels[t]] as const)} change={orderType => set({ orderType, ...(orderType === "Delivery" && !s.feeCents ? { feeCents: suggested } : {}) })} />
          <ChoiceGroup label="Canal" value={s.source} options={(Object.keys(sourceLabels) as OrderSource[]).map(t => [t, sourceLabels[t]] as const)} change={source => set({ source })} />
          {s.orderType === "Delivery" && <div className={formRow}><SelectField label="Área" value={s.areaId} onChange={e => { const id = e.target.value as string; set({ areaId: id, feeCents: plan.areas.find(a => a.id === id)?.feeCents ?? plan.feeCents }) }}>{lists.areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectField><MoneyInput key={s.areaId} label="Taxa de entrega" value={s.feeCents} change={v => set({ feeCents: v ?? 0 })} /></div>}
          <ChoiceGroup label="Pagamento" maxButtons={7} value={s.method || "none"} options={[["none", "Ainda não sabe"], ...lists.methods.filter(m => m.active).map(m => [m.id, m.name] as const)]} change={v => set({ method: v === "none" ? "" : v })} />
          <div className={formRow}><DayInput label="Dia" value={s.day} change={v => v && set({ day: v })} /><Field label="Hora" type="time" value={s.time} onChange={e => e.target.value && set({ time: e.target.value })} /></div></div></Panel>
        <Panel title="Cliente"><div className="grid min-w-0 gap-3"><ChoiceGroup label="Quem compra" value={s.who} options={[["none", "Sem cadastro"], ["fictional", "Fictício"], ...(access["customers.view"] ? [["real", "Cliente real"] as const] : [])]} change={who => set({ who })} />
          {s.who === "fictional" && <><PersonFields value={s.person} change={next => set({ person: next })} /><div className={formRow}><CountInput label="Pontos disponíveis" value={s.points} change={v => set({ points: v ?? 0 })} /><MoneyInput label="Cashback disponível" value={s.cashback} change={v => set({ cashback: v ?? 0 })} /></div></>}
          {s.who === "real" && <CustomerSearch chosen={customer} choose={next => { setCustomer(next); setReply(undefined) }} />}</div></Panel>
        <Panel title="O que o cliente pede para usar"><div className="grid min-w-0 gap-3"><Field label="Cupom" value={s.codes} input={{ maxLength: 120, autoCapitalize: "characters", autoComplete: "off" }} onChange={e => set({ codes: e.target.value.toUpperCase() })} />
          {live("promotion").some(o => o.trigger === "choice") && <Picks label="Promoções escolhidas no pedido" options={live("promotion").filter(o => o.trigger === "choice")} value={s.choices} change={choices => set({ choices })} />}
          {person && live("reward").length > 0 && <Picks label="Recompensas" options={live("reward")} value={s.rewards} change={rewards => set({ rewards })} />}{person && live("cashback").length > 0 && <MoneyInput label="Usar de cashback" value={s.useCashback} change={v => set({ useCashback: v ?? 0 })} />}</div></Panel>
      </div>
      <div className="grid min-w-0 gap-4 min-[980px]:sticky min-[980px]:top-3" aria-live="polite">
        <div className={rowActions}><Button variant="contained" color="primary" className="flex-1" disabled={!online || busy || !s.lines.length || !!incomplete || (s.who === "real" && !customer)} onClick={() => void run()}>{busy ? "Calculando…" : "Simular"}</Button></div>
        {problem && <p role="alert" className="m-0 text-danger">{problem}</p>}{reply && <Answer reply={reply} />}
        {s.lines.length > 0 && <form className="grid grid-cols-[1fr_auto] items-end gap-2" onSubmit={e => { e.preventDefault(); if (name.trim()) keep() }}><Field label="Salvar cenário como" value={name} input={{ maxLength: 60 }} onChange={e => setName(e.target.value)} /><Button type="submit" className="min-h-14" disabled={!name.trim()}>Salvar</Button></form>}
      </div>
    </div>
  </div>
}
