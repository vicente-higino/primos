import { mapLegs, sequence } from "./courierRoute"
import { validPoint, type Point } from "./areas"
import { HelpButton } from "./help/Help"
import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { cents } from "./cash"
import { CashNotes } from "./CashInput"
import { usePayments } from "./usePayments"
import { states, type Delivery } from "./delivery"
import type { RestaurantOrder } from "./domain"
import { useLive } from "./live"
import { afterSteps, dismissStep, type NewStep } from "./outbox"
import { card } from "./styles"
import { withoutCep } from "./addresses"
import { money, timeUntil } from "./ticketLabels"
import { Notice } from "./Shell"
import { Empty, Field, PageHeading } from "./ui"
import ReasonField, { failReasons, returnReasons } from "./ReasonField"
import useOutbox, { type ShownStep } from "./useOutbox"

type Job = RestaurantOrder & { delivery: Delivery }

const labels: Partial<Record<Delivery["state"], string>> = { assigned: "Aguardando saída" }
/** wa.me link for a Brazilian number; adds the country code when the number has only area code and line. */
export function whatsappLink(phone: string) {
  const digits = phone.replace(/\D/g, "")
  return "https://wa.me/" + (digits.length <= 11 ? "55" + digits : digits)
}
/**
 * Google Maps with the way from where the phone is to the delivery. The marked point when there is one, or else the
 * address. It is a plain link: nothing leaves this screen until the courier taps, and never the name, phone or order.
 */
export function routeLink({ address, draft, latitude, longitude }: Pick<Delivery, "address" | "draft" | "latitude" | "longitude">) {
  // The complement, such as the flat, only confuses the search.
  const street = draft?.match && [draft.match.street, draft.number, draft.match.district, draft.match.city].filter(Boolean).join(", ")
  const destination = latitude != null && longitude != null ? latitude + "," + longitude : street || withoutCep(address)
  return "https://www.google.com/maps/dir/?" + new URLSearchParams({ api: "1", destination, travelmode: "two-wheeler" })
}

const tones: Partial<Record<Delivery["state"], string>> = { dispatched: "bg-info text-white", failed: "bg-danger text-white" }

/** What the courier collects at the door, and the change to hand back. */
function Collect({ order }: { order: Job }) {
  const { methodName } = usePayments()
  const job = order.delivery
  if (job.collection === "prepaid") return <p className="m-0 rounded-md bg-chip px-3 py-2.5 text-[1.1rem] font-bold text-ok">Já pago</p>
  return <div className="grid gap-1 rounded-md bg-chip px-3 py-2.5">
    <p className="m-0 text-[1.25rem]"><b>Cobrar {money(order.total)}</b> · {methodName(job.collection)}</p>
    {job.tendered !== null && <p className="m-0">Paga com {money(job.tendered)} · <b>Troco {money(job.tendered - order.total)}</b></p>}
    {!!job.changeFloat && <p className="m-0 text-muted">Troco levado {money(job.changeFloat)}</p>}
  </div>
}

const stepNames = { deliver: "Entrega", fail: "Tentativa falhou", return: "Retorno" }
const stepState = (step: ShownStep) => step.stranded || step.status === "conflict" ? "conflict" : step.status === "confirmed" ? "confirmed" : step.sending ? "sending" : "pending"
const stepLabels = { pending: "Aguardando envio", sending: "Enviando…", confirmed: "Confirmado", conflict: "Conflito" }
const stepTones = { pending: "bg-chip text-ink", sending: "bg-info text-white", confirmed: "bg-chip text-ok", conflict: "bg-danger text-white" }

function StepStatus({ step }: { step: ShownStep }) {
  const state = stepState(step)
  return <span className={"rounded px-2 py-1 text-[.9rem] font-bold " + stepTones[state]}>{stepLabels[state]}</span>
}

