import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react"
import type { Track } from "../src/store/model.ts"
import { api, ApiError } from "./api.ts"
import { addKnown, loadKnown, loadLeft, saveLeft, tokenOf, type KeptLine } from "./keep.ts"
import { Help } from "./Help.tsx"
import { keepValid } from "./Product.tsx"
import Install from "./Install.tsx"
import Notices from "./Notices.tsx"
import { Empty, Loading, Notice, Top } from "./parts.tsx"
import { go } from "./route.ts"
import { lineCents, money, newId, useStore } from "./store.ts"

const Pix = lazy(() => import("./Pix.tsx"))
const hour = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }), at = (t: string) => hour.format(new Date(t))
/** Follows one order: a live stream while it holds, and a question every few seconds when it does not. */
function useTrack(token: string) {
  const [track, setTrack] = useState<Track>(), [error, setError] = useState<ApiError>(), [live, setLive] = useState(false), [refresh, setRefresh] = useState(0)
  useEffect(() => {
    if (!token) return
    const control = new AbortController(), headers = { "x-order-token": token }
    let timer = 0, delay = 2_000
    const wait = (work: () => void, time: number) => { clearTimeout(timer); timer = window.setTimeout(work, time) }
    const ask = async () => { try { setTrack(await api<Track>("track", undefined, headers)); setError(undefined) } catch (reason) { if (!control.signal.aborted) setError(reason as ApiError) } }
    const listen = async () => {
      if (control.signal.aborted || document.visibilityState === "hidden") return
      const inner = new AbortController(), stop = () => inner.abort()
      control.signal.addEventListener("abort", stop)
      let watch = window.setTimeout(stop, 45_000)
      try {
        const response = await fetch("/api/store/track/live", { headers, signal: inner.signal })
        if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("text/event-stream")) throw new Error("no stream")
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
        let pending = ""
        for (;;) { const { done, value } = await reader.read(); if (done) break
          clearTimeout(watch); watch = window.setTimeout(stop, 45_000)
          const frames = (pending + value).split("\n\n"); pending = frames.pop() ?? ""
          for (const f of frames) if (f.startsWith("data: ")) { setTrack(JSON.parse(f.slice(6))); setError(undefined); setLive(true); delay = 2_000 } }
      } catch { /* Asked below instead. */ } finally { clearTimeout(watch); control.signal.removeEventListener("abort", stop) }
      if (control.signal.aborted) return
      setLive(false); await ask()
      delay = Math.min(delay * 2, 20_000); wait(() => void listen(), delay)
    }
    const seen = () => { if (document.visibilityState === "visible") { delay = 2_000; void ask(); wait(() => void listen(), 100) } }
    void ask().then(listen)
    document.addEventListener("visibilitychange", seen); addEventListener("online", seen)
    return () => { control.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", seen); removeEventListener("online", seen) }
  }, [token, refresh])
  const retry = useCallback(() => setRefresh(n => n + 1), [])
  return { track, error, live, setTrack, retry }
}

/** The lines of an earlier order as today's menu makes them, and what is different now. */
export function useRepeat() {
  const { view, change, cart } = useStore()
  return (lines: Pick<KeptLine, "productId" | "quantity" | "changes" | "notes">[], names: Map<string, { name: string; cents?: number }>) => {
    const notes: string[] = [], next = lines.flatMap(l => { const item = view.items.find(i => i.id === l.productId && !i.inside), old = names.get(l.productId)
      if (!item) { notes.push((old?.name ?? "Um produto") + " saiu do cardápio."); return [] }
      if (item.stockOut || item.availability !== "active") { notes.push(item.name + " está em falta hoje."); return [] }
      const changes = keepValid(item, l.changes, view.items), cents = lineCents(item, changes, view.items) ?? 0
      if (Object.keys(changes).length < Object.keys(l.changes).length) notes.push(item.name + ": uma opção não existe mais. Confira o item.")
      if (old?.cents !== undefined && old.cents !== cents * l.quantity) notes.push(`${item.name}: ${money(old.cents)} antes, ${money(cents * l.quantity)} agora.`)
      return [{ id: newId(), productId: item.id, name: item.name, quantity: l.quantity, changes, notes: l.notes, cents }] })
    if (next.length) change({ lines: [...cart.lines, ...next], codes: [], rewards: [], cashback: 0 })
    return { notes, added: next.length }
  }
}

