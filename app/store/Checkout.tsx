import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { phoneKey } from "../src/customers.ts"
import { kindLabels } from "../src/store/config.ts"
import { dayOf, dayText, timeText } from "../src/store/hours.ts"
import type { CheckInput, Place, SubmitInput, Track } from "../src/store/model.ts"
import Address, { emptyPlace } from "./Address.tsx"
import { api, ApiError, campaign, tally } from "./api.ts"
import { agree, changesIn, FreeDelivery, stripped, Totals, Kept } from "./Cart.tsx"
import { choiceLines } from "./describe.ts"
import { KindSwitch } from "./Home.tsx"
import { addKnown, emptyCart, loadContent, loadPerson, loadSending, saveContent, saveLeft, savePerson, saveSending } from "./keep.ts"
import { end, linked, linkedView } from "./linked.ts"
import { Choice, Empty, Entry, Link, Loading, Notice, Top } from "./parts.tsx"
import { go } from "./route.ts"
import { minutesText, money, newId, newToken, phoneText, useStore } from "./store.ts"
import { linkedCart, useCheck } from "./useCheck.ts"

const cleanCents = (text: string) => { const v = text.replace(/[^\d,]/g, "").replace(",", "."); return v && Number.isFinite(+v) ? Math.round(+v * 100) : null }
type Phase = "editing" | "sending" | "uncertain"

