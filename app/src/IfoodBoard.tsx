import { useEffect, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { request } from "./api"
import { usePayments } from "./usePayments"
import type { Menu } from "./catalog"
import { useLive } from "./live"
import { exampleKinds, itemNotes, reviewItem, type ExampleKind, type ItemPick, type MarketDispute, type MarketInbox, type MarketItem, type MarketOrder, type UpdateKind } from "./marketplace"
import type { Access } from "./permissions"
import { Notice } from "./Shell"
import { card } from "./styles"
import { money, typeLabels } from "./ticketLabels"
import { ChoiceGroup, Empty, FilterButton, FilterGroup, PageHeading, SelectField, Loading } from "./ui"

const endpoint = "/api/ifood"
const reais = (cents: number) => money(cents / 100)
const hour = (date: string) => new Date(date).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
const moment = (date: string) => new Date(date).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
const local: Record<string, string> = { new: "Novo", preparing: "Em preparo", ready: "Pronto", completed: "Concluído" }
const sent: Record<UpdateKind, string> = { confirm: "Confirmação", ready: "Pronto", dispatch: "Saída", cancel: "Cancelamento",
  acceptDispute: "Resposta · cancelar", rejectDispute: "Resposta · manter" }
const progress = { pending: "aguardando envio", sent: "enviado", failed: "recusado" }
const progressTone = { pending: "text-warning", sent: "text-ok", failed: "text-danger" }
const noPick: ItemPick = { choices: {} }

/** Whole minutes left, rounded down so the screen never promises time that is not there. */
function timeLeft(deadline: string, clock: number) {
  const minutes = Math.floor((Date.parse(deadline) - clock) / 60_000)
  return { minutes, text: minutes < 1 ? "menos de 1 min" : minutes + " min" }
}

type Save = (body: object) => Promise<boolean>
type CardProps = { order: MarketOrder; access: Access; disabled: boolean; save: Save }

/** Shown on every other general screen while an iFood order waits for staff. */
export function MarketAlert({ open }: { open: () => void }) {
  const { marketplace, clock } = useLive()
  if (!marketplace) return null
  const { placed, deadline, disputes, disputeDeadline, issues } = marketplace
  if (!placed && !disputes && !issues) return null
  return <Notice severity={placed || disputes ? "error" : "warning"} role="alert" action={<Button onClick={open}>Ver iFood</Button>}>
    iFood · {[placed > 0 && placed + (placed === 1 ? " pedido" : " pedidos") + " para aceitar" + (deadline ? " · " + timeLeft(deadline, clock).text : ""),
      disputes > 0 && disputes + (disputes === 1 ? " cancelamento" : " cancelamentos") + " para responder" + (disputeDeadline ? " · " + timeLeft(disputeDeadline, clock).text : ""),
      issues > 0 && issues + (issues === 1 ? " aviso" : " avisos")].filter(Boolean).join(" · ")}
  </Notice>
}

function Payment({ order }: { order: NonNullable<MarketOrder["details"]> }) {
  const { payment, totalCents, discounts } = order
  const { methodName } = usePayments()
  const change = payment.changeForCents === undefined ? 0 : payment.changeForCents - totalCents
  return <div className="grid gap-0.5">
    <p><strong className="text-[1.15rem]">{reais(totalCents)}</strong> · <b className={payment.online ? "text-ok" : "text-warning"}>
      {payment.online ? "Pago no iFood" : "Cobrar · " + methodName(payment.method)}</b>{payment.brand && " · " + payment.brand}</p>
    {change > 0 && <p>Troco para {reais(payment.changeForCents!)} · levar {reais(change)}</p>}
    <p className="text-[.92rem] text-muted">Itens {reais(order.subtotalCents)}
      {order.delivery && " · Entrega " + reais(order.delivery.feeCents)}{order.serviceCents > 0 && " · Serviço " + reais(order.serviceCents)}</p>
    {discounts.map((d, i) => <p key={i} className="text-[.92rem] text-muted">Desconto pago pelo {d.sponsor === "Loja" ? "restaurante" : "iFood"} · −{reais(d.cents)}</p>)}
  </div>
}

function Item({ item, menu, links, pick, change, disabled }: {
  item: MarketItem; menu: Menu; links: Record<string, string>; pick: ItemPick; change: (pick: ItemPick) => void; disabled: boolean
}) {
  const review = reviewItem(item, menu.items, links, pick)
  const [editing, setEditing] = useState(false)
  const choosing = !review.product || editing
  const notes = itemNotes(item, review)
  return <li className="grid gap-2 border-t border-rule py-3 first:border-t-0">
    <div>
      <p><strong>{item.quantity}× {item.name}</strong> · {reais(item.unitCents)}</p>
      {item.options.map((o, i) => <p key={i} className="pl-4">{o.quantity > 1 && o.quantity + "× "}{o.group}: {o.name}{o.unitCents > 0 && " · " + reais(o.unitCents)}</p>)}
      {notes && <p className="pl-4 font-semibold">OBS: {notes}</p>}
    </div>
    {review.unmatched.length > 0 && <p className="text-warning">Sem cadastro, vai como observação: {review.unmatched.join(", ")}</p>}
    {review.without.length > 0 && <p className="text-warning">Em falta, sai sem: {review.without.join(", ")}</p>}
    {choosing ? <SelectField label="Produto no cardápio" value={pick.productId ?? review.product?.id ?? ""} disabled={disabled}
      onChange={event => { change({ productId: event.target.value, choices: {} }); setEditing(false) }}>
      <option value="" disabled>Escolha o produto</option>
      {menu.items.filter(i => i.availability === "active").map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
    </SelectField> : (review.matched === "link" || review.product!.name !== item.name) && <div className="flex flex-wrap items-center gap-3">
      <span className="mr-auto">Cardápio · <b>{review.product!.name}</b></span>
      <Button disabled={disabled} onClick={() => setEditing(true)}>Trocar produto</Button>
    </div>}
    {review.missing.map(({ label, options }) => <ChoiceGroup key={label} label={label} value="" disabled={disabled} maxButtons={8}
      options={options.map(o => [o.label, o.label] as const)}
      change={value => change({ ...pick, choices: { ...pick.choices, ...options.find(o => o.label === value)!.set } })} />)}
    {Object.keys(pick.choices).length > 0 && <div className="flex flex-wrap items-center gap-3">
      <span className="mr-auto">Escolhido aqui · {Object.entries(pick.choices).map(([key, value]) => key.includes("#")
        ? menu.items.flatMap(i => i.groups.flatMap(g => g.options)).find(o => "#" + o.id === key.slice(key.indexOf("#")))?.label : value).join(", ")}</span>
      <Button disabled={disabled} onClick={() => change({ ...pick, choices: {} })}>Refazer escolha</Button>
    </div>}
    {review.issue && review.product && !review.missing.length && <p className="font-semibold text-danger">{review.issue}</p>}
  </li>
}

/** iFood only accepts its own cancellation reasons, so they are read when asked for. */
function CancelForm({ order, save, disabled, label, close }: Omit<CardProps, "access"> & { label: string; close: () => void }) {
  const [reasons, setReasons] = useState<{ code: string; label: string }[]>()
  const [error, setError] = useState("")
  const [code, setCode] = useState("")
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void request<{ code: string; label: string }[]>(`${endpoint}/${encodeURIComponent(order.id)}/reasons`, { signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted) { setReasons(rows); setError("") } })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Não foi possível carregar os motivos.") })
    return () => controller.abort()
  }, [order.id, attempt])
  return <div className="grid gap-3 border-t border-rule pt-3">
    {error && <p role="alert" className="text-danger">{error}</p>}
    {error && <Button onClick={() => setAttempt(n => n + 1)}>Tentar novamente</Button>}
    {!reasons && !error && <Loading row>Carregando motivos…</Loading>}
    {reasons && <ChoiceGroup label="Motivo" value={code} change={setCode} disabled={disabled} options={reasons.map(r => [r.code, r.label] as const)} />}
    <div className="flex flex-wrap justify-between gap-3">
      <Button onClick={close}>Voltar</Button>
      <Button variant="contained" color="error" disabled={disabled || !code} onClick={() => void save({ action: "cancel", id: order.id, code })}>{label}</Button>
    </div>
  </div>
}

