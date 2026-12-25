import { useEffect, useState } from "react"
import { textFields, type TextField } from "../src/store/config.ts"
import { dayOf, dayText, hourText, plusDays, weekNames, weekday, whenText, type Hours } from "../src/store/hours.ts"
import { api } from "./api.ts"
import { saveTable, type Table } from "./keep.ts"
import { Link, Notice, Prose, Top } from "./parts.tsx"
import { go } from "./route.ts"
import { phoneText, useStore } from "./store.ts"
import { whatsLink } from "./whatsapp.ts"

function Week({ hours, now }: { hours: Hours; now: number }) {
  const today = weekday(dayOf(now)), text = (spans: { from: string; to: string }[]) => spans.map(s => hourText(s.from) + " às " + hourText(s.to)).join(", ") || "Fechado"
  const special = hours.special.filter(s => s.day >= dayOf(now) && s.day <= plusDays(dayOf(now), 30))
  const { today: changed } = hours
  return <>{changed && changed.until > now && <p><b>Só hoje</b>: {changed.to > now ? "aberto até " + whenText(changed.to, now).replace(/^às /, "") : "fechamos " + whenText(changed.to, now)}</p>}<table className="week"><tbody>{weekNames.map((name, i) => <tr key={name} data-today={i + 1 === today || undefined}><th scope="row">{name}</th><td>{text(hours.periods.filter(p => p.days.includes(i + 1)).sort((a, b) => a.from < b.from ? -1 : 1))}</td></tr>)}</tbody></table>{special.map(s => <p key={s.day}><b>{dayText(s.day, now)}</b>: {text(s.spans)}{s.note && " · " + s.note}</p>)}</>
}
export function About({ section }: { section?: string }) {
  const { view, now } = useStore(), same = JSON.stringify(view.hours.delivery) === JSON.stringify(view.hours.pickup), order: TextField[] = ["about", "delivery", "pickup", "payment", "cancellation", "terms", "privacy"]
  useEffect(() => { if (section) document.getElementById("t-" + section)?.scrollIntoView() }, [section])
  return <><Top title="Sobre" /><main className="about-page"><section><h2>{view.name}</h2>{view.address && <p>{view.address}</p>}<div className="buttons">{view.phone && <a className="button" href={"tel:" + view.phone.replace(/[^\d+]/g, "")}>Ligar {view.phone}</a>}{view.whatsapp && <a className="button" href={whatsLink(view.whatsapp)} target="_blank" rel="noopener noreferrer">WhatsApp {phoneText(view.whatsapp)}</a>}{view.instagram && <a className="button" href={view.instagram} target="_blank" rel="noopener noreferrer">Instagram</a>}{view.facebook && <a className="button" href={view.facebook} target="_blank" rel="noopener noreferrer">Facebook</a>}{view.email && <a className="button" href={"mailto:" + view.email}>{view.email}</a>}</div></section>
    <section><h2>{same ? "Horários" : "Horários de entrega"}</h2><Week hours={view.hours.delivery} now={now} />{!same && <><h2>Horários de retirada</h2><Week hours={view.hours.pickup} now={now} /></>}</section>
    {order.map(key => view.texts[key] && <section key={key} id={"t-" + key}><h2>{textFields[key]}</h2><Prose text={view.texts[key]} /></section>)}
    {view.faq.length > 0 && <section><h2>Perguntas frequentes</h2>{view.faq.map(f => <details key={f.question}><summary>{f.question}</summary><Prose text={f.answer} /></details>)}</section>}
    {(view.legalName || view.document) && <p className="hint">{[view.legalName, view.document && "CNPJ " + view.document].filter(Boolean).join(" · ")}</p>}</main></>
}
export function TablePage({ code }: { code: string }) {
  const { setTable, table, change, view, say } = useStore(), [pin, setPin] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false)
  const enter = async () => { setBusy(true); setError(""); try { const next = await api<Table>("table", { code, pin }); saveTable(next); setTable(next); change({ kind: "table" }); go("/", true) } catch (reason) { setError((reason as Error).message); setPin("") } finally { setBusy(false) } }
  const call = (kind: "help" | "bill") => api("table/call", { visit: table!.visit, kind }).then(() => say(kind === "bill" ? "A conta foi pedida" : "O atendente foi chamado"), reason => setError((reason as Error).message))
  if (table) return <><Top title={"Mesa " + table.table} /><main className="stack">{error && <Notice tone="bad">{error}</Notice>}<button type="button" className="button primary" onClick={() => go("/")}>Ver o cardápio</button><button type="button" className="button" onClick={() => void call("help")}>Chamar o atendente</button><button type="button" className="button" onClick={() => void call("bill")}>Pedir a conta</button><button type="button" className="plain" onClick={() => { saveTable(null); setTable(null); change({ kind: null }) }}>Sair da mesa</button></main></>
  return <><Top title="Pedir na mesa" /><main>{view.kinds.table ? <form className="stack" onSubmit={e => { e.preventDefault(); void enter() }}><label className="field"><span>Código de 4 números, com o atendente</span><input className="pin" inputMode="numeric" autoComplete="one-time-code" pattern="\d{4}" maxLength={4} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ""))} /></label>{error && <Notice tone="bad">{error}</Notice>}<button className="button primary" disabled={pin.length !== 4 || busy}>Entrar</button></form> : <p>Os pedidos pela mesa estão desligados. Chame um atendente.</p>}<p><Link to="/">Só ver o cardápio</Link></p></main></>
}