export default function Checkout() {
  const { view, cart, kind, change, table, kept, now, account } = useStore(), [person, setPerson] = useState(loadPerson), [method, setMethod] = useState<string | null>(null), [needChange, setNeedChange] = useState<boolean | null>(null), [tendered, setTendered] = useState(""), [slot, setSlot] = useState<string | null>(null), [later, setLater] = useState(false), [day, setDay] = useState(""), [notes, setNotes] = useState("")
  const [wish, setWish] = useState<number>(), [picked, setPicked] = useState(0), [phase, setPhase] = useState<Phase>(() => loadSending() ? "uncertain" : "editing"), [message, setMessage] = useState(""), [twin, setTwin] = useState<"again" | "anyway">(), [tried, setTried] = useState(false), [refresh, setRefresh] = useState(0), busy = useRef(false), form = useRef<HTMLDivElement>(null)
  const place = person.place ?? emptyPlace, input: CheckInput | null = kind ? { kind, lines: stripped(cart.lines), codes: cart.codes, rewards: cart.rewards, cashback: cart.cashback, point: kind === "delivery" ? place.point : null, method: method && method.replace(/^now:/, ""), ...(method?.startsWith("now:") ? { prepay: true } : {}), slot: later ? slot : null, ...(table ? { visit: table.visit } : {}) } : null
  const { check, current, error } = useCheck(input, refresh), price = changesIn(cart.lines, check), methods = check?.methods ?? view.methods[kind ?? "pickup"] ?? [], keyOf = (m: { id: string; prepay?: boolean }) => (m.prepay ? "now:" : "") + m.id, chosen = methods.find(m => keyOf(m) === method), ahead = methods.some(m => m.prepay), collect = kind === "delivery" ? " na entrega" : " na retirada"
  const payments = [{ title: "Pagar agora", list: methods.filter(m => m.prepay) }, { title: "Pagar" + collect, list: methods.filter(m => !m.prepay) }].filter(g => g.list.length)
  useEffect(() => { savePerson(person) }, [person]); useEffect(() => { tally("checkout", "", true) }, [])
  useEffect(() => { const again = () => { if (document.visibilityState === "visible") setRefresh(n => n + 1) }; document.addEventListener("visibilitychange", again); return () => document.removeEventListener("visibilitychange", again) }, [])
  // Closed for now but open for booking: the only choice is made for the customer to see, not in silence.
  const mustBook = !!check && !later && check.problems.some(p => p.code === "store") && check.slots.some(s => !s.full)
  const days = useMemo(() => [...new Set(check?.slots.map(s => dayOf(Date.parse(s.at))) ?? [])], [check?.slots]), shownDay = days.includes(day) ? day : days[0]
  const tenderedCents = chosen?.cash && needChange ? cleanCents(tendered) : null, /** From a chat it is never asked: the restaurant has the number that wrote to it. */ phoned = linked || /^\d{10,11}$/.test(phoneKey(person.phone)), set = (next: Partial<Place>) => setPerson(p => ({ ...p, place: { ...emptyPlace, ...p.place, ...next } }))
  const wrong: Record<string, string | undefined> = !tried ? {} : {
    ...(kind !== "table" && person.name.trim().length < 2 ? { name: "Informe seu nome." } : {}), ...(kind !== "table" && !phoned ? { phone: "Informe o telefone com DDD." } : {}),
    ...(kind === "delivery" ? { ...(place.street.trim().length < 3 ? { street: "Informe a rua." } : {}), ...(!place.number.trim() ? { number: "Informe o número, ou S/N." } : {}), ...(!place.district.trim() ? { district: "Informe o bairro." } : {}), ...(place.cep && !/^\d{5}-\d{3}$/.test(place.cep) ? { cep: "São 8 números." } : {}), ...(!place.point ? { point: "Marque no mapa onde fica a entrega." } : {}) } : {}),
    ...(kind !== "table" && !chosen ? { method: "Escolha a forma de pagamento." } : {}), ...(chosen?.cash && needChange === null ? { change: "Precisa de troco?" } : chosen?.cash && needChange && (tenderedCents === null || (check && tenderedCents < check.totalCents)) ? { change: "Informe um valor maior que o total." } : {}), ...(later && !slot ? { slot: "Escolha o horário." } : {}) }
  const issues = (tried ? Object.keys(wrong).length : 0), stops = check?.problems.filter(p => !(p.code === "area" && !place.point)) ?? []

  const done = (track: Track, sent: { id: string; token: string }) => {
    // It is an order of the store from here on, followed as any other.
    if (linked) { const url = track.pix?.card?.url; end(); addKnown({ token: sent.token, code: track.code, at: Date.now() }); if (url) saveLeft(sent.token); location.replace(url ?? "/pedido#" + sent.token); return }
    addKnown({ token: sent.token, code: track.code, at: Date.now() }); saveSending(null); saveContent(null); change({ ...emptyCart, kind: cart.kind }); go("/pedido#" + sent.token, true)
    // Straight to the card. Coming back by any way finds the order's page.
    const url = track.pix?.card?.url; if (url) { saveLeft(sent.token); location.assign(url) } }
  /** Sends exactly what was agreed. The id and secret were saved before, so sending again is always the same order. */
  async function deliver(content: SubmitInput) {
    if (busy.current) return
    busy.current = true
    setPhase("sending"); setMessage("")
    try { done(await api<Track>(linked ? "whatsapp/orders" : "orders", content, {}, 25_000), content) } catch (reason) {
      const failure = reason as ApiError
      // Only an answer from the restaurant ends an attempt. Silence means it may have arrived.
      if (failure.status === 0 || failure.status >= 500 || failure.code === "slow") { setPhase("uncertain"); setMessage(failure.code === "slow" ? "A loja está muito movimentada. Aguarde um minuto e verifique." : "") } else {
        if (failure.code === "used") { await find(content.token, content.id); return }
        saveSending(null); saveContent(null); setPhase("editing"); setTwin(failure.code === "duplicate" ? "again" : failure.code === "draft" ? "anyway" : undefined); setMessage(failure.message); setRefresh(n => n + 1)
      }
    } finally { busy.current = false }
  }
  /** Asks whether the restaurant has it, without sending anything. */
  async function find(token: string, id: string) {
    setPhase("sending")
    try { done(await api<Track>("track", undefined, { "x-order-token": token }), { id, token }) } catch (reason) {
      const failure = reason as ApiError
      setPhase("uncertain")
      setMessage(failure.code === "unknown" ? "O restaurante não recebeu este pedido. Você pode enviar de novo." : "Ainda sem conexão com o restaurante.")
    }
  }
  const submit = (again?: "again" | "anyway") => {
    setTried(true)
    const problem = form.current && !again && requestAnimationFrame(() => { const first = form.current?.querySelector<HTMLElement>('[data-wrong], [aria-invalid="true"]'); if (first) { first.scrollIntoView({ block: "center" }); (first.matches("input") ? first : first.querySelector<HTMLElement>("input, button"))?.focus({ preventScroll: true }) } })
    void problem
    // Tapped before the restaurant confirmed the last change: it goes as soon as the answer agrees.
    if (complete && !current && !error && !kept) { setWish(check?.totalCents ?? 0); return }
    if (!ready || !input || !check) return
    const sending = { id: newId(), token: newToken(), at: Date.now() }, own = { id: sending.id, token: sending.token, name: person.name.trim(), place: kind === "delivery" ? place : null, notes: notes.trim(), tenderedCents, expectedCents: check.totalCents, menuVersion: check.menuVersion, ...(again ? { [again]: true } : {}) }
    const content = (linked ? { ...linkedCart(input), ...own, session: linkedView()?.id } : { ...input, ...own, phone: person.phone, link: campaign() }) as SubmitInput
    saveSending(sending); saveContent(content); tally("ready", "", true)
    void deliver(content)
  }
  const complete = (kind === "table" || (person.name.trim().length > 1 && phoned && !!chosen && (!chosen.cash || needChange === false || (needChange && tenderedCents !== null && !!check && tenderedCents >= check.totalCents)))) && (kind !== "delivery" || (place.street.trim().length > 2 && !!place.number.trim() && !!place.district.trim() && !!place.point && (!place.cep || /^\d{5}-\d{3}$/.test(place.cep)))) && (!later || !!slot)
  const ready = complete && current && !price.length && !stops.length && !kept

  const proceed = useEffectEvent(() => { const seen = wish; setWish(undefined); if (check && check.totalCents !== seen) setMessage(`O total agora é ${money(check.totalCents)}. Confira e envie.`); else submit() })
  useEffect(() => { if (wish !== undefined && (current || error)) proceed() }, [wish, current, error])
  const unknown = kind === "delivery" && !check?.area, minutes = unknown ? undefined : check?.minutes

  if (phase !== "editing") { const sending = loadSending(), content = loadContent()
    return <><Top title="Enviando o pedido" fallback="/carrinho" /><main className="center" aria-live="assertive">{phase === "sending" ? <Loading>Enviando o pedido ao restaurante…</Loading> : <>
      <h2>Não sabemos se o pedido chegou</h2><p>{message || "A conexão caiu antes da resposta. Confira antes de fazer outro pedido."}</p>
      {sending && <button type="button" className="button primary" onClick={() => void find(sending.token, sending.id)}>Verificar agora</button>}
      {content && sending?.id === content.id && message.startsWith("O restaurante não recebeu") && <button type="button" className="button" onClick={() => void deliver(content)}>Enviar de novo</button>}
      {message.startsWith("O restaurante não recebeu") && <button type="button" className="plain" onClick={() => { saveSending(null); saveContent(null); setPhase("editing"); setMessage("") }}>Voltar e revisar</button>}
      {(view.phone || view.whatsapp) && <p>Se preferir, ligue: <a href={"tel:" + (view.phone || view.whatsapp).replace(/[^\d+]/g, "")}>{view.phone || phoneText(view.whatsapp)}</a></p>}</>}</main></> }
  if (!cart.lines.length || !kind) return <><Top title="Finalizar" /><Empty title="Seu carrinho está vazio" replace /></>
  return <><Top title="Finalizar pedido" fallback="/carrinho" /><main ref={form}>
    {kept && <Kept />}
    {!account && !linked && <p className="hint"><Link to="/conta">Entrar na conta</Link> é opcional.</p>}
    {table ? <section><h2>Mesa {table.table}</h2><label className="field"><span>Seu nome (opcional)</span><input value={person.name} maxLength={60} autoComplete="given-name" onChange={e => setPerson({ ...person, name: e.target.value })} /></label></section> : <>
      <section><h2>Como você quer receber</h2><KindSwitch />{kind === "pickup" && <p>Retire em {view.address}. {view.texts.pickup}</p>}</section>
      {kind === "delivery" && <section><h2>Onde entregar</h2>{!!account?.addresses.length && <div className="pills" role="group" aria-label="Endereços salvos">{account.addresses.map((a, i) => <button key={i} type="button" onClick={() => { const { label: _l, ...rest } = a; set(rest); setPicked(n => n + 1) }}>{a.label || a.street}</button>)}</div>}<Address key={picked} place={place} change={set} wrong={f => wrong[f]} /></section>}
      <section data-wrong={!!wrong.slot || undefined}><h2>Quando</h2><div role="radiogroup" aria-label="Quando">
        <Choice on={!later} label={kind === "delivery" ? "Entregar agora" : "Retirar assim que ficar pronto"} detail={minutes && !mustBook ? "em " + minutesText(minutes) : ""} disabled={mustBook} pick={() => { setLater(false); setSlot(null) }} />
        {!!check?.slots.length && <Choice on={later} label={kind === "delivery" ? "Agendar entrega" : "Agendar retirada"} pick={() => setLater(true)} />}</div>
        {later && check && <div className="slots"><div className="pills" role="radiogroup" aria-label="Dia">{days.map(d => <button key={d} type="button" role="radio" aria-checked={d === shownDay} onClick={() => { setDay(d); setSlot(null) }}>{dayText(d, now)}</button>)}</div><div className="pills" role="radiogroup" aria-label="Horário">{check.slots.filter(s => dayOf(Date.parse(s.at)) === shownDay).map(s => <button key={s.at} type="button" role="radio" aria-checked={slot === s.at} disabled={s.full} onClick={() => setSlot(s.at)}>{timeText(Date.parse(s.at))}{s.full && " · lotado"}</button>)}</div></div>}
        {wrong.slot && <p role="alert" className="bad">{wrong.slot}</p>}</section>
      <section><h2>Quem recebe</h2><div className="pair"><Entry label="Nome" error={wrong.name} value={person.name} maxLength={60} autoComplete="name" onChange={e => setPerson({ ...person, name: e.target.value })} />
        {!linked && <Entry label="Telefone com DDD" error={wrong.phone} type="tel" inputMode="tel" autoComplete="tel-national" value={person.phone} onChange={e => setPerson({ ...person, phone: phoneText(e.target.value) })} />}</div>
        {linked ? <p>Vamos usar o número desta conversa do WhatsApp para acompanhar seu pedido.</p> : <label className="tick"><input type="checkbox" checked={person.remember} onChange={e => setPerson({ ...person, remember: e.target.checked })} /> Lembrar meus dados neste aparelho</label>}</section>
      <section data-wrong={!!(wrong.method || wrong.change) || undefined}><h2>Pagamento{ahead ? "" : collect}</h2><div role="radiogroup" aria-label="Forma de pagamento">{payments.map(g => <div key={g.title} role="group" aria-label={g.title}>{ahead && <h3>{g.title}</h3>}<div className="tiles">{g.list.map(m => <Choice key={keyOf(m)} on={method === keyOf(m)}
        label={m.prepay ? <>{m.card ? "Cartão" : "Pix"}<span className="hidden"> agora</span>{m.card ? <small>Na página do Mercado Pago</small> : !m.first && <small>Depois que o restaurante aceitar</small>}</> : <>{m.name}{ahead && <span className="hidden">{collect}</span>}</>} pick={() => { setMethod(keyOf(m)); setNeedChange(null) }} />)}</div></div>)}</div>{wrong.method && <p role="alert" className="bad">{wrong.method}</p>}
        {chosen?.cash && <div role="radiogroup" aria-label="Troco"><h3>Troco</h3><div className="tiles"><Choice on={needChange === false} label="Não preciso de troco" pick={() => setNeedChange(false)} /><Choice on={needChange === true} label="Preciso de troco" pick={() => setNeedChange(true)} /></div>{needChange && <label className="field"><span>Troco para quanto?</span><input inputMode="decimal" placeholder="100,00" value={tendered} aria-invalid={!!wrong.change} onChange={e => setTendered(e.target.value)} /></label>}{wrong.change && <p role="alert" className="bad">{wrong.change}</p>}</div>}
        {view.texts.payment && <p>{view.texts.payment}</p>}</section></>}
    <section><h2>Resumo</h2><ul className="review">{cart.lines.map(l => <li key={l.id}><div className="line"><b>{l.quantity}× {l.name}</b><span className="dots" aria-hidden="true" /><span className="price">{money((check?.lines.find(c => c.id === l.id)?.unitCents || l.cents) * l.quantity)}</span></div>{choiceLines(l.changes, view.items, l.productId).map(t => <small key={t}>{t}</small>)}{l.notes && <small>“{l.notes}”</small>}</li>)}</ul>
      <label className="field"><span>Observação para o restaurante</span><input value={notes} maxLength={140} onChange={e => setNotes(e.target.value)} /></label>{check && <Totals check={check} kind={kind} />}{check && kind === "delivery" && <FreeDelivery check={check} />}
      {view.texts.cancellation && <details><summary>Cancelamento</summary><p className="prose">{view.texts.cancellation}</p></details>}{(view.texts.terms || view.texts.privacy) && <p className="hint">{view.texts.terms && <Link to="/sobre/terms">Termos de uso</Link>} {view.texts.privacy && <Link to="/sobre/privacy">Privacidade</Link>}</p>}</section>
    {price.length > 0 && check && <Notice tone="warn" action={<button type="button" className="button" onClick={() => change({ lines: agree(cart.lines, check) })}>Entendi</button>}>{price.map(n => <p key={n}>{n}</p>)}</Notice>}
    {stops.map(p => <Notice key={p.text} tone="bad" action={p.line || p.code === "minimum" ? <Link to="/carrinho" className="plain">Ver carrinho</Link> : p.code === "area" && view.kinds.pickup ? <button type="button" className="plain" onClick={() => change({ kind: "pickup" })}>Retirar no local</button> : undefined}>{p.text}</Notice>)}
    {error && <Notice tone="bad" action={<button type="button" className="plain" onClick={() => setRefresh(refresh + 1)}>Tentar de novo</button>}>{error.message}</Notice>}
    {message && <Notice tone="bad" action={twin ? <button type="button" className="button" onClick={() => submit(twin)}>{twin === "anyway" ? "Enviar estes itens" : "Enviar mesmo assim"}</button> : undefined}>{message}</Notice>}
  </main>
  <footer className="action"><div className="sum-line"><span>{table ? "Mesa " + table.table : unknown && check?.freeDeliveryCents !== 0 ? "Sem a taxa de entrega" : kindLabels[kind]}{minutes && !later ? " · " + minutesText(minutes) : ""}</span><b>{check ? money(check.totalCents) : "…"}</b></div><button type="button" className="button primary" disabled={!check || kept || wish !== undefined || (tried && !issues && !ready && current)} onClick={() => submit()}>{wish !== undefined ? "Conferindo…" : chosen?.card ? "Pagar com cartão" : chosen?.first ? "Pagar com Pix" : "Enviar pedido"}</button></footer></>
}