/** A customer asked to cancel an order already accepted. iFood decides by itself at the deadline. */
function Dispute({ order, dispute, access, disabled, save }: CardProps & { dispute: MarketDispute }) {
  const { clock } = useLive()
  const [accepting, setAccepting] = useState(false)
  const left = timeLeft(dispute.deadline, clock)
  const heading = "ifood-dispute-" + dispute.id
  const answer = (accept: boolean) => void save({ action: "answer", id: dispute.id, accept })
  return <article aria-labelledby={heading} className={card + " gap-3 border-l-[6px] border-l-danger"}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <Typography variant="h2" id={heading} className="text-[1.2rem]">Cliente quer cancelar #{order.displayId}</Typography>
      <b className={left.minutes < 3 ? "text-danger" : ""}>Responder em até {left.text}</b>
    </div>
    <div>
      <p>{[order.details?.customer.name, order.order && "Pedido #" + order.order.number + " · " + (order.order.heldUntil ? "Agendado" : local[order.order.status]),
        order.details && reais(order.details.totalCents)].filter(Boolean).join(" · ")}</p>
      <p className="font-semibold">“{dispute.message}”</p>
      <p>Sem resposta · <b>{dispute.cancelsOnTimeout ? "o iFood cancela" : "o pedido continua"}</b></p>
    </div>
    {access["orders.cancel"] && (accepting ? <div className="flex flex-wrap justify-between gap-3 border-t border-rule pt-3">
      <Button onClick={() => setAccepting(false)}>Voltar</Button>
      <Button variant="contained" color="error" disabled={disabled} onClick={() => answer(true)}>Confirmar cancelamento</Button>
    </div> : <div className="grid gap-4">
      <Button variant="contained" color="success" className="min-h-14 text-[1.05rem]" disabled={disabled} onClick={() => answer(false)}>Manter pedido</Button>
      <Button color="error" className="justify-self-start" disabled={disabled} onClick={() => setAccepting(true)}>Aceitar cancelamento</Button>
    </div>)}
  </article>
}

