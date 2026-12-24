import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { addressText } from "../addresses"
import { phoneText } from "./phone"
import { DataTable, Dialog, Line, Loaded, Panel, Submit } from "../financial/parts"
import { useLive } from "../live"
import type { Access } from "../permissions"
import { Notice } from "../Shell"
import { card, rowActions } from "../styles"
import { money } from "../ticketLabels"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup, PageHeading } from "../ui"
import { useReport } from "../useReport"
import type { OnlineInbox, OnlineRow, PixReturn } from "./admin"
import { kindLabels, pauses, rejections, type Pause, type Rejection } from "./config"
import { whenText } from "./hours"
import { left } from "./OnlineAlert"
import { TableBoard } from "./Tables"
import { useStoreCall } from "./useStoreCall"

const reais = (cents: number) => money(cents / 100), states = { submitted: "Espera resposta", accepted: "Aceito", rejected: "Recusado", expired: "Venceu sem resposta", canceled: "Cancelado pelo cliente" } as const
const stamp = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }), at = (t: string) => stamp.format(new Date(t))
type Ask = { kind: "reject" | "clarify" | "agreed"; row: OnlineRow }

function Order({ row, access, call, ask, openOrder }: { row: OnlineRow; access: Access; call: ReturnType<typeof useStoreCall>; ask: (ask: Ask) => void; openOrder: (id: string) => void }) {
  const { clock } = useLive(), { details: d } = row, waiting = row.state === "submitted" && Date.parse(row.deadline) > clock, [delay, setDelay] = useState("0"), late = waiting && Date.parse(row.deadline) - clock < 3 * 60_000
  const accept = () => row.short.length ? ask({ kind: "agreed", row }) : void call.send("accept", { id: row.id, ...(delay === "0" ? {} : { delay: Number(delay) }) })
  return <article className={`${card} gap-3 ${waiting ? "border-2! border-accent!" : ""}`} aria-label={"Pedido online " + row.code}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><Typography variant="h2">{row.code}{row.order && ` · #${row.order.number}`}</Typography><b className={waiting ? late ? "text-danger" : "text-accent" : row.state === "accepted" ? "text-ok" : "text-muted"}>{waiting ? left(row.deadline, clock) : states[row.state]}{row.order?.canceled && " · pedido cancelado"}</b></div>
    <p><b>{kindLabels[d.kind]}{d.table && " · Mesa " + d.table}</b> · {row.slot ? "agendado para " + whenText(Date.parse(row.slot), clock).replace(/^às /, "hoje às ") : (waiting ? "prometido em " + (d.prep + d.travel) + " min" : "previsto para " + at(row.promisedAt))} · enviado {at(row.createdAt)}</p>
    {(row.issue || row.cancelAsked) && <Notice severity="warning">{row.issue ?? "Cliente pediu o cancelamento"}</Notice>}
    {row.card && row.state !== "accepted" && <Notice severity={row.card === "paid" ? "success" : "warning"}>{row.card === "paid" ? <><b>Já pago com cartão · {reais(d.totalCents)}</b>{waiting && ". Se recusar, o valor volta sozinho para o cliente."}</> : row.card === "returning" ? "Devolvendo " + reais(d.totalCents) + " ao cartão do cliente." : reais(d.totalCents) + " devolvidos ao cartão do cliente."}</Notice>}
    {row.short.length > 0 && <Notice severity="error">{row.short.join(" · ")}</Notice>}
    <ul className="grid gap-2">{d.lines.map(l => <li key={l.id} className="border-0 border-t border-solid border-rule pt-2"><div className="flex justify-between gap-3"><b>{l.quantity}× {l.name}</b><span className="whitespace-nowrap">{reais(l.unitCents * l.quantity)}</span></div>{row.about[l.id]?.map(t => <div key={t} className="text-muted">{t}</div>)}{l.notes && <div className="font-semibold">“{l.notes}”</div>}</li>)}</ul>
    {d.notes && <p className="font-semibold">“{d.notes}”</p>}
    <div className="grid gap-0.5">{d.offers.map((o, i) => <p key={i} className="text-muted">{o.name} −{reais(o.cents)}</p>)}{d.kind === "delivery" && <p className="text-muted">Entrega {reais(d.feeCents)}{d.area?.name && " · " + d.area.name}</p>}<p><strong className="text-[1.15rem]">{reais(d.totalCents)}</strong> · {d.method ? d.method.prepay ? row.order?.pix ? d.method.name + ", ainda não confirmado" : d.method.name + (row.card === "paid" ? ", pago" : "") : d.method.name + (d.kind === "delivery" ? " na entrega" : " na retirada") : "no caixa"}{d.tenderedCents !== null && ` · troco para ${reais(d.tenderedCents)}`}</p></div>
    <div><p><b>{d.name || "Sem nome"}</b>{d.phone && <> · <a className="inline-flex min-h-12 items-center" href={"tel:" + d.phone}>{phoneText(d.phone)}</a></>}{row.linked ? " · conta vinculada" : row.known && ` · mesmo telefone de ${row.known.name}`}</p>
      {d.place && <p>{addressText({ street: d.place.street, district: d.place.district, city: d.place.city }, d.place.number, d.place.complement, d.place.cep)}{(d.place.reference || d.place.instructions) && <span className="block text-muted">{[d.place.reference, d.place.instructions].filter(Boolean).join(" · ")}</span>}</p>}</div>
    {waiting && <>{access["online.accept"] && access["online.times"] && <ChoiceGroup label="Somar ao prazo" compact value={delay} change={setDelay} options={[["0", "Nada"], ["10", "+10 min"], ["20", "+20 min"], ["30", "+30 min"]]} />}
      <div className="flex flex-wrap items-center gap-3">{access["online.accept"] && <Button variant="contained" color="primary" className="min-w-36" disabled={call.blocked || (row.short.length > 0 && !row.without)} onClick={accept}>Aceitar pedido</Button>}{access["online.accept"] && <><Button disabled={call.blocked} onClick={() => ask({ kind: "clarify", row })}>{row.issue ? "Mudar aviso" : "Falar com o cliente"}</Button><Button disabled={call.blocked} onClick={() => void call.send("extend", { id: row.id, minutes: 5 })}>+5 min para responder</Button></>}{access["online.reject"] && <Button color="error" className="ml-auto" disabled={call.blocked} onClick={() => ask({ kind: "reject", row })}>Recusar</Button>}</div></>}
    {row.order?.pix && <><Notice severity="warning">{row.order.pix.saidAt ? "Cliente avisou que pagou o Pix, " + at(row.order.pix.saidAt) + ". O Caixa confirma." : Date.parse(row.order.pix.payBy) > clock ? "Aguardando o Pix até " + at(row.order.pix.payBy) + "." + (row.order.pix.automatic ? " O Mercado Pago confirma." : "") : "O prazo do Pix terminou. Confira o banco e fale com o cliente."}</Notice>
      {access["online.accept"] && <div className="flex flex-wrap gap-3">{row.order.pix.automatic && <Button disabled={call.blocked} onClick={() => void call.send("pix-check", { orderId: row.order!.id })}>Conferir agora</Button>}<Button disabled={call.blocked} onClick={() => void call.send("charge-later", { orderId: row.order!.id, revision: row.order!.revision })}>{d.kind === "delivery" ? "Cobrar na entrega e preparar" : "Cobrar na retirada e preparar"}</Button></div>}</>}
    {row.order && !row.order.canceled && <div><Button onClick={() => openOrder(row.order!.id)}>Abrir em Pedidos</Button></div>}
    {row.message && !waiting && <p className="text-muted">Dito ao cliente: {row.message}</p>}{row.note && <p className="text-muted">Nota interna: {row.note}</p>}
    <details><summary className="min-h-12 cursor-pointer py-3 font-semibold text-ok">Histórico</summary>{row.events.map((e, i) => <p key={i} className="text-muted">{at(e.at)} · {e.action}{e.detail && " · " + e.detail} · {e.actor}</p>)}</details>
  </article>
}

