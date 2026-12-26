import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { choiceLines } from "../../store/describe"
import { hasLayers, Picture } from "../../store/Drawn"
import Home, { KindSwitch, Row } from "../../store/Home"
import { emptyCart, type Cart, type KeptLine } from "../../store/keep"
import { outOfStock } from "../../store/menu"
import { Empty, Loading, Notice, Photo, Stepper, Top } from "../../store/parts"
import { Code } from "../../store/Pix"
import Product from "../../store/Product"
import { go, restart, useScroll, useStep } from "../../store/route"
import { lineCents, money, newId, serviceLabels, StoreContext, type Store } from "../../store/store"
import { ApiError, submitKioskOrder } from "../api"
import { noBenefits, type TotemQuote } from "../crm/model"
import { quoteLines } from "../crm/quoteBody"
import useQuote from "../crm/useQuote"
import type { NewRestaurantOrder } from "../domain"
import FullscreenButton from "../FullscreenButton"
import type { KioskProps } from "../Kiosk"
import { useLive } from "../live"
import { prepare } from "../recipes"
import type { StoreItem, StoreView } from "../store/model"
import { cleanName, type TotemPayInput, type TotemPayment, type TotemService } from "./model"
import Name from "./Name"
import Payment, { openPayment } from "./Payment"
import Recent from "./Recent"
import { useView } from "./useView"

type Kind = keyof typeof serviceLabels
const services: Record<Kind, TotemService> = { table: "Dine in", pickup: "Pickup" }
const big = "min-h-16! text-[1.2rem]!"
type Checked = KeptLine & { item?: StoreItem; /** Now, from the menu on screen. */ now: number | null; problem: string }

/** What the menu on screen says about a line chosen earlier. */
function checkLine(line: KeptLine, view: StoreView, kind: Kind): Checked {
  const item = view.items.find(i => i.id === line.productId && !i.inside), now = item ? lineCents(item, line.changes, view.items) : null
  const missing = () => { try { return prepare(item!, line.changes, true, view.items).missing.length > 0 } catch { return true } }
  return { ...line, item, now, problem: !item || now === null ? "Saiu do cardápio" : outOfStock(item) ? "Em falta hoje" : item.not?.includes(kind) ? "Só para comer aqui" : missing() ? "Escolha as opções de novo" : "" }
}

function Dialog({ title, children, close }: { title: string; children: ReactNode; close?: () => void }) {
  return <div className="fixed inset-0 z-10 grid overflow-auto bg-[#1b2230b3] p-4" role="alertdialog" aria-modal="true" aria-labelledby="totem-dialog" onClick={event => { if (event.target === event.currentTarget) close?.() }}>
    <div className="m-auto grid w-[min(100%,560px)] gap-4 rounded-[22px] bg-white p-[clamp(20px,5vw,40px)] text-center"><h1 id="totem-dialog" className="text-[clamp(1.6rem,4vw,2.2rem)]!">{title}</h1>{children}</div></div>
}

/** Where to eat, over the food of the house. */
function Welcome({ view, online, choose }: { view: StoreView; online: boolean; choose: (kind: Kind) => void }) {
  const [listing, setListing] = useState(false), close = useCallback(() => setListing(false), [])
  const fine = view.items.filter(i => !i.inside && !outOfStock(i)), drawn = fine.filter(i => i.pictures?.length || hasLayers(i))
  // One of each kind, starting with what the restaurant puts forward.
  const ranked = [...drawn.filter(i => i.featured), ...view.popular.flatMap(id => drawn.find(i => i.id === id) ?? []), ...drawn], stars = [...new Map(ranked.map(i => [i.category, ranked.find(o => o.category === i.category)!])).values()].slice(0, 3)
  return <main className="center first max-w-none! gap-6! p-4">
    <div className="identity justify-center pt-0!">{view.logo && <Photo picture={view.logo} sizes="72px" eager className="logo" />}<div><h1>{view.name}</h1></div></div>
    {stars.length > 0 && <div className="grid w-full max-w-[900px] grid-flow-col auto-cols-fr gap-3 [&_.photo]:h-[clamp(120px,30dvh,340px)]! [&_.photo]:w-full! [&_.photo]:rounded-[22px]! [&_.tile]:h-[clamp(120px,30dvh,340px)]! [&_.tile]:rounded-[22px]! [&_.tile]:px-3! [&_.tile]:pt-4!" aria-hidden="true">{stars.map(i => <Picture key={i.id} item={i} sizes="33vw" eager />)}</div>}
    <h2 className="mb-0! text-[clamp(2rem,6vw,3.4rem)]!">Onde vai comer?</h2>
    <div className="grid w-full max-w-[900px] grid-cols-[repeat(auto-fit,minmax(min(235px,100%),1fr))] gap-4">{(["table", "pickup"] as const).map(k => <button key={k} type="button" className="button primary min-h-[clamp(72px,14dvh,150px)]! text-[clamp(1.3rem,3vw,2rem)]!" disabled={!online || !fine.length} onClick={() => choose(k)}>{serviceLabels[k]}</button>)}</div>
    {(!online || !fine.length) && <p role="status">{online ? "Cardápio indisponível. Procure o caixa." : "Aguardando conexão com o restaurante…"}</p>}
    <button type="button" className="button min-h-14! px-6!" disabled={!online} onClick={() => setListing(true)}>Últimos pedidos</button>
    <div className="flex flex-wrap items-center justify-center gap-3"><small className="text-[#55606e]">Autoatendimento · Protótipo local</small><FullscreenButton enterOnly /></div>
    {listing && <Dialog title="Últimos pedidos" close={close}><Recent close={close} /></Dialog>}
  </main>
}

