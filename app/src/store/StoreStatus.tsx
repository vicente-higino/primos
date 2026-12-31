import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import { Dialog, Line, Panel, Submit } from "../financial/parts"
import { useLive } from "../live"
import type { Access } from "../permissions"
import { Notice } from "../Shell"
import { ChoiceGroup, Field } from "../ui"
import type { OnlineInbox } from "./admin"
import { kindLabels, pauses, todayKey, type OrderKind, type Pause } from "./config"
import { dayOf, hourText, midnight, openWindow, timeText, whenText } from "./hours"
import { afterThis, kindsOf, storeStatus, todayChanges, type StoreNow } from "./status"
import type { useStoreCall } from "./useStoreCall"

type Call = ReturnType<typeof useStoreCall>
type Change = "close" | "later" | "open"
const tones = { open: "text-ok", warning: "text-warning", closed: "text-danger" } as const, edges = { open: "border-ok!", warning: "border-warning!", closed: "border-danger!" } as const
const half = 30 * 60_000, minute = 60_000, clockText = (at: number) => hourText(timeText(at))
const changes: Record<Change, { title: string; done: string }> = { close: { title: "Fechar mais cedo hoje", done: "Fechar mais cedo" }, later: { title: "Fechar mais tarde hoje", done: "Fechar mais tarde" }, open: { title: "Abrir agora", done: "Abrir agora" } }
const isOpen = (store: StoreNow, kind: OrderKind, now: number) => !!openWindow(store.hours[kind]!, now)

/** Half hours worth offering. Any other time can be typed. */
function timesFor(change: Change, store: StoreNow, kinds: OrderKind[], now: number) {
  const ends = kinds.flatMap(k => openWindow(store.hours[k]!, now)?.[1] ?? []), end = Math.max(now, ...ends), next = Math.ceil((now + minute) / half) * half
  const from = change === "close" ? next : change === "later" ? Math.floor(end / half) * half + half : Math.ceil((now + (store.cutoffMinutes + 30) * minute) / half) * half
  return Array.from({ length: 4 }, (_, i) => from + i * half).filter(at => change !== "close" || at < end)
}
/** The next time the clock shows this. */
const nextTime = (text: string, now: number) => { if (!/^\d\d:\d\d$/.test(text)) return null; const at = midnight(dayOf(now)) + (Number(text.slice(0, 2)) * 60 + Number(text.slice(3))) * minute; return at > now ? at : at + 86_400_000 }

