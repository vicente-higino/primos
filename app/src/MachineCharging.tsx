import { useEffect, useEffectEvent, useState } from "react"
import Button from "@mui/material/Button"
import { ApiError, request, requestId } from "./api"
import type { CashCommand } from "./cash"
import { endedText, isOpen, type ChargeDecision, type MachineCharge } from "./machineCharge"
import { ledgerLine } from "./styles"
import { money } from "./ticketLabels"
import { usePayments } from "./usePayments"
import { usePolling } from "./usePolling"

export type Pay = Extract<CashCommand, { action: "pay" }>
/** Sends the amount to the machine. The payment is recorded by the server once the machine says it was paid. */
export type Charge = (command: Pay) => Promise<void>
export const chargeSummary = (c: MachineCharge) => `#${c.number} · ${c.method} ${money(c.cents / 100)}`

/**
 * The charges on the card machines, asked for often only while one is open. `done` runs once for the charge this screen
 * started or had open in front of it. Another screen, or a reload in the middle, loses nothing: the server records it.
 */
export function useMachineCharges({ online, orderId, paid, failed }: { online: boolean; /** The order open on this screen. */ orderId?: string; paid: (charge: MachineCharge) => void; failed: (message: string) => void }) {
  const { config } = usePayments()
  const connected = config.methods.some(m => m.terminals.some(t => t.charges))
  const [following, setFollowing] = useState("")
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [active, setActive] = useState(false)
  const { data } = usePolling<{ charges: MachineCharge[] }>("/api/cash/machines", online && (connected || active || !!following), active || following ? 1_500 : 15_000, refresh)
  const list = data?.charges ?? [], open = list.filter(c => isOpen(c.state))
  if (active !== open.length > 0) setActive(open.length > 0)
  const current = open.find(c => c.orderId === orderId)
  if (current && following !== current.id) setFollowing(current.id)
  const mine = list.find(c => c.id === following), ended = !!mine && !isOpen(mine.state)
  const finish = useEffectEvent(() => {
    if (!mine) return
    setFollowing("")
    if (mine.state === "paid" && !mine.problem) paid(mine)
    else if (mine.state !== "paid") failed(endedText[mine.state] ?? "")
  })
  useEffect(() => { if (ended) finish() }, [ended])
  async function send(work: () => Promise<unknown>) {
    setBusy(true)
    failed("")
    try { await work(); return true } catch (reason) {
      failed(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Confira a maquininha antes de cobrar de novo.")
      return !(reason instanceof ApiError)
    } finally { setBusy(false); setRefresh(n => n + 1) }
  }
  const charge: Charge = async ({ action: _action, tendered: _tendered, courierId: _courier, planned: _planned, ...command }) => {
    const id = requestId()
    // Followed before the answer, which may be lost.
    if (await send(() => request("/api/cash/machines", { method: "POST", body: JSON.stringify({ id, ...command }) }))) setFollowing(id)
  }
  // Refused or canceled, so the form comes back as it was.
  const last = list.find(c => c.orderId === orderId), retry = last && !isOpen(last.state) && last.state !== "paid" ? last : undefined
  return { charge, busy, current, retry, open, following: !!following, problems: list.filter(c => c.problem),
    decide: (id: string, action: ChargeDecision) => void send(() => request("/api/cash/machines/" + id, { method: "POST", body: JSON.stringify({ action }) })) }
}
export type MachineCharges = ReturnType<typeof useMachineCharges>

/** Takes the place of the payment form while the machine is waiting. */
export function MachineCharging({ charge, busy, decide }: { charge: MachineCharge; busy: boolean; decide: MachineCharges["decide"] }) {
  const check = charge.state === "check"
  return <section aria-label="Cobrança na maquininha" className={"grid gap-4 border-0 border-s-4 border-solid p-3.5 " + (check ? "border-warning bg-amber-50" : "border-pressed bg-white")}>
    <div role="status" className="grid gap-1">
      <strong className="text-[1.25rem]">{check ? "Olhe a maquininha " + charge.machine : charge.cancelAsked ? "Cancelando a cobrança…" : charge.state === "creating" ? "Enviando para " + charge.machine + "…" : "Aguardando o cliente em " + charge.machine}</strong>
      {check && <span>O Mercado Pago não informou se o pagamento foi aprovado.</span>}
      {!check && charge.cancelAsked && <span>Se a cobrança ainda aparecer na maquininha, cancele nela.</span>}
    </div>
    <div className={ledgerLine}><b>{charge.method}</b><strong className="text-[1.6rem]">{money(charge.cents / 100)}</strong></div>
    {check ? <div className="flex flex-wrap justify-between gap-4">
      <Button type="button" variant="contained" color="primary" disabled={busy} onClick={() => decide(charge.id, "approved")}>Aprovado na maquininha</Button>
      <Button type="button" color="error" disabled={busy} onClick={() => decide(charge.id, "declined")}>Não foi aprovado</Button>
    </div> : <Button type="button" color="error" className="justify-self-end" disabled={busy || charge.cancelAsked} onClick={() => decide(charge.id, "cancel")}>Cancelar cobrança</Button>}
  </section>
}

/** What is on the machines now, and money that arrived without being recorded. */
export function MachineList({ charges, choose, disabled }: { charges: MachineCharges; choose: (orderId: string) => void; disabled: boolean }) {
  const { open, problems, decide, busy } = charges
  if (!open.length && !problems.length) return null
  return <section aria-label="Cobranças na maquininha" className="mb-4 grid gap-3">
    {problems.map(c => <div key={c.id} role="alert" className="grid gap-1 border-0 border-s-4 border-solid border-danger bg-red-50 p-3.5">
      <strong>#{c.number} · {money(c.cents / 100)} em {c.machine}</strong>
      <span>Pago na maquininha, sem registro no Caixa: {c.problem}</span>
      <span>Registre o pagamento ou devolva o valor pela maquininha.</span>
      <Button type="button" className="justify-self-start" disabled={disabled || busy} onClick={() => decide(c.id, "resolved")}>Já resolvi</Button>
    </div>)}
    {open.map(c => <Button key={c.id} type="button" className="flex min-h-14 items-center justify-between gap-3 text-left" onClick={() => choose(c.orderId)}>
      <span>#{c.number} · {c.machine}<small className="block font-normal opacity-80">{c.state === "check" ? "Confira na maquininha" : c.cancelAsked ? "Cancelando" : "Aguardando o cliente"}</small></span>
      <strong className="whitespace-nowrap">{money(c.cents / 100)}</strong></Button>)}
  </section>
}