type Done = { number: string | null; cents: number; paid: boolean; name: string; /** Page that follows it on the customer's phone. */ follow: string | null; /** Paid and not made: the money goes back. */ returned?: string }
function Receipt({ done, close }: { done: Done; close: () => void }) {
  const failed = done.returned !== undefined
  useEffect(() => { const timer = setTimeout(close, failed ? 60_000 : 45_000); return () => clearTimeout(timer) }, [close, failed])
  return <main className="center first gap-6! p-4">
    {failed ? <><h1 role="alert" className="text-[clamp(1.7rem,5vw,2.6rem)]!">Não foi possível fazer o pedido</h1>{done.returned && <p>{done.returned}</p>}<p className="text-[1.2rem]">{money(done.cents)} serão devolvidos pelo Mercado Pago.</p></>
      : <><h1 role="status" className="text-[clamp(2rem,6vw,3.4rem)]!">{done.name ? done.name + ", seu pedido é o" : "Pedido"} <strong className="block text-[2em] text-[#17613f]">#{done.number}</strong></h1>
        <p className="text-[clamp(1.2rem,3vw,1.6rem)]">{done.paid ? <><b>Pago</b> · {money(done.cents)}</> : <>Informe o número no caixa e pague <b>{money(done.cents)}</b>.</>}</p>
        {done.follow && <div className="grid justify-items-center gap-2"><div className="w-[min(56vw,30dvh,240px)]"><Code text={done.follow} label="QR code para acompanhar o pedido" /></div><p className="text-[1.1rem]">Acompanhe pelo celular</p></div>}</>}
    <button type="button" autoFocus className={"button primary " + big} onClick={close}>{failed ? "Voltar ao início" : "Já anotei o número"}</button>
  </main>
}