function Waiting({ order, menu, links, access, disabled, save }: CardProps & { menu: Menu; links: Record<string, string> }) {
  const { clock } = useLive()
  const [picks, setPicks] = useState<Record<number, ItemPick>>({})
  const [refusing, setRefusing] = useState(false)
  const details = order.details!
  const left = timeLeft(order.deadline, clock)
  // Already confirmed at iFood: it has to be made again here, with no acceptance deadline.
  const reopened = order.state === "reopened"
  const issue = details.items.map((item, i) => reviewItem(item, menu.items, links, picks[i])).find(r => r.issue)?.issue
  const { delivery, customer } = details
  const heading = "ifood-" + order.id
  return <article aria-labelledby={heading} className={card + " gap-3 border-l-[6px] border-l-danger"}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <Typography variant="h2" id={heading} className="text-[1.2rem]">#{order.displayId} · {customer.name}</Typography>
      <b className={reopened || left.minutes < 3 ? "text-danger" : ""}>{reopened ? "Fora da cozinha" : "Aceitar em até " + left.text}</b>
    </div>
    {order.issue && <p role="alert" className="font-semibold text-danger">{order.issue}</p>}
    <div>
      <p><b>{typeLabels[details.type]}</b>{delivery && " · até " + hour(delivery.arrival)}
        {details.scheduledFor && <b className="text-warning"> · Agendado para {moment(details.scheduledFor)}</b>}</p>
      {delivery && <p>{delivery.address}{delivery.reference && " · " + delivery.reference}</p>}
      {customer.phone && <p>{customer.phone}{customer.localizer && " · Localizador " + customer.localizer}</p>}
      {customer.document && <p>CPF/CNPJ na nota · {customer.document}</p>}
      {details.pickupCode && <p>Código de retirada · <b>{details.pickupCode}</b></p>}
      {details.notes && <p className="font-semibold">OBS: {details.notes}</p>}
    </div>
    <ul className="m-0 list-none border-y border-rule p-0">
      {details.items.map((item, i) => <Item key={i} item={item} menu={menu} links={links} pick={picks[i] ?? noPick} disabled={disabled || !access["orders.create"]}
        change={pick => setPicks({ ...picks, [i]: pick })} />)}
    </ul>
    <Payment order={details} />
    {refusing ? <CancelForm order={order} save={save} disabled={disabled} label={reopened ? "Cancelar pedido" : "Recusar pedido"} close={() => setRefusing(false)} />
      : <div className="grid gap-4">
        {issue && <p role="status" className="font-semibold text-danger">{issue}</p>}
        {access["orders.create"] && <Button variant="contained" color="success" className="min-h-14 text-[1.05rem]" disabled={disabled || !!issue}
          onClick={() => void save({ action: "accept", id: order.id, menuVersion: menu.version, revision: order.revision, picks: details.items.map((_, i) => picks[i] ?? noPick) })}>{reopened ? "Refazer pedido" : "Aceitar pedido"}</Button>}
        {access["orders.cancel"] && <Button color="error" className="justify-self-start" disabled={disabled} onClick={() => setRefusing(true)}>{reopened ? "Cancelar" : "Recusar"}</Button>}
      </div>}
  </article>
}