function RejectForm({ row, close, call }: { row: OnlineRow; close: () => void; call: ReturnType<typeof useStoreCall> }) {
  const [reason, setReason] = useState<Rejection | "">(""), [message, setMessage] = useState(""), [note, setNote] = useState("")
  const submit = (e: FormEvent) => { e.preventDefault(); if (reason) void call.send("reject", { id: row.id, reason, message, note }, close) }
  return <Dialog title={"Recusar " + row.code} busy={call.busy} close={close}><form className="grid gap-4" onSubmit={submit}>
    <ChoiceGroup label="Motivo" value={reason} change={r => { setReason(r); setMessage(rejections[r][1]) }} options={(Object.keys(rejections) as Rejection[]).map(k => [k, rejections[k][0]] as const)} />
    <Field label="O cliente vai ler" required value={message} input={{ maxLength: 200 }} onChange={e => setMessage(e.target.value)} /><Field label="Nota interna" value={note} input={{ maxLength: 200 }} onChange={e => setNote(e.target.value)} />
    <Submit error={call.error} busy={call.busy} disabled={call.blocked || !reason || !message.trim()} danger back={close}>{row.card === "paid" ? "Recusar e devolver " + reais(row.details.totalCents) : "Recusar pedido"}</Submit></form></Dialog>
}
function ClarifyForm({ row, close, call }: { row: OnlineRow; close: () => void; call: ReturnType<typeof useStoreCall> }) {
  const [issue, setIssue] = useState(row.issue ?? "")
  return <Dialog title={"Falar com " + (row.details.name || row.code)} busy={call.busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void call.send("issue", { id: row.id, issue }, close) }}>
    {row.details.phone && <p><a className="inline-flex min-h-12 items-center text-[1.3rem] font-semibold" href={"tel:" + row.details.phone}>{phoneText(row.details.phone)}</a></p>}<Field label="O que confirmar" value={issue} input={{ maxLength: 200 }} onChange={e => setIssue(e.target.value)} />
    <Submit error={call.error} busy={call.busy} disabled={call.blocked} back={close}>{issue.trim() ? "Marcar no pedido" : "Retirar aviso"}</Submit></form></Dialog>
}