/** Everything recorded on this phone that the courier may still need to check. */
function Steps({ steps, send }: { steps: ShownStep[]; send: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const rank = { conflict: 0, pending: 1, sending: 1, confirmed: 2 }
  const confirmed = steps.filter(step => step.status === "confirmed").sort((a, b) => (b.settledAt ?? 0) - (a.settledAt ?? 0)).slice(0, 5)
  const shown = [...steps.filter(step => step.status !== "confirmed"), ...confirmed].sort((a, b) => rank[stepState(a)] - rank[stepState(b)])
  const waiting = shown.some(step => ["pending", "sending"].includes(stepState(step)))
  if (!shown.length) return null
  return <section aria-labelledby="phone-steps" className={card + " mb-4 gap-3"}>
    <div className="flex min-h-12 flex-wrap items-center gap-3">
      <Typography variant="h2" id="phone-steps" className="mr-auto text-[1.1rem]">Registros neste telefone</Typography>
      {waiting && <Button disabled={busy} onClick={() => { setBusy(true); void send().finally(() => setBusy(false)) }}>Tentar enviar agora</Button>}
    </div>
    <ul role="list" aria-live="polite" className="m-0 grid list-none gap-3 p-0">
      {shown.map(step => {
        const state = stepState(step)
        return <li key={step.id} className="grid gap-2 border-t border-rule pt-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <b className="mr-auto">#{step.number} · {stepNames[step.action]}</b>
            <span className="text-muted">{new Date(step.createdAt).toLocaleTimeString("pt-BR", { timeStyle: "short" })}</span>
            <StepStatus step={step} />
          </div>
          {state === "conflict" ? <>
            <p className="m-0">{step.stranded ? "Registrado em um acesso anterior deste telefone e não enviado." : step.problem} <b>Avise o restaurante.</b></p>
            {step.tendered && <p className="m-0">Dinheiro recebido R$ {step.tendered}</p>}
            {step.reason && <p className="m-0">Motivo: {step.reason}</p>}
            <Button className="justify-self-start" onClick={() => void dismissStep(step.id)}>Já avisei</Button>
          </> : state === "pending" && step.problem && <p className="m-0 text-muted">{step.problem}</p>}
        </li>
      })}
    </ul>
  </section>
}

function Stop({ order, steps, seenAt, record, clock }: { order: Job; steps: ShownStep[]; seenAt?: number; record: (step: NewStep) => Promise<void>; clock: number }) {
  const job = order.delivery
  const { methodName } = usePayments()
  // The badge keeps what the server last said. A step it has not confirmed shows apart from it.
  const next = afterSteps(job, steps.filter(step => !step.stranded), seenAt)
  const step = steps.find(({ id }) => id === next.step?.id)
  const [mode, setMode] = useState<"deliver" | "fail" | "return">()
  const [amount, setAmount] = useState(job.tendered?.toFixed(2).replace(".", ",") ?? "")
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const change = (cents(amount) ?? -1) - Math.round(order.total * 100)
  const remaining = timeUntil(job.arrival, clock)
  const heading = "stop-" + order.id
  async function save(command: NewStep) {
    setBusy(true)
    setError("")
    try { await record(command); setMode(undefined); setReason("") } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Confira a entrega e tente novamente.")
    } finally { setBusy(false) }
  }
  return <article aria-labelledby={heading} className={card + " gap-3"}>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Typography variant="h2" id={heading} className="mr-auto text-[1.2rem]">#{order.number}{order.customer && " · " + order.customer}</Typography>
      <span className={"rounded px-2 py-1 text-[.9rem] font-bold " + (tones[job.state] ?? "bg-chip text-ink")}>{labels[job.state] ?? states[job.state]}</span>
      {job.state !== "failed" && <b className={remaining < 0 ? "text-danger" : ""}>{remaining < 0 ? -remaining + " min de atraso" : "até " + remaining + " min"}</b>}
    </div>
    {job.address ? <div>
      <p className="m-0 text-[1.3rem] font-bold leading-snug">{job.address}</p>
      {job.reference && <p className="m-0 mt-1 text-[1.05rem] text-muted">{job.reference}</p>}
    </div> : <p className="m-0 font-bold">Endereço e telefone indisponíveis sem conexão.</p>}
    {job.address && next.state !== "failed" && <Button href={routeLink(job)} target="_blank" rel="noreferrer" className="text-[1.05rem]">Abrir rota no mapa</Button>}
    {!job.phone ? null : order.simulatedChat ? <p>Conversa simulada · {job.phone}</p> : <div className="flex flex-wrap gap-3 [&>a]:flex-auto">
      <Button href={"tel:" + job.phone.replace(/[^\d+]/g, "")} className="justify-start text-[1.05rem]">Ligar · {job.phone}</Button>
      {order.source === "WhatsApp" && <Button href={whatsappLink(job.phone)} target="_blank" rel="noreferrer" className="text-[1.05rem]">WhatsApp</Button>}
    </div>}
    {job.localizer && <p className="m-0 text-[1.05rem]">Localizador iFood · <b>{job.localizer}</b></p>}
    <Collect order={order} />
    {step && <p role="status" className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1"><b>{stepNames[step.action]}</b><StepStatus step={step} /></p>}
    <fieldset disabled={busy} className="m-0 grid min-w-0 gap-3 border-0 p-0 empty:hidden">
      {next.state === "dispatched" && !mode && <>
        <Button variant="contained" color="primary" className="min-h-14 text-[1.1rem]" onClick={() => setMode("deliver")}>Registrar entrega</Button>
        <Button color="error" className="mt-6" onClick={() => setMode("fail")}>Tentativa falhou</Button>
      </>}
      {next.state === "failed" && !mode && <Button variant="contained" color="primary" className="min-h-14 text-[1.1rem]" onClick={() => setMode("return")}>Registrar retorno</Button>}
      {mode && <form className="grid gap-3" onSubmit={e => {
        e.preventDefault()
        void save({ orderId: order.id, number: order.number, version: next.version, action: mode, ...mode !== "deliver" ? { reason: reason.trim() } : job.collection === "cash" ? { tendered: amount } : {} })
      }}>
        {mode !== "deliver" ? <ReasonField label={"Motivo " + (mode === "fail" ? "da falha" : "do retorno")}
          reasons={mode === "fail" ? failReasons : returnReasons} value={reason} change={setReason} />
          : job.collection === "cash" ? <><Field label="Dinheiro recebido (R$)" required value={amount} autoFocus input={{ inputMode: "decimal", enterKeyHint: "done" }}
            onChange={e => setAmount(e.target.value)} error={change < 0} hint={change >= 0 ? "Troco " + money(change / 100) : "Confira o valor recebido."} />
            <CashNotes label="Preencher dinheiro recebido" due={Math.round(order.total * 100)} value={amount} set={setAmount} /></>
          : <p className="m-0 text-[1.1rem] font-bold">{job.collection === "prepaid" ? "Entregue ao cliente?" : "Recebeu " + money(order.total) + " em " + methodName(job.collection) + "?"}</p>}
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

function pin(job: Job) {
  const { latitude, longitude } = job.delivery
  if (latitude == null || longitude == null) return
  const point = { lat: latitude, lng: longitude }
  if (validPoint(point)) return point
}

const stopKey = (job: Job) => job.id + ":" + job.delivery.version

function planTrip(jobs: Job[], clock: number, start: Point, home?: Point) {
  const points = jobs.map(job => pin(job)!)
  const late = jobs.filter(job => Date.parse(job.delivery.arrival) < clock).length
  const path = (end?: Point) => sequence(points, start, end, late).map(i => stopKey(jobs[i]))
  return { outward: path(), round: path(home) }
}

function RoutePlanner({ jobs, clock, restaurant }: { jobs: Job[]; clock: number; restaurant?: Point }) {
  const [home, setHome] = useState<Point | undefined>(restaurant)
  const [back, setBack] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  // Keep the sequence as stops disappear. Never restart the remaining trip at the restaurant.
  const [plan, setPlan] = useState<{ outward: string[]; round: string[] }>()
  const missing = jobs.filter(job => !pin(job))
  const ids = back ? plan?.round : plan?.outward
  const ready = ids && jobs.every(job => ids.includes(stopKey(job)))
  // Plan a new dispatch from the saved restaurant. A completed stop only shortens the existing trip.
  if (restaurant && jobs.length && !missing.length && !ready) setPlan(planTrip(jobs, clock, restaurant, restaurant))
  const ordered = ready ? [...jobs].sort((a, b) => ids.indexOf(stopKey(a)) - ids.indexOf(stopKey(b))) : jobs
  const stops = ordered.map(job => ({ label: "#" + job.number, point: pin(job) }))
  if (back && home) stops.push({ label: "Restaurante", point: home })
  const links = missing.length ? [] : mapLegs(stops.map(stop => stop.point!))

  function locate(mark: boolean) {
    const fail = () => {
      setBusy(false)
      setError("Não foi possível localizar o celular. Confira a permissão de localização e tente de novo.")
    }
    if (!navigator.geolocation) return fail()
    setBusy(true)
    setError("")
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setBusy(false)
      const start = { lat: coords.latitude, lng: coords.longitude }
      if (!validPoint(start) || coords.accuracy > 100) {
        setError("Localização imprecisa. Tente de novo ao ar livre.")
        return
      }
      if (mark) setHome(start)
      if (missing.length) { setPlan(undefined); return }
      setPlan(planTrip(jobs, clock, start, mark ? start : home))
    }, fail, { enableHighAccuracy: true, timeout: 10000 })
  }

  if (!jobs.length && (!home || !back)) return null
  return <section aria-label="Rota sugerida" className={card + " mb-4 gap-3"}>
    <Typography variant="h2" className="text-[1.15rem]">Rota sugerida</Typography>
    {!home && <p className="m-0">Antes de sair, marque o restaurante pelo GPS do celular. O ponto vale enquanto esta tela estiver aberta.</p>}
    <div className="flex flex-wrap gap-2">
      {!home && <Button disabled={busy} onClick={() => locate(true)}>Marcar restaurante aqui</Button>}
      {!!jobs.length && !missing.length && <Button disabled={busy} onClick={() => locate(false)}>Recalcular daqui</Button>}
      {home && <Button aria-pressed={back} variant={back ? "contained" : "outlined"} onClick={() => setBack(!back)}>
        {back && <span aria-hidden="true" className="mr-2">✓</span>}<span>Voltar ao restaurante</span>
      </Button>}
    </div>
    {busy && <span role="status">Localizando…</span>}
    {error && <span role="alert">{error}</span>}
    {!!jobs.length && <p className="m-0 text-muted">{missing.length
      ? "Sem ponto no mapa: " + missing.map(job => "#" + job.number).join(", ") + ". Use a rota de cada pedido."
      : ready ? "Distâncias em linha reta, sem trânsito. Confira os prazos." : "Por prazo de entrega. Use o GPS para calcular por distância."}</p>}
    {links.map((link, i) => <div key={i} className="grid gap-2">
      <b>{stops.slice(i * 4, i * 4 + 4).map(stop => stop.label).join(" → ")}</b>
      <Button href={link} target="_blank" rel="noreferrer" variant="contained">
        {links.length > 1 ? "Abrir trecho " + (i + 1) + " no Google Maps" : "Abrir rota no Google Maps"}
      </Button>
    </div>)}
  </section>
}

/** Phone screen for a courier signed in with delivery.own: the server sends only their own open deliveries. */
export default function CourierScreen({ orders }: { orders: RestaurantOrder[] }) {
  const { online, clock, couriers, staff, device, seenAt, retry, restaurant } = useLive()
  const { steps, unavailable, send, record } = useOutbox(staff?.login, device, online, retry)
  const rank = { dispatched: 0, failed: 1 } as Record<string, number | undefined>
  const jobs = orders.filter((o): o is Job => !!o.delivery)
    .sort((a, b) => (rank[a.delivery.state] ?? 2) - (rank[b.delivery.state] ?? 2) || Date.parse(a.delivery.arrival) - Date.parse(b.delivery.arrival))
  return <>
    <PageHeading title={couriers[0] ? "Entregas · " + couriers[0].name : "Minhas entregas"} help={<HelpButton place="courier" />}><b>{jobs.length} em aberto</b></PageHeading>
    {!couriers[0] && <p>Seu login não está ligado a um entregador. Peça ao gerente em Entregas → Entregadores.</p>}
    {unavailable && <Notice severity="warning">Este navegador não guarda registros. Sem conexão, não será possível registrar entregas.</Notice>}
    <RoutePlanner key={[staff?.login, restaurant?.lat, restaurant?.lng].join(":")} restaurant={restaurant} clock={clock} jobs={jobs.filter(job => job.delivery.state === "dispatched" && job.delivery.address &&
      afterSteps(job.delivery, steps.filter(step => !step.stranded && step.orderId === job.id), seenAt).state === "dispatched")} />
    <Steps steps={steps} send={send} />
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] items-start gap-4">
      {jobs.map(order => <Stop key={order.id + ":" + order.delivery.version} order={order} steps={steps.filter(step => step.orderId === order.id)} seenAt={seenAt} record={record} clock={clock} />)}
      {couriers[0] && !jobs.length && <Empty>Nenhuma entrega atribuída.</Empty>}
    </div>
  </>
}