function TodayForm({ change, data, store, call, close, done }: { change: Change; data: OnlineInbox; store: StoreNow; call: Call; close: () => void; done: () => void }) {
  const live = useLive().clock, clock = Math.max(live, Date.parse(data.at)), [now] = useState(clock), able = kindsOf(store).filter(k => change === "close" || isOpen(store, k, now) === (change === "later"))
  const [what, setWhat] = useState<"all" | OrderKind>("all"), [choice, setChoice] = useState(""), [typed, setTyped] = useState("")
  const kinds = what === "all" ? able : [what], to = choice === "now" ? Math.max(clock, now) : choice === "other" ? nextTime(typed, clock) : choice ? Number(choice) : null
  const made = to === null ? null : todayChanges(store.hours, kinds, change === "close" ? "close" : "open", to, clock), useless = !!made && !Object.keys(made).length
  const after = made && kinds.filter(k => made[todayKey(k)]).map(kind => ({ kind, today: made[todayKey(kind)]! }))
  const booked = change === "close" && after ? data.rows.filter(r => { const own = made[todayKey(r.details.kind)]; return own && r.slot && Date.parse(r.slot) >= own.to && Date.parse(r.slot) < own.until && (r.state === "submitted" || (r.order?.heldUntil && !r.order.canceled)) }).length : 0
  const submit = (e: FormEvent) => { e.preventDefault(); if (to !== null) void call.send("today", { action: change === "close" ? "close" : "open", kinds, to: choice === "now" ? null : new Date(to).toISOString() }, done) }
  return <Dialog title={changes[change].title} busy={call.busy} close={close}><form className="grid gap-4" onSubmit={submit}>
    {able.length > 1 && <ChoiceGroup label="O que muda" value={what} change={v => { setWhat(v); setChoice("") }} options={[["all", "Tudo"], ...able.map(k => [k, "Só " + kindLabels[k].toLowerCase()] as const)]} />}
    <ChoiceGroup label="Fechar às" compact value={choice} change={setChoice} options={[...(change === "close" && kinds.some(k => isOpen(store, k, now)) ? [["now", "Agora"] as const] : []), ...timesFor(change, store, kinds, now).map(at => [String(at), clockText(at)] as const), ["other", "Outro"]]} />
    {choice === "other" && <Field label="Horário" type="time" required value={typed} onChange={e => setTyped(e.target.value)} />}
    {after?.map(({ kind, today }) => <Line key={kind} label={kindLabels[kind]} value={"fecha " + (choice === "now" ? "agora" : whenText(today.to, clock)) + (choice !== "now" && store.cutoffMinutes ? " · último pedido às " + clockText(today.to - store.cutoffMinutes * minute) : "")} />)}
    {useless && <Notice severity="warning">{change === "close" ? "Escolha um horário antes do fechamento." : "Escolha um horário depois do fechamento."}</Notice>}
    {booked > 0 && <Notice severity="warning">{booked === 1 ? "1 pedido agendado para depois desse horário continua valendo." : booked + " pedidos agendados para depois desse horário continuam valendo."}</Notice>}
    <Submit error={call.error} busy={call.busy} disabled={call.blocked || !made || useless} danger={change === "close"} back={close}>{changes[change].done}</Submit></form></Dialog>
}

function PauseForm({ store, call, close, done }: { store: StoreNow; call: Call; close: () => void; done: () => void }) {
  const { clock } = useLive(), [what, setWhat] = useState<Pause>("all"), [length, setLength] = useState("30"), next = afterThis(store, what === "all" ? kindsOf(store) : [what], clock)
  const chosen = length === "next" && next === null ? "" : length, until = () => chosen === "0" ? null : new Date(chosen === "next" ? next! : Date.now() + Number(chosen) * minute).toISOString()
  return <Dialog title="Pausar pedidos online" busy={call.busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); if (chosen) void call.send("pause", { pause: what, until: until() }, done) }}>
    <ChoiceGroup label="Pausar" value={what} change={setWhat} options={(Object.keys(pauses) as Pause[]).map(k => [k, pauses[k]] as const)} />
    <ChoiceGroup label="Por quanto tempo" value={chosen} change={setLength} options={[["15", "15 min"], ["30", "30 min"], ["60", "1 hora"], ...(next === null ? [] : [["next", "Até a próxima abertura", { detail: whenText(next, clock) }] as const]), ["0", "Até eu retomar"]]} />
    <Submit error={call.error} busy={call.busy} disabled={call.blocked || !chosen} danger back={close}>Pausar</Submit></form></Dialog>
}

