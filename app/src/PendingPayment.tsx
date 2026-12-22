import { useEffect } from "react"
import Button from "@mui/material/Button"
import { useLive } from "./live"
import { checkPending, dismissPending, operationName, resendPending, unresolved, usePendingCash } from "./pendingCash"

const show = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest" })

/** What became of a drawer operation whose answer was lost, and the only safe next step. */
export default function PendingPayment({ login }: { login: string }) {
  const { online } = useLive()
  const pending = usePendingCash(login)
  const unknown = pending?.state === "unknown"
  useEffect(() => {
    if (!unknown || !online) return
    void checkPending(login)
    const timer = window.setInterval(() => void checkPending(login), 5000)
    return () => window.clearInterval(timer)
  }, [unknown, online, login])
  if (!pending || pending.state === "sending") return null
  const name = operationName(pending)
  const charge = pending.command.action === "pay" || pending.command.action === "settle" || pending.command.action === "repay"
  const recorded = pending.state === "recorded"
  return <section ref={show} key={pending.state} role={recorded ? "status" : "alert"} aria-label={"Situação: " + name}
    className={`clear-both mb-4 grid scroll-mt-3 gap-3 border-0 border-s-4 border-solid p-3.5 [overflow-wrap:anywhere] ${recorded ? "border-ok bg-green-50" : "border-warning bg-amber-50"}`}>
    <div className="grid gap-1">
      <strong className="text-[1.15rem]">{name} {unknown ? "sem confirmação" : recorded ? "· registrado no servidor" : "· não registrado"}</strong>
      <span>{pending.summary}</span>
      {unknown && <b>{charge && "Não cobre de novo. "}{online ? "Verificando no servidor…" : "Aguarde a conexão."}</b>}
      {pending.message && <b className="text-danger">{pending.message}</b>}
    </div>
    <div className="flex flex-wrap justify-between gap-3 [&_button]:min-h-12">
      {unknown ? <Button type="button" disabled={!online} onClick={() => void checkPending(login)}>Verificar agora</Button>
        : unresolved(pending) ? <>
          <Button type="button" onClick={() => dismissPending(login)}>Descartar</Button>
          <Button type="button" variant="contained" color="primary" disabled={!online} onClick={() => void resendPending(login)}>Registrar agora</Button>
        </> : <Button type="button" onClick={() => dismissPending(login)}>Entendi</Button>}
    </div>
  </section>
}