/** Pix that arrived and pays for nothing, and refunds that did not go through. Nothing goes back without this decision. */
function Returns({ rows, call, refresh }: { rows: PixReturn[]; call: ReturnType<typeof useStoreCall>; refresh: () => void }) {
  const [asking, setAsking] = useState<{ row: PixReturn; send: boolean }>(), row = asking?.row, close = () => { setAsking(undefined); refresh() }
  return <Panel title="Pagamentos para devolver">{rows.map(r => <section key={r.kind + r.id} aria-label={"Pagamento do pedido " + r.number} className="grid gap-2 border-0 border-t border-solid border-rule py-3">
    <div className="flex flex-wrap items-baseline justify-between gap-3"><b>{r.number} · {r.customer}</b><strong className="text-[1.15rem]">{reais(r.cents)}</strong></div>
    <p>{r.reason} · {at(r.at)}</p>{r.reference && <p className="text-muted [overflow-wrap:anywhere]">Operação {r.reference}</p>}
    <div className="flex flex-wrap items-center gap-3">{r.send && <Button variant="contained" color="primary" disabled={call.blocked} onClick={() => setAsking({ row: r, send: true })}>Devolver {reais(r.cents)}</Button>}<Button className="ml-auto" disabled={call.blocked} onClick={() => setAsking({ row: r, send: false })}>Já resolvi fora do Primos</Button></div></section>)}
    {asking && row && <Dialog title={asking.send ? "Devolver este pagamento?" : "Marcar como resolvido?"} busy={call.busy} close={close}><div className="grid gap-4"><Line label="Pedido" value={row.number + " · " + row.customer} /><Line label="Valor" value={reais(row.cents)} />
      <p>{asking.send ? "O Mercado Pago devolve o valor para a conta ou o cartão de quem pagou." : "Nenhum valor será enviado pelo Primos."}</p>{call.error && <p role="alert" className="text-danger">{call.error}</p>}
      <div className={rowActions}><Button disabled={call.busy} onClick={close}>Voltar</Button><Button variant="contained" color="primary" disabled={call.blocked} onClick={() => void call.send("pix-return", { kind: row.kind, id: row.id, send: asking.send }, close)}>{asking.send ? "Devolver " + reais(row.cents) : "Marcar como resolvido"}</Button></div></div></Dialog>}</Panel>
}