/** What the store is doing now, and the switches that act at once. */
export default function StoreStatus({ data, access, call, refresh }: { data: OnlineInbox; access: Access; call: Call; refresh: () => void }) {
  const { switches: s, store } = data, live = useLive().clock, clock = Math.max(live, Date.parse(data.at)), [asking, setAsking] = useState<Change | "pause">(), manual = s.manualUntil && Date.parse(s.manualUntil) > clock
  const status = storeStatus(store, s, clock), on = !!store && s.accepting, may = access["online.pause"] && on, kinds = store ? kindsOf(store) : [], open = on ? kinds.filter(k => isOpen(store, k, clock)) : []
  const paused = s.pause && (!s.pausedUntil || Date.parse(s.pausedUntil) > clock) ? s.pause : null, changed = Object.values(s.today ?? {}).some(t => t.until > clock)
  const extra = (prep: number, travel: number) => void call.send("extra", { prep, travel }, refresh), longer = [s.extraPrep > 0 && `preparo +${s.extraPrep} min`, s.extraTravel > 0 && `entrega +${s.extraTravel} min`].filter(Boolean)
  const close = () => { setAsking(undefined); call.setError("") }, done = () => { setAsking(undefined); refresh() }, ask = (what: Change | "pause") => { call.setError(""); setAsking(what) }
  return <Panel className={"border-t-4! " + edges[status.tone]} title={<span className={tones[status.tone]}>{status.title}</span>} action={!store ? undefined : !s.accepting ? access["store.publish"] && <Button variant="contained" color="primary" disabled={call.blocked} onClick={() => void call.send("store/open", { accepting: true }, refresh)}>Ligar loja</Button>
    : may && (paused ? <Button variant="contained" color="primary" disabled={call.blocked} onClick={() => void call.send("pause", { pause: null, until: null }, refresh)}>Retomar</Button> : <Button color="error" disabled={call.blocked} onClick={() => ask("pause")}>Pausar</Button>)}>
    <div className="mb-4 grid gap-1">
      {status.detail && <b className="text-[1.1rem]">{status.detail}</b>}
      {status.kinds.map(k => <div key={k.kind}><b>{kindLabels[k.kind]}</b> · <span className={"font-semibold " + tones[k.tone]}>{k.text}</span></div>)}
      {status.today.map(text => <div key={text}>{text}</div>)}
      {on && longer.length > 0 && <div className="font-semibold text-warning">Prazo maior: {longer.join(" · ")}</div>}
    </div>
    {may && <div className="mb-4 flex flex-wrap gap-3">
      {kinds.length > open.length && paused !== "all" && <Button disabled={call.blocked} onClick={() => ask("open")}>{open.length ? `Abrir ${kinds.filter(k => !open.includes(k)).map(k => kindLabels[k].toLowerCase()).join(" e ")} agora` : "Abrir agora"}</Button>}
      {open.length > 0 && <><Button disabled={call.blocked} onClick={() => ask("close")}>Fechar mais cedo hoje</Button>{open.some(k => openWindow(store!.hours[k]!, clock)![1] - clock < 18 * 3_600_000) && <Button disabled={call.blocked} onClick={() => ask("later")}>Fechar mais tarde hoje</Button>}</>}
      {changed && <Button disabled={call.blocked} onClick={() => void call.send("today", { action: "normal", kinds: [], to: null }, refresh)}>Voltar ao horário normal</Button>}</div>}
    {access["online.times"] && <div className="grid grid-cols-2 gap-4 max-[760px]:grid-cols-1"><ChoiceGroup label="Preparo dos novos pedidos" compact value={String(s.extraPrep)} disabled={call.blocked} change={v => extra(Number(v), s.extraTravel)} options={["0", "10", "20", "30"].map(v => [v, v === "0" ? "Normal" : `+${v} min`] as const)} /><ChoiceGroup label="Entrega dos novos pedidos" compact value={String(s.extraTravel)} disabled={call.blocked} change={v => extra(s.extraPrep, Number(v))} options={["0", "10", "20", "30"].map(v => [v, v === "0" ? "Normal" : `+${v} min`] as const)} /></div>}
    {(data.automatic.store || data.automatic.whatsapp) && access["online.accept"] && <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><b>Aceite automático {manual ? "pausado" : "ligado"}{!data.automatic.whatsapp ? " · pedidos da loja online" : !data.automatic.store ? " · pedidos iniciados no WhatsApp" : ""}</b><Button disabled={call.blocked} onClick={() => void call.send("manual", { until: manual ? null : new Date(Date.now() + 60 * 60_000).toISOString() }, refresh)}>{manual ? "Voltar ao automático" : "Aceitar à mão por 1 hora"}</Button></div>}
    {store && asking === "pause" && <PauseForm store={store} call={call} close={close} done={done} />}
    {store && asking && asking !== "pause" && <TodayForm key={asking} change={asking} data={data} store={store} call={call} close={close} done={done} />}
  </Panel>
}
