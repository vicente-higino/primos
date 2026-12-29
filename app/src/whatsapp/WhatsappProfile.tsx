import { useState } from "react"
import Button from "@mui/material/Button"
import type { RestaurantOrder } from "../domain"
import { TicketLine } from "../Ingredients"
import { useLive } from "../live"
import { summaryClass } from "../styles"
import { menuLabel, money, sourceLabels, typeLabels } from "../ticketLabels"
import { Empty, Loading } from "../ui"
import { useReport } from "../useReport"
import type { ChatProfile } from "./model"

const date = (time: string) => new Date(time).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })
const status = { new: "Novo", preparing: "Em preparo", ready: "Pronto", completed: "Concluído" }

export default function WhatsappProfile({ id, phone, phoneText, saved, person, refresh, open, repeat, blocked }: {
  id: number; phone: string; phoneText: string; /** Already in Clientes. */ saved: boolean; /** Opens the form of the customer. */ person?: () => void; refresh: number; open: (order: RestaurantOrder) => void; repeat?: (order: RestaurantOrder) => void; blocked: boolean
}) {
  const { orders } = useLive(), [offset, setOffset] = useState(0), [retry, setRetry] = useState(0)
  const { data, failed, current } = useReport<ChatProfile>(`/api/whatsapp/profile?id=${id}&offset=${offset}`, true, refresh + retry, orders)
  if (failed) return <div className="p-4"><p role="alert">Não foi possível carregar o perfil.</p><Button onClick={() => setRetry(n => n + 1)}>Tentar novamente</Button></div>
  if (!data || !current) return <Loading>Carregando perfil…</Loading>
  const last = data.lastDelivery
  return <div className="text-sm [overflow-wrap:anywhere]">
    <div className="grid gap-3 p-4">
      <h3 className="m-0 text-base font-bold">Perfil do cliente</h3>
      <a className="inline-flex min-h-12 items-center font-semibold text-ok" href={"tel:" + phone}>{phoneText}</a>
      {data.name && <div><strong>{data.name}</strong>{data.since && <div className="text-muted">Cliente desde {date(data.since)}</div>}</div>}
      {data.shared && <p className="font-semibold text-warning">Número compartilhado. Só aparecem os pedidos desta conversa.</p>}
      {person && <Button variant="outlined" className="justify-self-start" disabled={blocked} onClick={person}>{data.shared ? "Ver cadastros" : saved ? "Editar cadastro" : "Cadastrar cliente"}</Button>}
      {last && <div><div className="text-muted">Última entrega · {date(last.at)}</div>{last.address}</div>}
      <div><strong>{data.completed} {data.completed === 1 ? "pedido concluído" : "pedidos concluídos"}</strong>
        {data.total !== null && <div>{money(data.total)} em compras</div>}</div>
    </div>
    <h3 className="m-0 border-0 border-y border-solid border-rule bg-canvas px-4 py-3 text-base font-bold">Histórico de pedidos</h3>
    {!data.orders.length && <Empty>Nenhum pedido encontrado.</Empty>}
    {data.orders.map(order => <details key={order.id} className="group border-0 border-b border-solid border-rule px-4">
      <summary className={summaryClass}>
        <span className="text-ink">#{order.number} · {money(order.total)}</span>
        <span className={order.canceled ? "text-danger" : ""}> · {order.canceled ? "Cancelado" : status[order.status]}</span>
        <span className="block font-normal text-muted">{date(order.createdAt)} · {sourceLabels[order.source]} · {typeLabels[order.orderType]}</span>
        <span className="line-clamp-2 font-normal text-ink group-open:hidden">{order.lines.map(l => l.quantity + "× " + menuLabel(l.name)).join(", ")}</span>
      </summary>
      <ul className="my-2 p-0">{order.lines.map(line => <TicketLine key={line.id} line={line} demo={false} />)}</ul>
      {order.delivery && <p>Entrega · {money(order.delivery.fee)}</p>}
      {order.receipt && <p>{(order.receipt.parts ?? [order.receipt]).map(p => p.name).join(" + ")}</p>}
      <div className="flex flex-wrap gap-2 py-3">
        <Button variant="outlined" onClick={() => open(order)}>Abrir pedido #{order.number}</Button>
        {repeat && !order.canceled && order.status === "completed" && <Button disabled={blocked} onClick={() => repeat(order)}>Repetir no rascunho</Button>}
      </div>
    </details>)}
    {(data.more || offset > 0) && <div className="flex flex-wrap justify-between gap-2 p-2">
      {offset > 0 && <Button onClick={() => setOffset(offset - 10)}>Mais recentes</Button>}
      {data.more && <Button onClick={() => setOffset(offset + 10)}>Mais antigos</Button>}
    </div>}
  </div>
}
