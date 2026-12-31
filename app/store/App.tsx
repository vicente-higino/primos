import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import type { StoreAccountView, StoreView } from "../src/store/model.ts"
import { api, ApiError, loadMenu, noteCampaign, preview, previewPictures, tally } from "./api.ts"
import CartPage from "./Cart.tsx"
import Home from "./Home.tsx"
import { loadCart, loadLiked, loadTable, saveCart, saveLiked, tokenOf, type Cart, type KeptLine } from "./keep.ts"
import { ended, linked, nameOf } from "./linked.ts"
import { Link, Loading } from "./parts.tsx"
import { go, useScroll, useStep } from "./route.ts"
import { defaultKind, money, shouldBeOpen, StoreContext, type Store } from "./store.ts"
import { whatsLink } from "./whatsapp.ts"
import Product from "./Product.tsx"
import "./install.ts"

// Read by few of the visitors, so they come only when opened.
const Checkout = lazy(() => import("./Checkout.tsx")), TrackPage = lazy(() => import("./Track.tsx")), Account = lazy(() => import("./Account.tsx"))
const About = lazy(() => import("./Pages.tsx").then(m => ({ default: m.About }))), TablePage = lazy(() => import("./Pages.tsx").then(m => ({ default: m.TablePage })))

/** "das 18:40", or the day when it is not from today. */
const seenAt = (at: string) => { const date = new Date(at); return date.toDateString() === new Date().toDateString() ? "das " + date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "de " + date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) }

/** During opening hours this is a fault, and the customer gets another way to order. Outside them, only the age of the menu matters. */
function Offline({ view, now }: { view: StoreView; now: number }) {
  const fault = shouldBeOpen(view, now)
  return <div className="offline" role="status"><p>{fault && <><b>Sem conexão com o restaurante.</b> Não estamos recebendo pedidos por aqui. </>}Cardápio {seenAt(view.at)}: preços e disponibilidade podem ter mudado.</p>
    {fault && (view.phone || view.whatsapp) && <div className="buttons">{view.phone && <a className="button" href={"tel:" + view.phone.replace(/[^\d+]/g, "")}>Ligar {view.phone}</a>}{view.whatsapp && <a className="button" href={whatsLink(view.whatsapp)} target="_blank" rel="noreferrer">WhatsApp</a>}</div>}</div>
}