function Rate({ token, done }: { token: string; done: (t: Track) => void }) {
  const [values, setValues] = useState<Record<string, number>>({}), [comment, setComment] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false)
  const asks = [["overall", "No geral"], ["food", "Comida"], ["packaging", "Embalagem"], ["delivery", "Entrega"], ["service", "Atendimento"]] as const
  const send = async () => { setBusy(true); try { done(await api<Track>("track/rate", { overall: values.overall, food: values.food ?? null, delivery: values.delivery ?? null, packaging: values.packaging ?? null, service: values.service ?? null, comment }, { "x-order-token": token })) } catch (reason) { setError((reason as Error).message) } finally { setBusy(false) } }
  return <section className="rate"><h2>Como foi?</h2>{asks.map(([key, label], i) => (i === 0 || values.overall) && <div key={key} className="stars" role="radiogroup" aria-label={label}><span>{label}</span><div>{[1, 2, 3, 4, 5].map(n => <button key={n} type="button" role="radio" aria-checked={values[key] === n} aria-label={n + (n === 1 ? " estrela" : " estrelas")} data-on={(values[key] ?? 0) >= n || undefined} onClick={() => setValues({ ...values, [key]: n })}>★</button>)}</div></div>)}
    {values.overall && <><label className="field"><span>Comentário (opcional)</span><textarea rows={3} maxLength={500} value={comment} onChange={e => setComment(e.target.value)} /></label><button type="button" className="button" disabled={busy} onClick={() => void send()}>Enviar avaliação</button></>}{error && <p role="alert" className="bad">{error}</p>}</section>
}

