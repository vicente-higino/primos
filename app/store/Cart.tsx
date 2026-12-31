import { useEffect, useState, type ReactNode } from "react"
import { choiceLines } from "./describe.ts"
import type { Check, CheckInput } from "../src/store/model.ts"
import type { ApiError } from "./api.ts"
import { tally } from "./api.ts"
import { Picture } from "./Drawn.tsx"
import { KindSwitch, Row } from "./Home.tsx"
import { outOfStock } from "./menu.ts"
import type { KeptLine } from "./keep.ts"
import { linked } from "./linked.ts"
import { Empty, Link, Notice, Stepper, Top } from "./parts.tsx"
import { go } from "./route.ts"
import { lineCents, money, newId, statusText, useStore } from "./store.ts"
import { useCheck } from "./useCheck.ts"
import { Sending, Sent, useReturn, Which } from "./WhatsappReturn.tsx"

export const stripped = (lines: KeptLine[]) => lines.map(({ id, productId, quantity, changes, notes }) => ({ id, productId, quantity, changes, notes }))
/** Prices that differ from what the customer last saw, and ingredients that ran out since. Nothing goes on until they agree. */
export function changesIn(lines: KeptLine[], check: Check | undefined) {
  if (!check) return []
  return lines.flatMap(l => { const now = check.lines.find(c => c.id === l.id); if (!now || check.problems.some(p => p.line === l.id)) return []
    return [...(now.unitCents !== l.cents ? [`${l.name}: o preço mudou de ${money(l.cents)} para ${money(now.unitCents)}.`] : []), ...(now.without.length ? [`${l.name}: hoje vai sem ${now.without.join(", ").toLowerCase()}, que está em falta.`] : [])] })
}
export const agree = (lines: KeptLine[], check: Check) => lines.map(l => { const now = check.lines.find(c => c.id === l.id); return now && !check.problems.some(p => p.line === l.id) ? { ...l, cents: now.unitCents, changes: now.changes } : l })

export function Totals({ check, kind }: { check: Check; kind: string }) {
  return <dl className="totals"><div><dt>Itens</dt><dd>{money(check.itemsCents)}</dd></div>
    {check.offers.map((o, i) => <div key={i} className="off"><dt>{o.name}{o.code && ` (${o.code})`}</dt><dd>− {money(o.cents)}</dd></div>)}
    {check.cashbackCents > 0 && <div className="off"><dt>Cashback</dt><dd>− {money(check.cashbackCents)}</dd></div>}
    {kind === "delivery" && <div><dt>Entrega{check.area?.name && " · " + check.area.name}</dt><dd>{check.area ? check.feeCents ? money(check.feeCents) : "Grátis" : check.freeDeliveryCents === 0 ? "Grátis" : "Pelo endereço"}</dd></div>}
    <div className="total"><dt>{kind === "delivery" && !check.area && check.freeDeliveryCents !== 0 ? "Total sem a entrega" : "Total"}</dt><dd>{money(check.totalCents)}</dd></div></dl>
}

/** Shown once the minimum order is met, so the cart asks for one thing at a time. */
export function FreeDelivery({ check }: { check: Check }) {
  const missing = check.freeDeliveryCents
  if (missing === null || check.minimumCents > check.itemsCents || (!missing && check.area)) return null
  return <div className="minimum" role="status">{missing > 0 && <progress max={check.itemsCents + missing} value={check.itemsCents} aria-label="Entrega grátis" />}<small>{missing ? `Faltam ${money(missing)} para a entrega grátis.` : "Entrega grátis neste pedido."}</small></div>
}

