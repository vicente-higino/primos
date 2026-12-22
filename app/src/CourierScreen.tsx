import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { deliveryCommand } from "./api"
import { cents, methods } from "./cash"
import { states, type Delivery, type DeliveryCommand } from "./delivery"
import type { RestaurantOrder } from "./domain"
import { useLive } from "./live"
import { card } from "./styles"
import { money, timeUntil } from "./ticketLabels"
import { Empty, Field, PageHeading } from "./ui"
import ReasonField, { failReasons, returnReasons } from "./ReasonField"

type Job = RestaurantOrder & { delivery: Delivery }

const labels: Partial<Record<Delivery["state"], string>> = { assigned: "Aguardando saída" }
/** wa.me link for a Brazilian number; adds the country code when the number has only area code and line. */
export function whatsappLink(phone: string) {
  const digits = phone.replace(/\D/g, "")
  return "https://wa.me/" + (digits.length <= 11 ? "55" + digits : digits)
}

const tones: Partial<Record<Delivery["state"], string>> = { dispatched: "bg-info text-white", failed: "bg-danger text-white" }

/** What the courier collects at the door, and the change to hand back. */
function Collect({ order }: { order: Job }) {
  const job = order.delivery
  if (job.collection === "prepaid") return <p className="m-0 rounded-md bg-chip px-3 py-2.5 text-[1.1rem] font-bold text-ok">Já pago</p>
  return <div className="grid gap-1 rounded-md bg-chip px-3 py-2.5">
    <p className="m-0 text-[1.25rem]"><b>Cobrar {money(order.total)}</b> · {methods[job.collection]}</p>
    {job.tendered !== null && <p className="m-0">Paga com {money(job.tendered)} · <b>Troco {money(job.tendered - order.total)}</b></p>}
    {!!job.changeFloat && <p className="m-0 text-muted">Troco levado {money(job.changeFloat)}</p>}
  </div>
}

function Stop({ order, online, clock }: { order: Job; online: boolean; clock: number }) {
  const job = order.delivery
  const [mode, setMode] = useState<"deliver" | "fail" | "return">()
  const [amount, setAmount] = useState(job.tendered?.toFixed(2).replace(".", ",") ?? "")
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const change = (cents(amount) ?? -1) - Math.round(order.total * 100)
  const remaining = timeUntil(job.arrival, clock)
  const heading = "stop-" + order.id
  async function save(command: DeliveryCommand) {
    setBusy(true)
    setError("")
    try { await deliveryCommand(command) } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Confira a entrega e tente novamente.")
    } finally { setBusy(false) }
  }
  return <article aria-labelledby={heading} className={card + " gap-3"}>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Typography variant="h2" id={heading} className="mr-auto text-[1.2rem]">#{order.number} · {order.customer}</Typography>
      <span className={"rounded px-2 py-1 text-[.9rem] font-bold " + (tones[job.state] ?? "bg-chip text-ink")}>{labels[job.state] ?? states[job.state]}</span>
      {job.state !== "failed" && <b className={remaining < 0 ? "text-danger" : ""}>{remaining < 0 ? -remaining + " min de atraso" : "até " + remaining + " min"}</b>}
    </div>
    <div>
      <p className="m-0 text-[1.3rem] font-bold leading-snug">{job.address}</p>
      {job.reference && <p className="m-0 mt-1 text-[1.05rem] text-muted">{job.reference}</p>}
    </div>
    {order.simulatedChat ? <p>Conversa simulada · {job.phone}</p> : <div className="flex flex-wrap gap-3 [&>a]:flex-auto">
      <Button href={"tel:" + job.phone.replace(/[^\d+]/g, "")} className="justify-start text-[1.05rem]">Ligar · {job.phone}</Button>
      {order.source === "WhatsApp" && <Button href={whatsappLink(job.phone)} target="_blank" rel="noreferrer" className="text-[1.05rem]">WhatsApp</Button>}
    </div>}
    {job.localizer && <p className="m-0 text-[1.05rem]">Localizador iFood · <b>{job.localizer}</b></p>}
    <Collect order={order} />
    <fieldset disabled={!online || busy} className="m-0 grid min-w-0 gap-3 border-0 p-0 empty:hidden">
      {job.state === "dispatched" && !mode && <>
        <Button variant="contained" color="primary" className="min-h-14 text-[1.1rem]" onClick={() => setMode("deliver")}>Registrar entrega</Button>
        <Button color="error" className="mt-6" onClick={() => setMode("fail")}>Tentativa falhou</Button>
      </>}
      {job.state === "failed" && !mode && <Button variant="contained" color="primary" className="min-h-14 text-[1.1rem]" onClick={() => setMode("return")}>Registrar retorno</Button>}
      {mode && <form className="grid gap-3" onSubmit={e => {
        e.preventDefault()
        void save({ orderId: order.id, version: job.version, action: mode, ...mode === "deliver" ? { tendered: amount } : { reason } })
      }}>
        {mode !== "deliver" ? <ReasonField label={"Motivo " + (mode === "fail" ? "da falha" : "do retorno")}
          reasons={mode === "fail" ? failReasons : returnReasons} value={reason} change={setReason} />
          : job.collection === "cash" ? <Field label="Dinheiro recebido (R$)" required value={amount} autoFocus input={{ inputMode: "decimal", enterKeyHint: "done" }}
            onChange={e => setAmount(e.target.value)} error={change < 0} hint={change >= 0 ? "Troco " + money(change / 100) : "Confira o valor recebido."} />
          : <p className="m-0 text-[1.1rem] font-bold">{job.collection === "prepaid" ? "Entregue ao cliente?" : "Recebeu " + money(order.total) + " em " + methods[job.collection] + "?"}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" onClick={() => { setMode(undefined); setError("") }}>Voltar</Button>
          <Button type="submit" variant="contained" color={mode === "fail" ? "error" : "primary"}
            disabled={mode === "deliver" ? job.collection === "cash" && change < 0 : !reason.trim()}>
            {mode === "deliver" ? "Confirmar entrega" : mode === "fail" ? "Confirmar falha" : "Confirmar retorno"}</Button>
        </div>
      </form>}
      {error && <p role="alert" className="m-0 text-danger">{error}</p>}
    </fieldset>
  </article>
}

/** Phone screen for a courier signed in with delivery.own: the server sends only their own open deliveries. */
export default function CourierScreen({ orders }: { orders: RestaurantOrder[] }) {
  const { online, clock, couriers } = useLive()
  const rank = { dispatched: 0, failed: 1 } as Record<string, number | undefined>
  const jobs = orders.filter((o): o is Job => !!o.delivery)
    .sort((a, b) => (rank[a.delivery.state] ?? 2) - (rank[b.delivery.state] ?? 2) || Date.parse(a.delivery.arrival) - Date.parse(b.delivery.arrival))
  return <>
    <PageHeading title={couriers[0] ? "Entregas · " + couriers[0].name : "Minhas entregas"}><b>{jobs.length} em aberto</b></PageHeading>
    {!couriers[0] && <p>Seu login não está ligado a um motoboy. Peça ao gerente em Entregas → Motoboys.</p>}
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] items-start gap-4">
      {jobs.map(order => <Stop key={order.id + ":" + order.delivery.version} order={order} online={online} clock={clock} />)}
      {couriers[0] && !jobs.length && <Empty>Nenhuma entrega atribuída.</Empty>}
    </div>
  </>
}
