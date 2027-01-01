import { useCallback, useEffect, useState } from "react"
import type { LinkedView, Returned } from "../src/store/model.ts"
import { api, type ApiError } from "./api.ts"
import { loadReturn, saveReturn, type KeptLine } from "./keep.ts"
import { leave, linkedNumber, linkedView } from "./linked.ts"
import { Loading, Notice, Top } from "./parts.tsx"
import { newId } from "./store.ts"
import { whatsLink } from "./whatsapp.ts"

type Keep = { choice: "store" | "chat"; revision: string }
type Phase = { at: "cart" } | { at: "sending" } | { at: "sent" } | { at: "asking"; both: Extract<Returned, { state: "conflict" }> }

/** Sends the items back to the chat, where the restaurant goes on by itself. The customer writes and sends nothing. */
export function useReturn(lines: KeptLine[]) {
  const [phase, setPhase] = useState<Phase>({ at: "cart" }), [error, setError] = useState<ApiError>(), [closed, setClosed] = useState(linkedView()?.closed ?? null)
  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible") api<LinkedView>("whatsapp/open", {}).then(view => setClosed(view.closed), () => {}) }
    look(); document.addEventListener("visibilitychange", look)
    return () => document.removeEventListener("visibilitychange", look)
  }, [])
  const send = useCallback(async (keep?: Keep) => {
    const items = lines.map(({ id, productId, quantity, changes, notes }) => ({ id, productId, quantity, changes, notes })), body = JSON.stringify([items, keep]), before = loadReturn()
    // An answer that was lost is asked for again as the same return. Other items are another one.
    const key = before?.body === body ? before.key : newId()
    saveReturn({ key, body, sent: false }); setPhase({ at: "sending" }); setError(undefined)
    try {
      const reply = await api<Returned>("whatsapp/return", { id: linkedView()?.id, key, lines: items, ...(keep ? { keep } : {}) }, {}, 25_000)
      if (reply.state === "conflict") { setPhase({ at: "asking", both: reply }); return }
    } catch (reason) {
      const failure = reason as ApiError
      if (failure.code !== "back") { setError(failure); setPhase({ at: "cart" }); return }
    }
    saveReturn({ key, body, sent: true }); setPhase({ at: "sent" })
  }, [lines])
  return { phase, error, closed, send, stay: () => setPhase({ at: "cart" }) }
}

/** The items are in the conversation. It opens by itself, and by the button when the browser does not let it. */
export function Sent({ again }: { /** The page was only reloaded. */ again?: boolean }) {
  const number = linkedNumber(), link = number && whatsLink(number)
  useEffect(() => { if (link && !again) location.assign(link) }, [link, again])
  return <><Top title="Itens enviados" /><main className="center" role="status"><h2>Seus itens foram enviados para a conversa.</h2>
    {link && <a className="button primary" href={link}>Voltar ao WhatsApp</a>}<button type="button" className="plain" onClick={() => leave()}>Ver o cardápio</button></main></>
}
export const Sending = () => <><Top title="Carrinho" /><main className="center" aria-live="assertive"><Loading>Enviando seus itens para o WhatsApp…</Loading></main></>

/** The items changed on both sides. Nothing is joined: the customer says which are right. */
export function Which({ both, send, stay }: { both: Extract<Returned, { state: "conflict" }>; send: (keep: Keep) => void; stay: () => void }) {
  return <><Top title="Qual é o seu pedido?" /><main><Notice tone="warn">Os itens mudaram na conversa do WhatsApp enquanto você escolhia aqui.</Notice>
    {([["store", "Na loja", "Usar os itens da loja"], ["chat", "No WhatsApp", "Usar os itens da conversa"]] as const).map(([choice, title, label]) => <section key={choice} aria-label={title}><h2>{title}</h2>
      <ul className="review">{both[choice].map((text, i) => <li key={i}>{text}</li>)}</ul><div className="buttons"><button type="button" className="button primary" onClick={() => send({ choice, revision: both.revision })}>{label}</button></div></section>)}
    <button type="button" className="plain" onClick={stay}>Voltar ao carrinho</button></main></>
}
