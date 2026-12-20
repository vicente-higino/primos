import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { deliveryCommand } from "./api"
import { cents, methods } from "./cash"
import { states, type Delivery, type DeliveryCommand } from "./delivery"
import type { RestaurantOrder } from "./domain"
import { useLive } from "./live"
import { money, timeUntil } from "./ticketLabels"
import { Empty, Field, PageHeading } from "./ui"

type Job = RestaurantOrder & { delivery: Delivery }

function Stop({ order, online, clock }: { order: Job; online: boolean; clock: number }) {
  const job = order.delivery
  const [mode, setMode] = useState<"deliver" | "fail" | "return">()
  const [amount, setAmount] = useState(job.tendered?.toFixed(2).replace(".", ",") ?? "")
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const change = (cents(amount) ?? -1) - Math.round(order.total * 100)
  const remaining = timeUntil(job.arrival, clock)
  async function save(command: DeliveryCommand) {
    setBusy(true)
    setError("")
    try { await deliveryCommand(command) } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Confira a entrega e tente novamente.")
    } finally { setBusy(false) }
  }
  return <article className="grid gap-3 border-0 border-t border-solid border-rule bg-white p-4 [overflow-wrap:anywhere]">
    <Typography variant="h2" className="text-[1.2rem]">#{order.number} · {order.customer}</Typography>
    <b className={remaining < 0 ? "text-danger" : ""}>{states[job.state]} · {remaining < 0 ? -remaining + " min de atraso" : "até " + remaining + " min"}</b>
    <p className="m-0 text-[1.1rem]">{job.address}</p>
    {job.reference && <p className="m-0">{job.reference}</p>}
    <a className="inline-flex min-h-12 items-center text-[1.1rem] font-bold" href={"tel:" + job.phone.replace(/[^\d+]/g, "")}>{job.phone}</a>
    <p className="m-0"><strong>{money(order.total)}</strong> · {job.collection === "prepaid" ? "Já pago" : "Receber em " + methods[job.collection]}
      {job.tendered !== null && " · troco para " + money(job.tendered)}</p>
    {!!job.changeFloat && <p className="m-0">Troco levado {money(job.changeFloat)}</p>}
    <fieldset disabled={!online || busy} className="m-0 grid gap-3 border-0 p-0">
      {job.state === "dispatched" && !mode && <>
        <Button variant="contained" color="primary" className="min-h-14" onClick={() => setMode("deliver")}>Registrar entrega</Button>
        <Button color="error" className="mt-4" onClick={() => setMode("fail")}>Tentativa falhou</Button>
      </>}
      {job.state === "failed" && !mode && <Button onClick={() => setMode("return")}>Registrar retorno</Button>}
      {job.state === "assigned" && <p className="m-0 text-muted">Aguardando saída registrada no restaurante.</p>}
      {mode && <form className="grid gap-3" onSubmit={e => {
        e.preventDefault()
        void save({ orderId: order.id, version: job.version, action: mode, ...mode === "deliver" ? { tendered: amount } : { reason } })
      }}>
        {mode !== "deliver" ? <Field label={"Motivo " + (mode === "fail" ? "da falha" : "do retorno")} required value={reason}
          input={{ maxLength: 240 }} onChange={e => setReason(e.target.value)} />
          : job.collection === "cash" ? <Field label="Dinheiro recebido (R$)" required value={amount} input={{ inputMode: "decimal" }}
            onChange={e => setAmount(e.target.value)} error={change < 0} hint={change >= 0 ? "Troco " + money(change / 100) : "Confira o valor recebido."} />
          : <p className="m-0">{job.collection === "prepaid" ? "Confirmar entrega?" : "Confira o pagamento em " + methods[job.collection] + "."}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" onClick={() => setMode(undefined)}>Voltar</Button>
          <Button type="submit" variant="contained" color="primary" disabled={mode === "deliver" ? job.collection === "cash" && change < 0 : !reason.trim()}>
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
    {jobs.map(order => <Stop key={order.id + ":" + order.delivery.version} order={order} online={online} clock={clock} />)}
    {couriers[0] && !jobs.length && <Empty>Nenhuma entrega atribuída.</Empty>}
  </>
}