type Phase = { at: "welcome" } | { at: "menu" } | { at: "paying"; id: string; input?: TotemPayInput } | { at: "done"; done: Done }
export default function Totem({ menu, offers }: KioskProps) {
  const { online } = useLive(), [visit, setVisit] = useState(0), view = useView([menu.version, menu.stockVersion, offers, visit].join(), online)
  const [phase, setPhase] = useState<Phase>(() => { const id = openPayment(); return id ? { at: "paying", id } : { at: "welcome" } })
  const [cart, setCart] = useState<Cart>(emptyCart), [error, setError] = useState(""), [saving, setSaving] = useState(false), [retry, setRetry] = useState(false), [prompt, setPrompt] = useState<"cancel" | "idle" | null>(null), [name, setName] = useState(""), [now, setNow] = useState(Date.now), [toast, setToast] = useState<{ text: string; undo?: () => void }>()
  const pending = useRef<NewRestaurantOrder | null>(null), busy = useRef(false), toasting = useRef(0), step = useStep(), path = step.path
  useScroll(step.key)
  const kind: Kind = cart.kind === "pickup" ? "pickup" : "table"

  const clear = useCallback(() => { setCart(emptyCart); setName(""); setError(""); setRetry(false); setPrompt(null); setToast(undefined); pending.current = null; restart(); setVisit(n => n + 1) }, [])
  const leave = useCallback(() => { clear(); setPhase({ at: "welcome" }) }, [clear])
  const finish = useCallback((done: Done) => { clear(); setPhase({ at: "done", done }) }, [clear])
  const change = useCallback((next: Partial<Cart> | ((cart: Cart) => Partial<Cart>)) => { setError(""); setCart(c => ({ ...c, ...(typeof next === "function" ? next(c) : next) })) }, [])
  const say = useCallback((text: string, undo?: () => void) => { clearTimeout(toasting.current); setToast({ text, undo }); toasting.current = window.setTimeout(() => setToast(undefined), undo ? 8_000 : 3_500) }, [])

  // Whoever walked away leaves the Totem to the next one. Someone with a phone in hand is not asked: the code has its own time.
  const idle = phase.at === "menu" && !saving && !retry
  useEffect(() => {
    if (!idle) return
    if (prompt) { const timer = setTimeout(leave, 15_000); return () => clearTimeout(timer) }
    let timer = 0
    const reset = () => { clearTimeout(timer); timer = window.setTimeout(() => setPrompt("idle"), 75_000) }, kinds = ["pointerdown", "keydown", "wheel"] as const
    reset(); for (const type of kinds) addEventListener(type, reset, { passive: true })
    return () => { clearTimeout(timer); for (const type of kinds) removeEventListener(type, reset) }
  }, [idle, prompt, leave])
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(timer) }, [])

  const lines = useMemo(() => view ? cart.lines.map(l => checkLine(l, view, kind)) : [], [cart.lines, view, kind])
  const bad = lines.some(l => l.problem), moved = lines.filter(l => !l.problem && l.now !== l.cents), ready = lines.length > 0 && !bad && !moved.length
  const priced = useQuote<TotemQuote>(offers && ready && view ? { orderType: services[kind], lines: quoteLines(cart.lines) } : null, online, "/api/crm/totem?v=" + view?.menuVersion)
  // Only a discount the customer is seeing is asked for. Without an answer the menu's price stands.
  const deal = priced.pending ? undefined : priced.quote, full = lines.reduce((sum, l) => sum + (l.now ?? l.cents) * l.quantity, 0), cents = deal?.totalCents ?? full

  const paidOut = useCallback((p: TotemPayment) => finish({ number: p.number, cents: p.cents, paid: true, name: cleanName(name), follow: p.follow, ...(p.state === "returned" ? { returned: p.message } : {}) }), [finish, name])
  const empty = !cart.lines.length, again = priced.again
  const goBack = useCallback((reason: string) => { if (empty) return leave(); again(); setError(reason); setPhase({ at: "menu" }) }, [empty, leave, again])

  if (phase.at === "paying") return <Page view={view}><Payment key={phase.id} id={phase.id} input={phase.input} done={paidOut} back={goBack} /></Page>
  if (phase.at === "done") return <Page view={view}><Receipt done={phase.done} close={leave} /></Page>
  if (!view) return <main className="center first"><Loading>Abrindo o cardápio…</Loading></main>

  const ahead = view.methods[kind] ?? [], blocked = !online || !ready || priced.pending || saving
  const payOnline = (card: boolean) => {
    if (blocked) return
    const id = newId()
    setError(""); setPhase({ at: "paying", id, input: { id, orderType: services[kind], card, name: cleanName(name), menuVersion: view.menuVersion, expectedCents: cents, lines: cart.lines.map(({ id: line, productId, quantity, changes, notes }) => ({ id: line, productId, quantity, changes, notes })) } })
  }
  const payAtCounter = async (called = cleanName(name)) => {
    if (busy.current || (!pending.current && blocked)) return
    // Kept until there is an answer, so trying again never makes a second order.
    pending.current ??= { id: newId(), source: "Kiosk", customer: called || "Totem", status: "new", orderType: services[kind], createdAt: new Date().toISOString(), promisedAt: new Date(Date.now() + 1_200_000).toISOString(),
      total: cents / 100, menuVersion: view.menuVersion, ...(deal ? { benefits: { ...noBenefits, expectedCents: deal.totalCents } } : {}),
      lines: cart.lines.map(({ id, productId, name, quantity, changes, notes }) => ({ id, productId, name, quantity, changes, ...(notes ? { notes } : {}), stations: ["Packing"] })) }
    busy.current = true; setSaving(true); setError("")
    try { const { number, total, follow } = await submitKioskOrder(pending.current); finish({ number, cents: Math.round(total * 100), paid: false, name: called, follow }) } catch (reason) {
      if (reason instanceof ApiError && reason.status < 500) { pending.current = null; setRetry(false); priced.again(); setError(reason.message) } else setRetry(true)
    } finally { busy.current = false; setSaving(false) }
  }

  const same = (a: KeptLine, b: KeptLine) => a.productId === b.productId && a.notes === b.notes && a.cents === b.cents && JSON.stringify(Object.entries(a.changes).sort()) === JSON.stringify(Object.entries(b.changes).sort())
  const store: Store = { view, kept: false, now, cart, kind, change, say, account: null, setAccount: () => {}, table: null, setTable: () => {}, liked: [], like: () => {}, reload: async () => {},
    totem: { leave: () => empty ? leave() : setPrompt("cancel") },
    add: line => change(c => { const twin = c.lines.find(l => same(l, line) && l.quantity + line.quantity <= 99); return { lines: twin ? c.lines.map(l => l === twin ? { ...l, quantity: l.quantity + line.quantity } : l) : [...c.lines, line].slice(0, 60) } }) }
  if (phase.at === "welcome") return <StoreContext value={store}><Page view={view}><Welcome view={view} online={online} choose={k => { change({ kind: k }); setPhase({ at: "menu" }) }} /></Page></StoreContext>

  const at = (pattern: RegExp) => pattern.exec(path)?.[1], editing = cart.lines.find(l => l.id === at(/^\/carrinho\/([\w-]+)$/)), product = at(/^\/p\/([\w-]+)$/), units = cart.lines.reduce((n, l) => n + l.quantity, 0), home = !editing && !product && !path.startsWith("/carrinho") && path !== "/pagar" && path !== "/nome"
  const totals = <dl className="totals">{deal && deal.items.length > 0 && <><div><dt>Itens</dt><dd>{money(full)}</dd></div>{deal.items.map((d, i) => <div key={i} className="off"><dt>{d.name}</dt><dd>− {money(d.cents)}</dd></div>)}</>}<div className="total"><dt>Total</dt><dd>{money(cents)}</dd></div></dl>
  const problems = <>{!online && <Notice tone="bad">Sem conexão. Aguarde para confirmar.</Notice>}{error && <Notice tone="bad">{error}</Notice>}</>
  const remove = (line: KeptLine) => { const index = cart.lines.indexOf(line); change({ lines: cart.lines.filter(l => l !== line) }); say(line.name + " saiu do pedido", () => change(c => ({ lines: c.lines.some(l => l.id === line.id) ? c.lines : c.lines.toSpliced(index, 0, line) }))) }
  const suggested = [...new Set(cart.lines.flatMap(l => view.items.find(i => i.id === l.productId)?.suggest ?? []))].filter(id => !cart.lines.some(l => l.productId === id)).flatMap(id => view.items.find(i => i.id === id && !outOfStock(i)) ?? []).slice(0, 3)

  const order = empty ? <><Top title="Seu pedido" /><Empty title="Seu pedido está vazio" /></> : <><Top title="Seu pedido" /><main>
    <KindSwitch />{problems}
    {moved.length > 0 && <Notice tone="warn" action={<button type="button" className="button" onClick={() => change(c => ({ lines: c.lines.map(l => { const fresh = moved.find(m => m.id === l.id); return fresh ? { ...l, cents: fresh.now! } : l }) }))}>Entendi</button>}>{moved.map(l => <p key={l.id}>{l.name}: o preço mudou de {money(l.cents)} para {money(l.now!)}.</p>)}</Notice>}
    <ul className="lines">{lines.map((line, i) => <li key={line.id}>{line.item && <span className="thumb" aria-hidden="true"><Picture item={line.item} sizes="72px" changes={line.item.drawing && (!line.item.pictures?.length || Object.keys(line.changes).length) ? line.changes : undefined} /></span>}<div className="what">
      <div className="line"><h3>{line.name}</h3><span className="dots" aria-hidden="true" /><span className="price">{money((line.now ?? line.cents) * line.quantity)}</span></div>
      {choiceLines(line.changes, view.items, line.productId).map(t => <small key={t}>{t}</small>)}{line.notes && <small>Obs. {line.notes}</small>}
      {line.problem && <p role="alert" className="bad">{line.problem}</p>}
      <div className="tools"><Stepper name={line.name} value={line.quantity} change={quantity => change(c => ({ lines: c.lines.map(l => l.id === line.id ? { ...l, quantity } : l) }))} />
        {line.item && line.now !== null && <button type="button" className="plain" aria-label={"Alterar " + line.name} onClick={() => go("/carrinho/" + line.id)}>Alterar</button>}<button type="button" className="plain danger" aria-label={"Retirar " + line.name} onClick={() => remove(cart.lines[i])}>Retirar</button></div></div></li>)}</ul>
    {suggested.length > 0 && <section><h2>Falta alguma coisa?</h2>{suggested.map(i => <Row key={i.id} item={i} />)}</section>}
    {totals}</main>
    <footer className="action"><button type="button" className={"button primary " + big} disabled={blocked} onClick={() => go("/nome")}>{bad ? "Ajuste os itens marcados" : moved.length ? "Confira as mudanças" : "Continuar"} · {money(cents)}</button></footer></>

  const outdated = !ready && <Notice tone="warn" action={<button type="button" className="button" onClick={() => go("/carrinho", true)}>Ver o pedido</button>}>O cardápio mudou. Confira o pedido.</Notice>
  const byCode = ahead.length > 0 && cents > 0
  const naming = <><Top title="Seu nome" fallback="/carrinho" /><main>{problems}{outdated}
    <Name value={name} change={setName} blocked={blocked} label={byCode ? "Continuar" : saving ? "Enviando…" : "Confirmar e pagar no caixa"} next={called => { if (byCode) go("/pagar"); else void payAtCounter(called) }} /></main></>
  const payment = <><Top title="Pagamento" fallback="/carrinho" /><main>{problems}{outdated}
    {totals}
    <h2 className="mt-8!">Como quer pagar?</h2>
    <div className="grid gap-4">
      {ahead.map(m => <button key={m.card ? "card" : "pix"} type="button" className="button primary min-h-24! text-[1.4rem]!" disabled={blocked} onClick={() => payOnline(!!m.card)}>{m.card ? "Cartão pelo celular" : "Pix"} · QR code</button>)}
      <button type="button" className="button min-h-24! text-[1.4rem]!" disabled={blocked} onClick={() => void payAtCounter()}>{saving ? "Enviando…" : "Pagar no caixa"}</button>
    </div></main></>

  const blocking = !!prompt || retry
  return <StoreContext value={store}><Page view={view} inert={blocking || saving}>
      {editing ? <Product key={editing.id} id={editing.productId} editing={editing} /> : product ? <Product key={product} id={product} /> : path === "/nome" && !empty ? naming : path === "/pagar" && !empty ? payment : !home ? order : <Home key="home" />}
      {home && units > 0 && <footer className="action"><button type="button" className={"button primary cartbar " + big} onClick={() => go("/carrinho")}><span>{units} {units === 1 ? "item" : "itens"}</span><b>Ver pedido</b><span>{money(cents)}</span></button></footer>}
      <div className="toast" role="status" aria-live="polite" data-on={!!toast || undefined}>{toast && <><span>{toast.text}</span>{toast.undo && <button type="button" onClick={() => { toast.undo?.(); setToast(undefined) }}>Desfazer</button>}</>}</div>
    </Page><div style={brand(view)}>
    {retry ? <Dialog title="Confirmação pendente"><p>Repita a confirmação do mesmo pedido ou peça ajuda no caixa antes de fazer outro.</p>
      <button type="button" autoFocus className={"button primary " + big} disabled={!online || saving} onClick={() => void payAtCounter()}>{saving ? "Confirmando…" : "Tentar novamente"}</button><button type="button" className={"button " + big} disabled={saving} onClick={leave}>Voltar ao início</button></Dialog>
      : prompt && <Dialog title={prompt === "idle" ? "Ainda está aí?" : "Cancelar pedido?"} close={() => setPrompt(null)}><p>Em 15 segundos, a tela volta ao início e limpa suas escolhas.</p>
        <button type="button" autoFocus className={"button primary " + big} onClick={() => setPrompt(null)}>Continuar pedido</button><button type="button" className={"button " + big} onClick={leave}>Limpar e sair</button></Dialog>}
  </div></StoreContext>
}
const brand = (view: StoreView) => ({ "--brand": view.color }) as CSSProperties
const Page = ({ view, inert, children }: { view?: StoreView; inert?: boolean; children: ReactNode }) => <div className="app" inert={inert} style={view && brand(view)}>{children}</div>