function Handled({ order, access, disabled, save }: CardProps) {
  const { orders, clock } = useLive()
  const [canceling, setCanceling] = useState(false)
  const [redoing, setRedoing] = useState(false)
  const live = orders.find(o => o.id === order.order?.id)
  const onRoad = !!live?.delivery && ["dispatched", "failed", "delivered"].includes(live.delivery.state)
  const open = order.state === "accepted" && !!order.order && order.order.status !== "completed" && !order.order.canceled
  const state = order.state === "canceled" ? "Cancelado" : order.state === "canceling" ? "Cancelando" : order.state === "unreadable" ? "Não reconhecido"
    : order.state === "placed" ? "Prazo encerrado" : onRoad && live?.status !== "completed" ? { dispatched: "Em rota", failed: "Tentativa falhou", delivered: "Entregue" }[live!.delivery!.state as "dispatched"]
    : order.order?.heldUntil ? "Agendado" : local[order.order?.status ?? "new"]
  const heading = "ifood-" + order.id
  const settled = !order.order || order.order.canceled || order.order.status === "completed" || order.state !== "canceled"
  return <article aria-labelledby={heading} className={card + " gap-2"}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <Typography variant="h2" id={heading} className="text-[1.1rem]">#{order.displayId}{order.details && " · " + order.details.customer.name}</Typography>
      <b className={order.state === "accepted" ? "" : "text-danger"}>{state}</b>
    </div>
    <p>{[order.order && "Pedido #" + order.order.number, hour(order.receivedAt), order.details && typeLabels[order.details.type],
      order.details && reais(order.details.totalCents)].filter(Boolean).join(" · ")}</p>
    {open && order.order!.heldUntil && <div className="flex flex-wrap items-center gap-3">
      <b className="mr-auto">Cozinha às {moment(order.order!.heldUntil)}</b>
      {access["orders.create"] && <Button disabled={disabled} onClick={() => void save({ action: "release", id: order.order!.id })}>Enviar à cozinha agora</Button>}
    </div>}
    {order.updates.map((u, i) => <p key={i} className={"text-[.92rem] " + progressTone[u.status]}>{sent[u.kind]} · {progress[u.status]}</p>)}
    {order.issue && <div role="alert" className="grid gap-2">
      <p className="font-semibold text-danger">{order.issue}</p>
      {open && order.changed && order.details && <ul className="m-0 list-none border-y border-rule p-0 py-2">
        {order.details.items.map((item, i) => <li key={i}>{item.quantity}× {item.name}{item.options.length > 0 && " · " + item.options.map(o => o.name).join(", ")}</li>)}
      </ul>}
      {open && order.changed && access["orders.cancel"] && !onRoad && (redoing ? <div className="grid gap-3">
        <p>Cancela o pedido #{order.order!.number} na cozinha.</p>
        <div className="flex flex-wrap justify-between gap-3">
          <Button onClick={() => setRedoing(false)}>Voltar</Button>
          <Button variant="contained" color="error" disabled={disabled} onClick={() => void save({ action: "redo", id: order.id })}>Refazer com a alteração</Button>
        </div>
      </div> : <Button variant="contained" color="success" disabled={disabled} onClick={() => setRedoing(true)}>Refazer pedido</Button>)}
      {!redoing && settled && access["orders.create"] && <Button disabled={disabled} onClick={() => void save({ action: "dismiss", id: order.id })}>{open && order.changed ? "Manter como está" : "Ciente"}</Button>}
    </div>}
    {open && access["orders.cancel"] && !onRoad && (canceling
      ? <CancelForm order={order} save={save} disabled={disabled} label="Cancelar pedido" close={() => setCanceling(false)} />
      : <Button color="error" className="mt-2 justify-self-start self-start" disabled={disabled} onClick={() => setCanceling(true)}>Cancelar pedido</Button>)}
    {order.state === "placed" && Date.parse(order.deadline) <= clock && <p className="text-muted">Não aceito a tempo.</p>}
  </article>
}