/** The order in the address: its secret, the way back from the card page, or the code of a tapped notice. */
const asked = () => { const search = new URLSearchParams(location.search); return location.hash.slice(1) || (search.has("volta") ? loadLeft() : tokenOf(search.get("aviso") ?? "")) }
export default function TrackPage() {
  const { view, say } = useStore(), [token, setToken] = useState(asked), { track, error, live, setTrack, retry } = useTrack(token), [asking, setAsking] = useState(false), [problem, setProblem] = useState(""), [notes, setNotes] = useState<string[]>([]), repeat = useRepeat(), before = useRef("")
  useEffect(() => { const read = () => setToken(location.hash.slice(1)); addEventListener("hashchange", read); return () => removeEventListener("hashchange", read) }, [])
  // Back from the card page or from a notice: the additions to the address go away.
  useEffect(() => { if (!token || location.hash) return
    const paying = new URLSearchParams(location.search).has("volta")
    go("/pedido#" + token, true)
    if (!paying) return
    saveLeft(null)
    void api<Track>("track/back", {}, { "x-order-token": token }).then(setTrack, () => { /* The page keeps asking by itself. */ }) }, [token, setTrack])
  // A change is said once, on screen and to screen readers, however many times it is received.
  useEffect(() => { if (!track) return; if (before.current && before.current !== track.title) { say(track.title); navigator.vibrate?.(80) } before.current = track.title }, [track, say])
  // Read from the Totem's screen, so this phone does not have it yet. A notice finds it here.
  const found = track?.totem && track.code, since = track?.createdAt
  useEffect(() => { if (found && since && !loadKnown().some(k => k.token === token)) addKnown({ token, code: found, at: Date.parse(since) }) }, [found, since, token])
  const known = loadKnown()
  if (!token) return <><Top title="Meus pedidos" />{known.length ? <main><ul className="orders">{known.map(k => <li key={k.token}><button type="button" onClick={() => { go("/pedido#" + k.token); setToken(k.token) }}><b>{k.code}</b><span>{new Date(k.at).toLocaleDateString("pt-BR")} às {hour.format(k.at)}</span></button></li>)}</ul></main> : <Empty title="Nenhum pedido neste aparelho" />}</>
  if (!track) return <><Top title="Pedido" /><main className="center">{error ? error.code === "unknown" ? <><h2>Pedido não encontrado</h2><p>Confira o endereço ou fale com o restaurante.</p></> : <><h2>Sem conexão</h2><p>{error.message}</p><button type="button" className="button" onClick={retry}>Tentar de novo</button></> : <Loading>Buscando seu pedido…</Loading>}</main></>
  const done = track.steps.at(-1)?.done, over = ["rejected", "expired", "canceled"].includes(track.state)
  const cancel = async () => { setAsking(false); try { setTrack(await api<Track>("track/cancel", {}, { "x-order-token": token })); setProblem("") } catch (reason) { setProblem((reason as Error).message); retry() } }
  const again = () => { const { notes: found, added } = repeat(track.lines, new Map(track.lines.map(l => [l.productId, { name: l.name, cents: l.cents }]))); if (added && !found.length) go("/carrinho"); else setNotes(found) }
  return <><Top title={"Pedido " + track.code} /><main className="tracking">
    <section className="now" data-state={track.state} aria-live="polite"><h2>{track.title}</h2>{track.detail && <p>{track.detail}</p>}{track.number && !over && !track.totem && <p className="number">Número <b>{track.number}</b></p>}{track.cancelAsked && <p>Você pediu o cancelamento. O restaurante vai responder.</p>}</section>
    {error && <Notice tone="warn">Sem conexão. Mostrando o último andamento, das {at(track.updatedAt)}.</Notice>}
    {track.pix && <Suspense fallback={<Loading>Carregando o pagamento…</Loading>}><Pix pix={track.pix} code={track.code} token={token} update={setTrack} refresh={retry} /></Suspense>}
    {!over && <ol className="steps">{track.steps.map(s => <li key={s.key} data-done={s.done || undefined}><span>{s.label}</span>{s.at && <time dateTime={s.at}>{at(s.at)}</time>}<span className="hidden">{s.done ? "feito" : "ainda não"}</span></li>)}</ol>}
    {!over && !done && <Notices token={token} />}
    {track.state === "submitted" && track.deadline && <p className="hint">O restaurante tem até as {at(track.deadline)} para responder.</p>}
    {track.canRate && view.feedback && <Rate token={token} done={t => { setTrack(t); say("Obrigado pela avaliação") }} />}
    <Help track={track} />
    <section><h2>Resumo</h2><ul className="review">{track.lines.map((l, i) => <li key={i}><div className="line"><b>{l.quantity}× {l.name}</b><span className="dots" aria-hidden="true" /><span className="price">{money(l.cents)}</span></div>{l.about.map(t => <small key={t}>{t}</small>)}{l.notes && <small>“{l.notes}”</small>}</li>)}</ul>
      <dl className="totals">{track.offers.map((o, i) => <div key={i} className="off"><dt>{o.name}</dt><dd>− {money(o.cents)}</dd></div>)}{track.kind === "delivery" && <div><dt>Entrega</dt><dd>{track.feeCents ? money(track.feeCents) : "Grátis"}</dd></div>}<div className="total"><dt>Total</dt><dd>{money(track.totalCents)}</dd></div></dl>
      <p>{track.payment}{!over && ` · ${track.paid ? "pagamento confirmado" : track.pix?.said ? "em conferência" : "a pagar"}`}</p>{track.address && <p>Entrega em {track.address}</p>}{track.kind === "pickup" && !over && !track.totem && view.address && <p>Retire em {view.address}. {view.texts.pickup}</p>}</section>
    {notes.length > 0 && <Notice tone="warn" action={<button type="button" className="button" onClick={() => go("/carrinho")}>Ver carrinho</button>}>{notes.map(n => <p key={n}>{n}</p>)}</Notice>}
    {track.canRepeat && <div className="buttons"><button type="button" className="button primary" onClick={again}>Pedir de novo</button></div>}
    <Install />
    {problem && <Notice tone="bad">{problem}</Notice>}
    {track.canCancel && <section className="cancel">{asking ? <><p>{track.state === "submitted" ? "Cancelar este pedido?" : "O restaurante já confirmou. Quer pedir o cancelamento?"}</p><div className="buttons"><button type="button" className="button danger" onClick={() => void cancel()}>{track.state === "submitted" ? "Cancelar pedido" : "Pedir cancelamento"}</button><button type="button" className="button" onClick={() => setAsking(false)}>Manter</button></div></> : <button type="button" className="plain danger" onClick={() => setAsking(true)}>Cancelar pedido</button>}</section>}
    <p className="hint" role="status">{live ? "Atualiza sozinho" : over || done ? "" : "Procurando novidades…"}</p>
  </main></>
}