export function Coupons({ check, error }: { check: Check | undefined; error?: ApiError }) {
  const { cart, change } = useStore(), [code, setCode] = useState(""), [open, setOpen] = useState(cart.codes.length > 0)
  const problem = check?.problems.find(p => p.code === "benefit"), apply = () => { const clean = code.trim().toUpperCase().replace(/[\s-]/g, ""); if (clean && !cart.codes.includes(clean)) change({ codes: [...cart.codes, clean].slice(-4) }); setCode("") }
  return <details className="coupons" open={open} onToggle={e => setOpen(e.currentTarget.open)}><summary>Cupom de desconto</summary>
    {cart.codes.map(c => { const refused = check?.refused.find(r => r.code === c); return <p key={c} className="code"><span><b>{c}</b> {refused ? refused.reason : check?.offers.some(o => o.code === c) ? "aplicado" : ""}</span><button type="button" className="plain" onClick={() => change({ codes: cart.codes.filter(x => x !== c) })}>Retirar</button></p> })}
    {problem && <p role="alert" className="bad">{problem.text}</p>}{error?.code === "slow" && <p role="alert" className="bad">{error.message}</p>}
    {linked && <p className="hint">O cupom vale para finalizar aqui na loja.</p>}
    <form className="inline" onSubmit={e => { e.preventDefault(); apply() }}><label className="field"><span>Código</span><input value={code} onChange={e => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" maxLength={32} /></label><button className="button" disabled={!code.trim()}>Aplicar</button></form></details>
}
/** Balances of a linked account. Shown only to its owner, signed in. */
export function Benefits({ check }: { check: Check }) {
  const { cart, change } = useStore(), b = check.benefits
  if (!b || (!b.rewards.length && !b.cashbackCents && !b.coupons.length)) return null
  const chosen = (r: { offerId: number; grantId?: number }) => cart.rewards.some(x => x.offerId === r.offerId && x.grantId === r.grantId)
  return <section className="benefits"><h2>Seus benefícios</h2>{b.points > 0 && <p>{b.points} {b.term ?? "pontos"}</p>}
    {b.rewards.map(r => <p key={r.offerId + ":" + r.grantId} className="code"><span><b>{r.name}</b> {r.missing ? `faltam ${r.missing}` : r.points ? `${r.points} ${b.term ?? "pontos"}` : ""}</span><button type="button" className="plain" disabled={!!r.missing && !chosen(r)} onClick={() => change({ rewards: chosen(r) ? cart.rewards.filter(x => !(x.offerId === r.offerId && x.grantId === r.grantId)) : [...cart.rewards, { offerId: r.offerId, ...(r.grantId ? { grantId: r.grantId } : {}) }] })}>{chosen(r) ? "Não usar" : "Usar"}</button></p>)}
    {b.coupons.filter(c => !cart.codes.includes(c.code)).map(c => <p key={c.code} className="code"><span><b>{c.name}</b> {c.code}</span><button type="button" className="plain" onClick={() => change({ codes: [...cart.codes, c.code].slice(-4) })}>Usar</button></p>)}
    {b.cashbackCents > 0 && <p className="code"><span><b>Cashback</b> {money(b.cashbackCents)}</span><button type="button" className="plain" onClick={() => change({ cashback: cart.cashback ? 0 : b.cashbackCents })}>{cart.cashback ? "Não usar" : "Usar"}</button></p>}
  </section>
}

/** Why nothing goes on from here, and what happens to the cart meanwhile. */
export function Kept() {
  const { view, now } = useStore(), { text, detail } = statusText(view, now, true)
  return <Notice tone="warn"><b>{text}.</b> {detail} Seu carrinho está guardado neste aparelho.</Notice>
}
export default function CartPage() { return linked ? <LinkedCart /> : <CartView /> }
/** Two ways to finish an order that started in WhatsApp, both in sight. */
function LinkedCart() {
  const { cart } = useStore(), { phase, error, closed, send, stay } = useReturn(cart.lines)
  if (phase.at === "sending") return <Sending />
  if (phase.at === "sent") return <Sent />
  if (phase.at === "asking") return <Which both={phase.both} send={keep => void send(keep)} stay={stay} />
  return <CartView back={{ closed, send: () => void send(), notice: <>
    {error && <Notice tone="bad" action={["offline", "unavailable", "slow"].includes(error.code) ? <button type="button" className="plain" onClick={() => void send()}>Tentar de novo</button> : undefined}>{error.message}{error.status === 0 && " Seus itens continuam aqui."}</Notice>}
    {closed !== null && <Notice>Pelo WhatsApp, os pedidos estão fechados agora{closed && `. Abrem ${closed}`}. Você ainda pode finalizar aqui.</Notice>}</> }} />
}
function CartView({ back }: { back?: { closed: string | null; send: () => void; notice: ReactNode } }) {
  const { view, cart, kind, change, say, table, kept } = useStore(), [refresh, setRefresh] = useState(0), [hide, setHide] = useState(false)
  const input: CheckInput | null = kind ? { kind, lines: stripped(cart.lines), codes: cart.codes, rewards: cart.rewards, cashback: cart.cashback, point: null, method: null, slot: null, ...(table ? { visit: table.visit } : {}) } : null
  const { check, error } = useCheck(input, refresh), notes = changesIn(cart.lines, check)
  useEffect(() => { const again = () => { if (document.visibilityState === "visible") setRefresh(n => n + 1) }; document.addEventListener("visibilitychange", again); return () => document.removeEventListener("visibilitychange", again) }, [])
  if (!cart.lines.length) return <><Top title="Carrinho" /><Empty title="Seu carrinho está vazio" /></>
  const local = cart.lines.reduce((sum, l) => { const item = view.items.find(i => i.id === l.productId); return sum + (item ? lineCents(item, l.changes, view.items) ?? l.cents : l.cents) * l.quantity }, 0), subtotal = check?.itemsCents ?? local
  const problems = check?.problems.filter(p => !["area", "method", "benefit"].includes(p.code) && !p.line && !(p.code === "store" && check.slots.some(s => !s.full))) ?? [], bad = cart.lines.filter(l => check?.problems.some(p => p.line === l.id)), minimum = check?.minimumCents ?? view.minimumCents
  const remove = (line: KeptLine) => { const at = cart.lines.indexOf(line); change({ lines: cart.lines.filter(l => l !== line) }); tally("remove", line.productId); say(line.name + " saiu do carrinho", () => change(now => ({ lines: now.lines.some(l => l.id === line.id) ? now.lines : now.lines.toSpliced(at, 0, line) }))) }
  const suggestions = hide || !view.items.some(i => i.suggest?.length) ? [] : [...new Set(cart.lines.flatMap(l => view.items.find(i => i.id === l.productId)?.suggest ?? []))].filter(id => !cart.lines.some(l => l.productId === id)).flatMap(id => view.items.find(i => i.id === id && !outOfStock(i)) ?? []).slice(0, 3)
  return <><Top title="Carrinho" /><main>
    <KindSwitch />
    {kept && <Kept />}{back?.notice}
    {error && error.code !== "slow" && <Notice tone="bad" action={<button type="button" className="plain" onClick={() => setRefresh(refresh + 1)}>Tentar de novo</button>}>{error.message}</Notice>}
    {notes.length > 0 && check && <Notice tone="warn" action={<button type="button" className="button" onClick={() => change({ lines: agree(cart.lines, check) })}>Entendi</button>}>{notes.map(n => <p key={n}>{n}</p>)}</Notice>}
    {problems.map(p => <Notice key={p.text} tone="warn">{p.text}</Notice>)}
    <ul className="lines">{cart.lines.map(line => { const issue = check?.problems.find(p => p.line === line.id), now = check?.lines.find(l => l.id === line.id), item = view.items.find(i => i.id === line.productId)
      return <li key={line.id} data-bad={!!issue || undefined}>{item && <div className="thumb"><Picture item={item} sizes="72px" changes={item.drawing && (!item.pictures?.length || Object.keys(line.changes).length) ? line.changes : undefined} /></div>}<div className="what"><div className="line"><b>{line.name}</b><span className="dots" aria-hidden="true" /><span className="price">{money((now?.unitCents || line.cents) * line.quantity)}</span></div>
        {choiceLines(line.changes, view.items, line.productId).map(t => <small key={t}>{t}</small>)}{line.notes && <small>“{line.notes}”</small>}{line.noted && <small>Com a observação do WhatsApp</small>}{issue && <p className="bad" role="alert">{issue.text}</p>}
        <div className="tools"><Stepper name={line.name} value={line.quantity} change={quantity => change({ lines: cart.lines.map(l => l === line ? { ...l, quantity } : l) })} />{item && <Link to={"/carrinho/" + line.id} className="plain">Editar</Link>}<button type="button" className="plain" onClick={() => change({ lines: cart.lines.toSpliced(cart.lines.indexOf(line) + 1, 0, { ...line, id: newId(), quantity: 1, noted: undefined }) })}>Duplicar</button><button type="button" className="plain danger" onClick={() => remove(line)}>Retirar</button></div></div></li> })}</ul>
    {suggestions.length > 0 && <section onClickCapture={e => { if ((e.target as HTMLElement).closest("a")) tally("suggested") }}><div className="legend"><h2>Falta alguma coisa?</h2><button type="button" className="plain" onClick={() => setHide(true)}>Agora não</button></div>{suggestions.map(i => <Row key={i.id} item={i} />)}</section>}
    <Coupons check={check} error={error} />{check && <Benefits check={check} />}
    {check ? <Totals check={check} kind={kind ?? ""} /> : <dl className="totals"><div className="total"><dt>Itens</dt><dd>{money(local)}</dd></div></dl>}
    {kind !== "table" && minimum > subtotal && <div className="minimum"><progress max={minimum} value={subtotal} aria-label="Pedido mínimo" /><small>Faltam {money(minimum - subtotal)} para o pedido mínimo de {money(minimum)}.</small></div>}
    {check && kind === "delivery" && <FreeDelivery check={check} />}
  </main>
  <footer className="action">{back && back.closed === null && <button type="button" className="button primary whats" disabled={kept || notes.length > 0 || bad.length > 0} onClick={back.send}>Continuar no WhatsApp</button>}<button type="button" className="button primary" disabled={!view.accepting || kept || !check || notes.length > 0 || bad.length > 0 || problems.length > 0} onClick={() => go("/finalizar")}>{!view.accepting ? "Pedidos desligados" : bad.length ? "Ajuste os itens marcados" : notes.length ? "Confira as mudanças" : back ? `Finalizar aqui · ${money(check?.totalCents ?? local)}` : `Continuar · ${money(check?.totalCents ?? local)}${kind === "delivery" && check?.freeDeliveryCents !== 0 ? " + entrega" : ""}`}</button></footer></>
}
