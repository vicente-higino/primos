import { useEffect, useState } from "react"
import { Loading } from "../../store/parts"
import { request } from "../api"
import { recentMinutes, type TotemRecent } from "./model"

const hour = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })
/** The orders just made, for whoever missed the number. It closes by itself, since the next customer is another person. */
export default function Recent({ close }: { close: () => void }) {
  const [orders, setOrders] = useState<TotemRecent[]>(), [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController(), timer = setTimeout(close, 30_000)
    request<TotemRecent[]>("/api/totem/orders", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]) }).then(setOrders, () => { if (!controller.signal.aborted) setFailed(true) })
    return () => { controller.abort(); clearTimeout(timer) }
  }, [close])
  return <>{failed ? <p role="alert">Sem conexão. Pergunte no caixa.</p> : !orders ? <Loading>Buscando os pedidos…</Loading> : !orders.length ? <p>Nenhum pedido nos últimos {recentMinutes} minutos.</p>
    : <ul className="max-h-[56dvh] overflow-auto text-left">{orders.map(o => <li key={o.number} className="flex items-center gap-4 border-0! border-b! border-solid! border-[#d8dee4]! py-3"><b className="shrink-0 text-[1.7rem] text-[#17613f] tabular-nums">#{o.number}</b><span className="min-w-0 flex-1">{o.name && <b className="block text-[1.15rem]">{o.name}</b>}<span className="block">{o.items}</span></span><time className="shrink-0" dateTime={o.at}>{hour.format(new Date(o.at))}</time></li>)}</ul>}
    <button type="button" autoFocus className="button min-h-16! text-[1.2rem]!" onClick={close}>Fechar</button></>
}
