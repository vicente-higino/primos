import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import type { LinkedView, Track } from "../src/store/model.ts"
import { api, type ApiError } from "./api.ts"
import { addKnown, loadReturn, loadSending, startLinkedCart } from "./keep.ts"
import { end, enter, leave, linkedNumber, linkedSecret, setLinkedNumber } from "./linked.ts"
import { Loading } from "./parts.tsx"
import { go } from "./route.ts"
import { whatsLink } from "./whatsapp.ts"
import { Sent } from "./WhatsappReturn.tsx"

/** Claims the invitation before the store itself opens. Its page asks for nothing: the first browser simply has it. */
export default function WhatsappStart({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false), [problem, setProblem] = useState<ApiError>(), [back, setBack] = useState(false), begun = useRef(false)
  const open = useCallback(async () => {
    setProblem(undefined)
    try {
      setLinkedNumber((await api<{ whatsapp: string | null }>("whatsapp/start", {})).whatsapp)
      const token = linkedSecret(), view = await api<LinkedView>(token ? "whatsapp/claim" : "whatsapp/open", token ? { token } : {})
      enter(view)
      const lines = startLinkedCart(view.lines)
      if (location.pathname === "/montar") go(lines ? "/carrinho" : "/", true)
      setReady(true)
    } catch (error) {
      // The order was sent and the answer never came. The link is over, and the order can be followed.
      const sending = linkedSecret() ? null : loadSending()
      if ((error as ApiError).code === "link" && sending) try {
        const track = await api<Track>("track", undefined, { "x-order-token": sending.token })
        end(); addKnown({ token: sending.token, code: track.code, at: Date.now() }); location.replace("/pedido#" + sending.token); return
      } catch { /* It never arrived. */ }
      // Any other page opened in this tab afterwards is an ordinary visit.
      const sent = (error as ApiError).code === "link" && !linkedSecret() && !!loadReturn()?.sent
      if (sent && location.pathname !== "/carrinho") { leave(location.pathname + location.search); return }
      setBack(sent); setProblem(error as ApiError)
    }
  }, [])
  useEffect(() => { if (!begun.current) { begun.current = true; void open() } }, [open])
  if (ready) return children
  if (!problem) return <main className="center first"><Loading>Abrindo seu pedido…</Loading></main>
  // Reloaded after the items went back: the link is over because it did its work. It says so without leaving again.
  if (back) return <Sent again />
  const number = linkedNumber(), ended = problem.code === "link"
  return <main className="center first"><h1>{ended ? "Link indisponível" : "Não foi possível abrir seu pedido"}</h1><p role="alert">{problem.message}</p>
    {ended ? number && <a className="button primary" href={whatsLink(number)}>Pedir novo link pelo WhatsApp</a> : <button type="button" className="button primary" onClick={() => void open()}>Tentar de novo</button>}
    <button type="button" className="button" onClick={() => leave()}>Ver o cardápio</button></main>
}