export default function IfoodBoard({ access, menu }: { access: Access; menu: Menu }) {
  const { orders: liveOrders, marketplace, online, clock } = useLive()
  const [inbox, setInbox] = useState<MarketInbox>()
  const [error, setError] = useState("")
  const [failure, setFailure] = useState("")
  const [busy, setBusy] = useState(false)
  const [refresh, reload] = useState(0)
  // Every committed change, here or in the background queue, brings a new live snapshot.
  useEffect(() => {
    const controller = new AbortController()
    void request<MarketInbox>(endpoint, { signal: controller.signal }).then(rows => {
      if (controller.signal.aborted) return
      setInbox(rows)
      setError("")
    }).catch(() => { if (!controller.signal.aborted) setError("Não foi possível carregar os pedidos do iFood.") })
    return () => controller.abort()
  }, [liveOrders, marketplace, refresh])
  const save: Save = async body => {
    setBusy(true)
    setFailure("")
    try {
      await request(endpoint, { method: "POST", body: JSON.stringify(body) })
      return true
    } catch (reason) {
      setFailure(reason instanceof Error ? reason.message : "Não foi possível salvar.")
      return false
    } finally {
      setBusy(false)
      reload(n => n + 1)
    }
  }
  const disabled = busy || !online
  const disputes = inbox?.orders.filter(o => o.state !== "canceled").flatMap(order => order.disputes
    .filter(d => d.state === "open" && Date.parse(d.deadline) > clock).map(dispute => ({ order, dispute })))
    .sort((a, b) => Date.parse(a.dispute.deadline) - Date.parse(b.dispute.deadline)) ?? []
  const waiting = inbox?.orders.filter(o => (o.state === "reopened" || (o.state === "placed" && Date.parse(o.deadline) > clock)) && o.details).sort((a, b) => Date.parse(a.deadline) - Date.parse(b.deadline)) ?? []
  const handled = inbox?.orders.filter(o => !waiting.includes(o)).sort((a, b) => Number(!!b.issue) - Number(!!a.issue)) ?? []
  const simulated = inbox?.orders.filter(o => o.state === "placed" || (o.state === "accepted" && o.order?.status !== "completed")).slice(0, 6) ?? []
  const grid = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,24rem),1fr))] items-start gap-4"
  return <section aria-label="Pedidos do iFood">
    <PageHeading title="iFood · Simulação"><b>{waiting.length} para aceitar</b></PageHeading>
    {error && <Notice severity="error" action={<Button onClick={() => reload(n => n + 1)}>Atualizar</Button>}>{error}</Notice>}
    {failure && <Notice severity="error" role="alert">{failure}</Notice>}
    {inbox && !inbox.online && <Notice severity="warning">Sem conexão com o iFood. As atualizações serão enviadas quando ela voltar.</Notice>}
    {!inbox ? !error && <Loading page>Carregando pedidos…</Loading> : <>
      {disputes.length > 0 && <div className={grid + " mb-6"}>{disputes.map(({ order, dispute }) =>
        <Dispute key={dispute.id} order={order} dispute={dispute} access={access} disabled={disabled} save={save} />)}</div>}
      {waiting.length ? <div className={grid}>{waiting.map(order => <Waiting key={order.id + ":" + order.revision} order={order} menu={menu} links={inbox.links} access={access} disabled={disabled} save={save} />)}</div>
        : <Empty>Nenhum pedido para aceitar.</Empty>}
      {handled.length > 0 && <>
        <Typography variant="h2" className="mb-3 mt-8 text-[1.25rem]">Últimas 24 horas</Typography>
        <div className={grid}>{handled.map(order => <Handled key={order.id} order={order} access={access} disabled={disabled} save={save} />)}</div>
      </>}
      {access["orders.create"] && <section aria-label="Simulador" className="mt-10 grid gap-4 rounded-lg border-2 border-dashed border-rule p-4">
        <Typography variant="h2" className="text-[1.1rem]">Simulador · dados fictícios, sem ligação com o iFood</Typography>
        <FilterGroup label="Receber pedido de exemplo">
          {(Object.keys(exampleKinds) as ExampleKind[]).map(kind =>
            <Button key={kind} disabled={disabled} onClick={() => void save({ action: "example", kind })}>{exampleKinds[kind]}</Button>)}
        </FilterGroup>
        <FilterGroup>
          <FilterButton pressed={inbox.simulatedOffline} tone="danger" disabled={disabled}
            onClick={() => void save({ action: "offline", offline: !inbox.simulatedOffline })}>{inbox.simulatedOffline ? "Restaurar conexão" : "Derrubar conexão"}</FilterButton>
          <FilterButton pressed={inbox.simulatedRefusal} tone="danger" disabled={disabled}
            onClick={() => void save({ action: "refuseCancel", refuse: !inbox.simulatedRefusal })}>Recusar próximo cancelamento</FilterButton>
        </FilterGroup>
        {simulated.map(o => <FilterGroup key={o.id} label={"Cliente #" + o.displayId}>
          <Button disabled={disabled} onClick={() => void save({ action: "customerChanges", id: o.id })}>Muda #{o.displayId}</Button>
          {o.state === "accepted" && <Button disabled={disabled} onClick={() => void save({ action: "customerAsks", id: o.id })}>Pede para cancelar #{o.displayId}</Button>}
          <Button disabled={disabled} onClick={() => void save({ action: "customerCancel", id: o.id })}>Cancela #{o.displayId}</Button>
        </FilterGroup>)}
      </section>}
    </>}
  </section>
}
