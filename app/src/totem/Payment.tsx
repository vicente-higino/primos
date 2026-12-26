import { useCallback, useEffect, useRef, useState } from "react"
import { Loading, Notice } from "../../store/parts"
import { Code } from "../../store/Pix"
import { money } from "../../store/store"
import { ApiError, request } from "../api"
import type { TotemPayInput, TotemPayment } from "./model"

const key = "primos-totem-pagamento"
/** The payment open on this screen, to go on with it after a reload. It is only a number: what it pays for stays on the server. */
export const openPayment = () => { try { return localStorage.getItem(key) } catch { return null } }
const remember = (id: string | null) => { try { if (id) localStorage.setItem(key, id); else localStorage.removeItem(key) } catch { /* A reload loses it, and the server ends it by itself. */ } }
const minutes = (ms: number) => { const seconds = Math.ceil(ms / 1_000); return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") }

type Props = {
  id: string; /** Missing after a reload: then it is only followed. */ input?: TotemPayInput
  done: (payment: TotemPayment) => void
  /** Nothing was paid. The customer chooses again, with the reason when there is one. */
  back: (reason: string) => void
}
/** The QR code on the screen, until the provider says it was paid. */
export default function Payment({ id, input, done, back }: Props) {
  const [pay, setPay] = useState<TotemPayment>(), [lost, setLost] = useState(false), [busy, setBusy] = useState(false), [left, setLeft] = useState(Infinity)
  const end = useRef(Infinity), sent = useRef(!input), over = useRef(false), closing = useRef(false)
  const finish = useCallback((act: () => void) => { if (over.current) return; over.current = true; remember(null); act() }, [])
  const receive = useCallback((next: TotemPayment, reason = "") => {
    if (over.current) return
    setLost(false); setPay(next); end.current = performance.now() + next.left; setLeft(next.left)
    if (next.state === "paid" || next.state === "returned") finish(() => done(next))
    else if (next.state === "canceled") finish(() => back(reason))
  }, [finish, done, back])
  const cancel = useCallback(async (reason: string) => {
    if (closing.current || over.current) return
    closing.current = true; setBusy(true)
    try { receive(await request<TotemPayment>(`/api/totem/payments/${id}/cancel`, { method: "POST", body: "{}", signal: AbortSignal.timeout(20_000) }), reason) } catch (error) {
      // Refused before it was written down: there is nothing to cancel.
      if (error instanceof ApiError && error.status < 500) finish(() => back(reason)); else setLost(true)
    } finally { closing.current = false; setBusy(false) }
  }, [id, receive, finish, back])
  useEffect(() => {
    remember(id)
    let live = true, timer = 0
    const ask = async () => {
      try {
        const next = await request<TotemPayment>("/api/totem/payments" + (sent.current ? "/" + id : ""), sent.current ? { signal: AbortSignal.timeout(8_000) } : { method: "POST", body: JSON.stringify(input), signal: AbortSignal.timeout(25_000) })
        sent.current = true
        // An answer that was on its way when the customer went back says nothing new.
        if (live && !closing.current) receive(next)
      } catch (error) {
        if (!live) return
        if (error instanceof ApiError && error.status < 500 && error.status !== 401) return finish(() => back(input ? error.message : ""))
        setLost(true)
      }
      if (live && !over.current) timer = window.setTimeout(() => void ask(), 2_000)
    }
    void ask()
    return () => { live = false; clearTimeout(timer) }
  }, [id, input, receive, finish, back])
  useEffect(() => {
    const timer = window.setInterval(() => { const rest = end.current - performance.now(); setLeft(rest); if (rest <= 0) void cancel("O tempo para pagar acabou.") }, 1_000)
    return () => clearInterval(timer)
  }, [cancel])

  const card = pay?.card ?? input?.card, cents = pay?.cents ?? input?.expectedCents ?? 0, state = pay?.state ?? "preparing", failed = state === "failed" || state === "refused"
  return <main className="center first px-4"><div className="pix w-full max-w-[640px] text-center">
    <h1 className="text-[clamp(1.7rem,5vw,2.6rem)]!">{card ? "Cartão" : "Pix"} · {money(cents)}</h1>
    {lost && <Notice tone="bad">Sem conexão. Aguarde.</Notice>}
    {state === "confirming" ? <Loading>Pagamento recebido. Enviando o pedido…</Loading> : state === "preparing" ? <Loading>Gerando o QR code…</Loading>
      : failed ? <Notice tone="bad">{state === "refused" ? "O cartão foi recusado." : "Não foi possível gerar o QR code."}</Notice>
      : state === "review" ? <Loading>O Mercado Pago está analisando o pagamento…</Loading>
      : pay?.code && <><p className="lead text-[1.2rem]!">{card ? "Aponte a câmera do celular e pague com cartão" : "Pague pelo aplicativo do seu banco"}</p><div className="mx-auto w-[min(100%,52dvh,460px)] [&_.qr]:w-full!"><Code text={pay.code} label={card ? "QR code do cartão" : undefined} /></div></>}
    {(state === "open" || state === "review") && Number.isFinite(left) && <p className="text-[1.5rem]! tabular-nums" role="timer">{minutes(Math.max(0, left))}</p>}
    {state !== "confirming" && <button type="button" className={"button min-h-16! text-[1.15rem]!" + (failed ? " primary" : "")} disabled={busy} onClick={() => void cancel("")}>{busy ? "Voltando…" : failed ? "Escolher outra forma" : "Voltar"}</button>}
  </div></main>
}