export default function App() {
  const [view, setView] = useState<StoreView>(), [kept, setKept] = useState(false), [problem, setProblem] = useState<ApiError>(), [cart, setCart] = useState(loadCart), [account, setAccount] = useState<StoreAccountView | null>(), [table, setTable] = useState(loadTable), [liked, setLiked] = useState(loadLiked), [now, setNow] = useState(Date.now), [toast, setToast] = useState<{ text: string; undo?: () => void }>()
  const step = useStep(), { pathname: path, searchParams } = useMemo(() => new URL(step.path, "http://x"), [step.path])
  useScroll(step.key)
  const reload = useCallback(async () => { if (preview) return; try { const { view: next, kept: old } = await loadMenu(); setView(before => before && JSON.stringify({ ...before, at: "" }) === JSON.stringify({ ...next, at: "" }) ? before : next); setKept(old); setProblem(undefined) } catch (error) { setProblem(error as ApiError); setKept(true) } }, [])
  useEffect(() => {
    if (preview) {
      const receive = (event: MessageEvent) => { if (event.origin !== location.origin || event.data?.type !== "primos-previa") return; previewPictures.clear(); for (const [id, url] of Object.entries(event.data.pictures as Record<string, string>)) previewPictures.set(id, url); setView({ ...event.data.view }); setAccount(null) }
      addEventListener("message", receive); parent.postMessage({ type: "primos-previa-pronta" }, location.origin)
      return () => removeEventListener("message", receive)
    }
    if (!linked) noteCampaign()
    tally("visit", "", true); void reload()
    // Whoever is signed in here may be somebody else than the customer of the chat.
    if (linked) setAccount(null); else void api<StoreAccountView | null>("account").then(setAccount, () => setAccount(null))
    if ("serviceWorker" in navigator && isSecureContext) void navigator.serviceWorker.register("/sw.js").catch(() => {})
    // A notice was tapped with the store already open.
    const noticed = (event: MessageEvent) => { if (event.data?.type !== "loja-aviso") return; const token = tokenOf(String(event.data.code)); if (location.pathname !== "/pedido" || location.hash !== "#" + token) go("/pedido" + (token && "#" + token)) }
    navigator.serviceWorker?.addEventListener("message", noticed)
    // While someone is looking, news of prices, pauses and stock arrives within a minute.
    const timer = setInterval(() => { setNow(Date.now()); if (document.visibilityState === "visible") void reload() }, 45_000), seen = () => { if (document.visibilityState === "visible") { setNow(Date.now()); void reload() } }
    document.addEventListener("visibilitychange", seen); addEventListener("online", seen)
    return () => { navigator.serviceWorker?.removeEventListener("message", noticed); clearInterval(timer); document.removeEventListener("visibilitychange", seen); removeEventListener("online", seen) }
  }, [reload])
  useEffect(() => { if (!preview && !ended()) saveCart(cart) }, [cart]); useEffect(() => { if (!preview) saveLiked(liked) }, [liked])
  // Another tab changed the cart: show the same one here, so neither overwrites the other.
  useEffect(() => { const other = (e: StorageEvent) => { if (e.key === nameOf("loja-carrinho")) setCart(loadCart()) }; addEventListener("storage", other); return () => removeEventListener("storage", other) }, [])
  const timer = useRef(0), say = useCallback((text: string, undo?: () => void) => { clearTimeout(timer.current); setToast({ text, undo }); timer.current = window.setTimeout(() => setToast(undefined), undo ? 8_000 : 3_500) }, [])
  // Another person in this browser never inherits balances asked for by the first.
  const who = account?.name
  useEffect(() => { if (account === null) setCart(c => c.rewards.length || c.cashback ? { ...c, rewards: [], cashback: 0 } : c) }, [account, who])
  if (!view) return <main className="center first">{problem ? <><h1>{problem.code === "unpublished" ? "A loja ainda não abriu" : "Não foi possível confirmar a disponibilidade da loja"}</h1><p>{problem.code === "unpublished" ? "Volte em breve." : "Confira sua conexão ou tente em alguns minutos."}</p><button type="button" className="button" onClick={() => void reload()}>Tentar de novo</button></> : <Loading>Abrindo o cardápio…</Loading>}</main>
  const change = (next: Partial<Cart> | ((cart: Cart) => Partial<Cart>)) => setCart(c => ({ ...c, ...(typeof next === "function" ? next(c) : next) }))
  const kind = table && view.kinds.table ? "table" as const : cart.kind && cart.kind !== "table" && view.kinds[cart.kind] ? cart.kind : defaultKind(view, null)
  const same = (a: KeptLine, b: KeptLine) => a.productId === b.productId && a.notes === b.notes && !!a.noted === !!b.noted && a.cents === b.cents && JSON.stringify(Object.entries(a.changes).sort()) === JSON.stringify(Object.entries(b.changes).sort())
  const store: Store = { view, kept, now, cart, kind, change, account, setAccount, table, setTable, liked, reload, say,
    add: line => change(c => { const twin = c.lines.find(l => same(l, line) && l.quantity + line.quantity <= 99); return { lines: twin ? c.lines.map(l => l === twin ? { ...l, quantity: l.quantity + line.quantity } : l) : [...c.lines, line].slice(0, 60) } }),
    like: id => setLiked(list => list.includes(id) ? list.filter(x => x !== id) : [id, ...list].slice(0, 60)) }
  const units = cart.lines.reduce((n, l) => n + l.quantity, 0), at = (pattern: RegExp) => pattern.exec(path)?.[1], editing = cart.lines.find(l => l.id === at(/^\/carrinho\/([\w-]+)$/)), product = at(/^\/p\/([\w-]+)$/), saved = account?.favorites.find(f => f.id === searchParams.get("salva"))
  const home = path === "/" || path.startsWith("/c/"), wanted = searchParams.get("tipo")
  const page = editing ? <Product key={editing.id} id={editing.productId} editing={editing} /> : product ? <Product key={product + (saved?.id ?? "")} id={product} saved={saved} /> : path.startsWith("/carrinho") ? <CartPage /> : path === "/finalizar" ? <Checkout /> : path === "/pedido" ? <TrackPage key={step.key} /> : path === "/conta" && !linked ? <Account /> : path.startsWith("/sobre") ? <About section={at(/^\/sobre\/(\w+)$/)} /> : path.startsWith("/mesa/") && !linked ? <TablePage code={path.slice(6)} /> : home ? <Home key="home" category={at(/^\/c\/([\w-]+)$/)} /> : <main className="center"><h1>Página não encontrada</h1><button type="button" className="button" onClick={() => go("/", true)}>Ver o cardápio</button></main>
  return <StoreContext value={store}><div className="app" style={{ "--brand": view.color } as CSSProperties}>
    {(wanted === "entrega" || wanted === "retirada") && <Wanted kind={wanted === "entrega" ? "delivery" : "pickup"} />}
    {kept && home && <Offline view={view} now={now} />}
    <Suspense fallback={<main className="center"><Loading>Abrindo a página…</Loading></main>}>{page}</Suspense>
    {home && table && <Link to={"/mesa/" + table.table} className="tablebar">Mesa {table.table} · chamar atendente ou pedir a conta</Link>}
    {home && units > 0 && <footer className="action"><button type="button" className="button primary cartbar" onClick={() => go("/carrinho")}><span>{units} {units === 1 ? "item" : "itens"}</span><b>Ver carrinho</b><span>{money(cart.lines.reduce((n, l) => n + l.cents * l.quantity, 0))}</span></button></footer>}
    <div className="toast" role="status" aria-live="polite" data-on={!!toast || undefined}>{toast && <><span>{toast.text}</span>{toast.undo && <button type="button" onClick={() => { toast.undo?.(); setToast(undefined) }}>Desfazer</button>}</>}</div>
  </div></StoreContext>
  function Wanted({ kind: wish }: { kind: "delivery" | "pickup" }) { useEffect(() => { if (view?.kinds[wish]) change({ kind: wish }); go(path, true) }, [wish]); return null }
}
