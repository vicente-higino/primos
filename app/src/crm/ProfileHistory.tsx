import { useState } from "react"
import Button from "@mui/material/Button"
import { creditLabels } from "../credit"
import type { RestaurantOrder } from "../domain"
import { Loaded, Panel, reais } from "../financial/parts"
import { useLive } from "../live"
import SearchField from "../SearchField"
import { managementRow, summaryClass } from "../styles"
import { menuLabel, money, typeLabels } from "../ticketLabels"
import { ChoiceGroup, Empty, Field } from "../ui"
import { useReport } from "../useReport"
import { useCrm } from "./context"
import { MultiChoice, usePost, when } from "./customerParts"
import { channels, consentSources, timelineKinds, type Timeline, type TimelineEntry, type TimelineKind } from "./model"

const orderTitles: Record<string, string> = { new: "Pedido novo", preparing: "Pedido em preparo", ready: "Pedido pronto", completed: "Pedido concluído", canceled: "Pedido cancelado", refund: "Reembolso" }
const paymentTitles: Record<string, string> = { paid: "Pagamento", repaid: "Pagamento de fiado", reversed: "Pagamento estornado" }
const benefitKinds: Record<string, string> = { promotion: "Promoção", coupon: "Cupom", reward: "Recompensa", manual: "Desconto da equipe" }
const benefitStates: Record<string, string> = { reserved: "em pedido aberto", used: "usado", released: "devolvido" }

function titleOf({ kind, title }: TimelineEntry) {
  const [first, second] = title.split(":")
  switch (kind) {
    case "orders": return orderTitles[title] ?? title
    case "payments": return paymentTitles[title] ?? title
    case "benefits": return title === "issued" ? "Cupom emitido" : title === "granted" ? "Recompensa recebida" : `${benefitKinds[first] ?? first} · ${benefitStates[second] ?? second}`
    case "credit": return "Fiado · " + (creditLabels[title as keyof typeof creditLabels] ?? title)
    case "consent": return `${channels[first as keyof typeof channels] ?? first}: ${second === "true" ? "permitiu" : "não permitiu"}`
    case "notes": return "Observação"
    case "points": case "cashback": return `${timelineKinds[kind]} · ${title}`
    default: return title
  }
}
const detailOf = (e: TimelineEntry) => e.kind === "consent" ? consentSources[e.detail as keyof typeof consentSources] ?? e.detail : e.detail

/** The customer's life here, newest first. `only` fixes one kind, as Permissões does. */
export function TimelinePanel({ customerId, only, title = "Histórico" }: { customerId: number; only?: TimelineKind; title?: string }) {
  const { access } = useCrm()
  const may: Partial<Record<TimelineKind, boolean>> = { payments: access["cash.allShifts"] || access["reports.view"], credit: access["credit.view"] || access["credit.manage"], profile: access["crm.audit"], consent: access["customers.consent"] }
  const kinds = (Object.keys(timelineKinds) as TimelineKind[]).filter(k => may[k] !== false)
  const [chosen, setChosen] = useState<TimelineKind[]>(only ? [only] : []), [search, setSearch] = useState(""), [from, setFrom] = useState(""), [to, setTo] = useState(""), [cursors, setCursors] = useState<string[]>([])
  const reset = () => setCursors([]), before = cursors.at(-1)
  const { data, failed, problem } = usePost<Timeline>(`customers/${customerId}/timeline`, { ...(chosen.length ? { kinds: chosen } : {}), ...(search.trim() ? { search: search.trim() } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), ...(before ? { before } : {}) })
  return <Panel title={title}>
    {!only && <div className="grid gap-3">
      <SearchField label="Buscar no histórico" value={search} update={v => { setSearch(v); reset() }} />
      <details><summary className={summaryClass}>Filtros{(chosen.length > 0 || from || to) && " · ativos"}</summary><div className="grid gap-3 pb-3">
      <MultiChoice label="Mostrar só" values={chosen} change={v => { setChosen(v); reset() }} options={kinds.map(k => [k, timelineKinds[k]] as const)} />
      <div className="grid grid-cols-2 gap-3"><Field type="date" label="De" value={from} onChange={e => { setFrom(e.target.value); reset() }} /><Field type="date" label="Até" value={to} onChange={e => { setTo(e.target.value); reset() }} /></div>
      </div></details>
    </div>}
    <Loaded what="histórico" data={data} failed={failed} problem={problem}>{page => <>
      {page.rows.length ? <ol aria-label={title} className="m-0 mt-3 list-none p-0">{page.rows.map(e => <li key={e.key} className={managementRow}>
        <div className="min-w-0 flex-1"><b>{titleOf(e)}{e.number && " · #" + e.number}</b><small>{[when(e.at), e.actor].filter(Boolean).join(" · ")}</small>{e.detail && <span className="block whitespace-pre-wrap">{detailOf(e)}</span>}</div>
        {e.cents !== null && <b className="whitespace-nowrap">{reais(e.cents)}</b>}
      </li>)}</ol> : <Empty>Nada registrado.</Empty>}
      {(cursors.length > 0 || page.next) && <div className="mt-3 flex flex-wrap gap-3">{cursors.length > 0 && <Button onClick={() => setCursors(cursors.slice(0, -1))}>Mais recentes</Button>}{page.next && <Button onClick={() => setCursors([...cursors, page.next!])}>Mais antigos</Button>}</div>}
    </>}</Loaded>
  </Panel>
}

/** The last 30 orders with their items, as in Clientes of Novo pedido. */
export function OrdersPanel({ customerId }: { customerId: number }) {
  const { online } = useLive(), { refresh } = useCrm(), { data, failed } = useReport<RestaurantOrder[]>(`/api/customers/${customerId}/orders`, online, refresh)
  return <Panel title="Últimos pedidos"><Loaded what="pedidos" data={data} failed={failed}>{orders => orders.length ? <div className="grid">{orders.map(o => <details key={o.id} className="border-0 border-t border-solid border-rule">
    <summary className="flex min-h-12 cursor-pointer flex-wrap justify-between gap-x-3 py-3"><b>#{o.number} · {when(o.createdAt)}</b><b>{money(o.total)}</b></summary>
    <div className="pb-3"><span>{typeLabels[o.orderType]}{o.canceled ? " · Cancelado" : ""}{o.delivery && " · " + o.delivery.address}</span>
      <ul className="my-2 pl-5">{o.lines.map(l => <li key={l.id}>{l.quantity}× {menuLabel(l.name)}{l.notes && " · " + l.notes}
        {[...new Set((l.parts ?? []).flatMap(p => p.instruction ? [p.instruction] : []))].map(text => <small key={text}>{text}</small>)}</li>)}</ul>
      {o.benefits?.items.map((b, i) => <small key={i}>{b.name}{b.amount > 0 && " · − " + money(b.amount)}</small>)}</div>
  </details>)}</div> : <Empty>Nenhum pedido.</Empty>}</Loaded></Panel>
}

export function HistoryTab({ customerId }: { customerId: number }) {
  const { access } = useCrm(), [view, setView] = useState<"timeline" | "orders">("timeline")
  return <div className="grid gap-4">
    {access["orders.create"] && <ChoiceGroup label="Ver" value={view} change={setView} options={[["timeline", "Tudo"], ["orders", "Pedidos com itens"]]} />}
    {view === "timeline" ? <TimelinePanel customerId={customerId} /> : <OrdersPanel customerId={customerId} />}
  </div>
}