/** Switches that act at once: pause, extra minutes and automatic acceptance. */
function Controls({ data, access, call, refresh }: { data: OnlineInbox; access: Access; call: ReturnType<typeof useStoreCall>; refresh: () => void }) {
  const { switches: s } = data, { clock } = useLive(), [pausing, setPausing] = useState(false), [what, setWhat] = useState<Pause>("all"), [length, setLength] = useState("30"), manual = s.manualUntil && Date.parse(s.manualUntil) > clock
  const until = () => length === "0" ? null : new Date(Date.now() + Number(length) * 60_000).toISOString(), extra = (prep: number, travel: number) => void call.send("extra", { prep, travel }, refresh)
  return <Panel title={!s.accepting ? "Loja fechada" : s.pause ? "Pausado: " + pauses[s.pause].toLowerCase() : "Loja recebendo pedidos"} action={access["online.pause"] && s.accepting && (s.pause ? <Button variant="contained" color="primary" disabled={call.blocked} onClick={() => void call.send("pause", { pause: null, until: null }, refresh)}>Retomar</Button> : <Button color="error" disabled={call.blocked} onClick={() => setPausing(true)}>Pausar</Button>)}>
    {s.pausedUntil && <p>Volta {whenText(Date.parse(s.pausedUntil), clock)}.</p>}{data.busy && s.accepting && <Notice severity="warning">Limite de pedidos atingido. A loja mostra a cozinha cheia.</Notice>}
    {access["online.times"] && <div className="grid grid-cols-2 gap-4 max-[760px]:grid-cols-1"><ChoiceGroup label="Preparo dos novos pedidos" compact value={String(s.extraPrep)} disabled={call.blocked} change={v => extra(Number(v), s.extraTravel)} options={["0", "10", "20", "30"].map(v => [v, v === "0" ? "Normal" : `+${v} min`] as const)} /><ChoiceGroup label="Entrega dos novos pedidos" compact value={String(s.extraTravel)} disabled={call.blocked} change={v => extra(s.extraPrep, Number(v))} options={["0", "10", "20", "30"].map(v => [v, v === "0" ? "Normal" : `+${v} min`] as const)} /></div>}
    {data.automatic && access["online.accept"] && <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><b>Aceite automático {manual ? "pausado" : "ligado"}</b><Button disabled={call.blocked} onClick={() => void call.send("manual", { until: manual ? null : new Date(Date.now() + 60 * 60_000).toISOString() }, refresh)}>{manual ? "Voltar ao automático" : "Aceitar à mão por 1 hora"}</Button></div>}
    {pausing && <Dialog title="Pausar pedidos online" busy={call.busy} close={() => setPausing(false)}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void call.send("pause", { pause: what, until: until() }, () => { setPausing(false); refresh() }) }}><ChoiceGroup label="Pausar" value={what} change={setWhat} options={(Object.keys(pauses) as Pause[]).map(k => [k, pauses[k]] as const)} /><ChoiceGroup label="Por quanto tempo" value={length} change={setLength} options={[["15", "15 min"], ["30", "30 min"], ["60", "1 hora"], ["0", "Até eu retomar"]]} /><Submit error={call.error} busy={call.busy} disabled={call.blocked} danger back={() => setPausing(false)}>Pausar</Submit></form></Dialog>}
  </Panel>
}

