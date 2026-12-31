import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import type { LinkedView } from "../src/store/model.ts"
import { api, type ApiError } from "./api.ts"
import { startLinkedCart } from "./keep.ts"
import { enter, leave, linkedNumber, linkedSecret, setLinkedNumber } from "./linked.ts"
import { Loading } from "./parts.tsx"
import { go } from "./route.ts"
import { whatsLink } from "./whatsapp.ts"

/** Claims the invitation before the store itself opens. Its page asks for nothing: the first browser simply has it. */
export default function WhatsappStart({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false), [problem, setProblem] = useState<ApiError>(), begun = useRef(false)
  const open = useCallback(async () => {
    setProblem(undefined)
    try {
      setLinkedNumber((await api<{ whatsapp: string | null }>("whatsapp/start", {})).whatsapp)
      const token = linkedSecret(), view = await api<LinkedView>(token ? "whatsapp/claim" : "whatsapp/open", token ? { token } : {})
      enter(view)
      const lines = startLinkedCart(view.lines)
      if (location.pathname === "/montar") go(lines ? "/carrinho" : "/", true)
      setReady(true)
    } catch (error) { setProblem(error as ApiError) }
  }, [])
  useEffect(() => { if (!begun.current) { begun.current = true; void open() } }, [open])
  if (ready) return children
  if (!problem) return <main className="center first"><Loading>Abrindo seu pedido…</Loading></main>
  const number = linkedNumber(), ended = problem.code === "link"
  return <main className="center first"><h1>{ended ? "Link indisponível" : "Não foi possível abrir seu pedido"}</h1><p role="alert">{problem.message}</p>
    {ended ? number && <a className="button primary" href={whatsLink(number)}>Pedir novo link pelo WhatsApp</a> : <button type="button" className="button primary" onClick={() => void open()}>Tentar de novo</button>}
    <button type="button" className="button" onClick={() => leave()}>Ver o cardápio</button></main>
}
