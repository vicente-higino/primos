import encodeQR from "qr"
import { useEffect, useMemo, useState } from "react"
import type { Track } from "../src/store/model.ts"
import { api } from "./api.ts"
import { saveLeft } from "./keep.ts"
import { Loading, Notice } from "./parts.tsx"
import { money } from "./store.ts"

const hour = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })
/** Drawn here, without any outside service. */
export function Code({ text, label = "QR code do Pix" }: { text: string; label?: string }) {
  const { path, size } = useMemo(() => { const grid = encodeQR(text, "raw", { ecc: "medium", border: 4 }); return { size: grid.length, path: grid.flatMap((row, y) => row.map((on, x) => on ? `M${x} ${y}h1v1h-1z` : "")).join("") } }, [text])
  return <svg className="qr" role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges"><rect width="100%" height="100%" fill="#fff" /><path d={path} fill="#000" /></svg>
}

/** The code to pay. With a provider the page changes by itself; otherwise the customer says it was paid and the restaurant confirms. */
function Card({ card, cents, payBy, code, token, update }: { card: NonNullable<NonNullable<Track["pix"]>["card"]>; cents: number; payBy: string; code: string; token: string; update: (t: Track) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const again = async () => { setBusy(true); try { pay(await api<Track>("track/again", {}, { "x-order-token": token })); setError("") } catch (reason) { setError((reason as Error).message) } finally { setBusy(false) } }
  if (card.state === "review" || card.state === "over") return null
  const pay = (track: Track) => { const url = track.pix?.card?.url; update(track); if (url) { saveLeft(token); location.assign(url) } }
  if (card.state === "preparing") return <Loading>Abrindo o pagamento…</Loading>
  return <section className="pix"><h2>Cartão · {money(cents)}</h2><p>até as {hour.format(new Date(payBy))} · pedido {code}</p>
    {card.url ? <a className="button primary" href={card.url} rel="noreferrer" onClick={() => saveLeft(token)}>Pagar no Mercado Pago</a> : <button type="button" className="button primary" disabled={busy} onClick={() => void again()}>Tentar de novo</button>}
    {error && <Notice tone="bad">{error}</Notice>}</section>
}
export default function Pix({ pix, code, token, update, refresh }: { pix: NonNullable<Track["pix"]>; code: string; token: string; update: (t: Track) => void; refresh: () => void }) {
  const [copied, setCopied] = useState<boolean>(), [busy, setBusy] = useState(false), [error, setError] = useState("")
  // The time ends on the page too, even if nothing else happens meanwhile.
  useEffect(() => { if (!(pix.code || pix.card) || pix.said) return; const timer = setTimeout(refresh, Math.max(1_000, Date.parse(pix.payBy) - Date.now() + 1_000)); return () => clearTimeout(timer) }, [pix.code, pix.card, pix.said, pix.payBy, refresh])
  // Back from the bank's app: asked at once instead of at the next round.
  const { automatic } = pix, waiting = automatic && !!pix.code
  useEffect(() => {
    if (!waiting) return
    const seen = () => { if (document.visibilityState === "visible") void api<Track>("track/back", {}, { "x-order-token": token }).then(update, () => { /* The page keeps asking by itself. */ }) }
    document.addEventListener("visibilitychange", seen); return () => document.removeEventListener("visibilitychange", seen)
  }, [waiting, token, update])
  const copy = async () => { try { await navigator.clipboard.writeText(pix.code!); setCopied(true) } catch { setCopied(false) } }
  const said = async () => { setBusy(true); try { update(await api<Track>("track/paid", {}, { "x-order-token": token })); setError("") } catch (reason) { setError((reason as Error).message) } finally { setBusy(false) } }
  const again = pix.code && <><p>{pix.name && `Para ${pix.name} · `}{!pix.said && <>até as {hour.format(new Date(pix.payBy))} · </>}pedido {code}</p>
      <button type="button" className={"button" + (pix.said ? "" : " primary")} onClick={() => void copy()}>{copied ? "Código copiado" : "Copiar código Pix"}</button><span className="hidden" role="status">{copied ? "Código copiado" : ""}</span>
      {copied === false && <label className="field"><span>Selecione e copie</span><textarea readOnly rows={4} value={pix.code} onFocus={e => e.currentTarget.select()} /></label>}
      <Code text={pix.code} /></>
  if (pix.card) return <Card card={pix.card} cents={pix.cents} payBy={pix.payBy} code={code} token={token} update={update} />
  // The code of a provider is over: nothing to pay, and nothing to say.
  if (pix.automatic && !pix.code && !pix.preparing) return null
  if (pix.preparing) return <Loading>Gerando o código Pix…</Loading>
  // Tapped too soon, the code is still there.
  if (pix.said) return again ? <details><summary>Ver o código Pix de novo</summary><div className="pix">{again}</div></details> : null
  return <section className="pix"><h2>Pix de {money(pix.cents)}</h2>
    {again}
    {pix.automatic ? <p role="status">Esta página avisa quando o pagamento for confirmado.</p> : <button type="button" className="button" disabled={busy} onClick={() => void said()}>Já paguei</button>}
    {error && <Notice tone="bad">{error}</Notice>}</section>
}