const filters = { waiting: "Esperam resposta", attention: "Precisam de atenção", scheduled: "Agendados", accepted: "Aceitos", ended: "Recusados e vencidos" } as const
type Filter = keyof typeof filters
export default function OnlineBoard({ access, openOrder }: { access: Access; openOrder: (id: string) => void }) {
  const { orders, online, clock } = useLive(), [refresh, setRefresh] = useState(0), [filter, setFilter] = useState<Filter>("waiting"), [older, setOlder] = useState(false), [ask, setAsk] = useState<Ask>()
  const report = useReport<OnlineInbox>("/api/online" + (older ? "?mais=1" : ""), online, refresh, orders), call = useStoreCall(), again = () => setRefresh(n => n + 1), finish = () => { setAsk(undefined); again() }
  return <div className="mx-auto max-w-[1080px]"><PageHeading title="Pedidos online"><Button onClick={again}>Atualizar</Button></PageHeading>
    <Loaded what="pedidos online" {...report}>{data => { const of: Record<Filter, OnlineRow[]> = { waiting: data.rows.filter(r => r.state === "submitted").sort((a, b) => Date.parse(a.deadline) - Date.parse(b.deadline)), attention: data.rows.filter(r => (r.state === "submitted" && (r.issue || r.short.length)) || (r.cancelAsked && r.order && !r.order.canceled && r.order.status !== "completed") || (r.order?.pix && (r.order.pix.saidAt || Date.parse(r.order.pix.payBy) <= clock))), scheduled: data.rows.filter(r => r.slot && r.order?.heldUntil && !r.order.canceled), accepted: data.rows.filter(r => r.state === "accepted"), ended: data.rows.filter(r => ["rejected", "expired", "canceled"].includes(r.state)) }
      const overdue = of.waiting.filter(r => Date.parse(r.deadline) - clock < 3 * 60_000).length
      return <div className="grid gap-5"><Controls data={data} access={access} call={call} refresh={again} />
        {overdue > 0 && <Notice severity="error" role="alert">{overdue} {overdue === 1 ? "pedido vence" : "pedidos vencem"} em menos de 3 minutos.</Notice>}{call.error && !ask && <Notice severity="error" role="alert">{call.error}</Notice>}
        {data.returns.length > 0 && <Returns rows={data.returns} call={call} refresh={again} />}
        <TableBoard access={access} live={orders} />
        <FilterGroup label="Pedidos online">{(Object.keys(filters) as Filter[]).map(f => <FilterButton key={f} pressed={filter === f} count={of[f].length} onClick={() => setFilter(f)}>{filters[f]}</FilterButton>)}</FilterGroup>
        {of[filter].length ? filter === "ended" || (filter === "accepted" && older) ? <DataTable label={filters[filter]} columns={[{ title: "Pedido" }, { title: "Cliente" }, { title: "Situação" }, { title: "Total", end: true }]} rows={of[filter].map(r => ({ key: r.id, cells: [r.code + (r.order ? " · #" + r.order.number : ""), (r.details.name || "Sem nome") + " · " + at(r.createdAt), states[r.state] + (r.reason ? " · " + rejections[r.reason as Rejection]?.[0] : "") + (r.note ? " · " + r.note : ""), reais(r.details.totalCents)] }))} />
          : <div className="grid grid-cols-2 items-start gap-4 max-[860px]:grid-cols-1">{of[filter].map(r => <Order key={r.id} row={r} access={access} call={{ ...call, send: (path, body, done) => call.send(path, body, reply => { done?.(reply as never); again() }) }} ask={setAsk} openOrder={openOrder} />)}</div> : <Empty>{filter === "waiting" ? "Nenhum pedido esperando." : "Nada aqui."}</Empty>}
        <div><Button onClick={() => setOlder(!older)}>{older ? "Só as últimas 24 horas" : "Ver 30 dias"}</Button></div></div> }}</Loaded>
    {ask?.kind === "reject" && <RejectForm row={ask.row} close={finish} call={call} />}{ask?.kind === "clarify" && <ClarifyForm row={ask.row} close={finish} call={call} />}
    {ask?.kind === "agreed" && <Dialog title="Falta um ingrediente" busy={call.busy} close={finish}><div className="grid gap-4"><p>{ask.row.short.join(" · ")}</p><Line label="Telefone" value={phoneText(ask.row.details.phone) || "—"} />{call.error && <p role="alert" className="text-danger">{call.error}</p>}<div className={rowActions}><Button onClick={finish}>Voltar</Button><Button variant="contained" color="primary" disabled={call.blocked} onClick={() => void call.send("accept", { id: ask.row.id, agreed: true }, finish)}>Combinei com o cliente, aceitar</Button></div></div></Dialog>}
  </div>
}
