import { useEffect, useState } from "react"
import Button from "@mui/material/Button"
import { request } from "./api"
import CashInput, { CashChange } from "./CashInput"
import { BenefitLines } from "./crm/OrderBenefits"
import { amountDue, cashSettles, cents, type CashCommand } from "./cash"
import type { RestaurantOrder } from "./domain"
import { MethodDetails, MethodPicker, paidWith, payingIssue, TerminalChoice, withTerminal } from "./PaymentFields"
import type { MachineCharge, PointMachine } from "./machineCharge"
import type { Charge } from "./MachineCharging"
import { ledgerLine, stack } from "./styles"
import { money } from "./ticketLabels"
import { Field, FilterGroup, Loading } from "./ui"
import { usePayments } from "./usePayments"
import { usePolling } from "./usePolling"

/** summary: what is being recorded, without customer names. Kept on screen if the answer is lost. */
export type Submit = (command: CashCommand, summary: string) => Promise<boolean>
const reais = (units: number) => (units / 100).toFixed(2).replace(".", ",")

type Available = { name: string; limit: number; balance: number; available: number; overdue: number; blocked: boolean; dueDays: number }

/** The customer's Fiado, read when the method is chosen. The server checks the limit again as it records. */
function CreditTerms({ customerId, amount, ready }: { customerId?: number; amount: number; ready: (ok: boolean) => void }) {
  const [account, setAccount] = useState<Available | null | "failed">()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!customerId) return
    const controller = new AbortController()
    request<{ account: Available | null }>(`/api/credit/${customerId}/available`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setAccount(result.account) }, () => { if (!controller.signal.aborted) setAccount("failed") })
    return () => controller.abort()
  }, [customerId, attempt])
  const known = account && account !== "failed" ? account : null
  const ok = !!known && !known.blocked && known.available >= amount
  useEffect(() => ready(ok), [ok, ready])
  if (!customerId) return <p role="alert" className="text-danger">Fiado só para cliente cadastrado. Este pedido não tem cadastro vinculado.</p>
  if (account === undefined) return <Loading row>Consultando o fiado…</Loading>
  if (account === "failed") return <div className="flex flex-wrap items-center justify-between gap-3"><p role="alert" className="text-danger">Não foi possível consultar o fiado.</p>
    <Button type="button" onClick={() => { setAccount(undefined); setAttempt(n => n + 1) }}>Tentar novamente</Button></div>
  if (!known) return <p role="alert" className="text-danger">Este cliente não tem conta de fiado.</p>
  return <div>
    <div className={ledgerLine}><span>Cliente</span><b>{known.name}</b></div>
    <div className={ledgerLine}><span>Dívida atual</span><b>{money(known.balance / 100)}</b></div>
    {known.overdue > 0 && <div className={ledgerLine + " text-danger"}><span>Vencido</span><b>{money(known.overdue / 100)}</b></div>}
    <div className={ledgerLine}><span>Disponível de {money(known.limit / 100)}</span><b className={ok ? "text-ok" : "text-danger"}>{money(known.available / 100)}</b></div>
    {known.blocked ? <p role="alert" className="text-danger">Fiado bloqueado para este cliente.</p>
      : !ok && <p role="alert" className="text-danger">Limite insuficiente. Receba uma parte de outra forma.</p>}
  </div>
}

/**
 * Receives an order's balance, whole or in parts. Each part is recorded as soon as it is received, so an interruption
 * never loses money already taken. Only the part being typed is still undecided.
 */
export default function CounterPayment({ order, shiftId, submit, charge, retry, finishing, settling }: {
  /** The charge just refused or canceled on a machine. */ retry?: MachineCharge
 
  order: RestaurantOrder; shiftId: number; submit: Submit; /** Sends the amount to a connected card machine. */ charge?: Charge; finishing?: boolean
  /** A courier brought it in another way than the one agreed for the door. */
  settling?: { courierId: number; planned: string }
}) {
  const { methodsFor, methodName } = usePayments()
  const methods = methodsFor(order)
  const planned = settling ? undefined : order.preferredMethod
  const [chosen, setMethod] = useState(() => settling ? "" : retry?.methodId ?? planned ?? "cash")
  // Never replaced by another one: with its method gone, the order waits for a choice.
  const method = methods.find(m => m.id === chosen)
  const [paying, setPaying] = useState<{ terminalId?: string; confirmed?: boolean }>(() => retry ? { terminalId: retry.terminalId } : {})
  const [part, setPart] = useState<string | undefined>(() => retry?.part ? reais(retry.cents) : undefined)
  const [received, setReceived] = useState({ value: "", confirmed: false })
  const [creditOk, setCreditOk] = useState(false)
  const expectedDueCents = Math.round(amountDue(order) * 100)
  const typed = part === undefined ? expectedDueCents : cents(part)
  const invalid = !!part && (typed === null || typed <= 0 || typed > expectedDueCents)
  const amount = typed !== null && typed > 0 && typed <= expectedDueCents ? typed : null
  const whole = amount === expectedDueCents
  // The only connected machine is taken without asking, and another can still be tapped.
  const connected = method?.terminals.filter(t => t.charges) ?? []
  const terminalId = withTerminal(method, paying.terminalId) ?? (connected.length === 1 ? connected[0].id : undefined)
  const [byHand, setByHand] = useState(false)
  const machine = charge && !settling ? connected.find(t => t.id === terminalId) : undefined
  const { data, failed } = usePolling<{ modes: Record<string, PointMachine["mode"]> }>("/api/cash/machine-modes", !!machine, 5_000)
  const mode = failed ? "unknown" : machine && data ? data.modes[machine.id] ?? "unknown" : undefined
  const sending = !!machine && !byHand
  const issue = sending ? "" : payingIssue(method, paying)
  const blocked = (sending && mode !== "integrated") || amount === null || !!issue || (method!.category === "cash" && !cashSettles(amount, received)) || (method!.category === "customerCredit" && !creditOk)
  const setAmount = (value?: string) => {
    setPart(value)
    setReceived({ value: "", confirmed: false })
    setPaying(previous => ({ terminalId: previous.terminalId }))
  }
  const parts = order.receipt && (order.receipt.parts ?? [order.receipt])
  return <form className={`${stack} gap-3!`} onSubmit={e => {
    e.preventDefault()
    if (blocked || !method || amount === null) return
    const cash = method.category === "cash", base = { action: "pay" as const, revision: order.revision, shiftId, orderId: order.id, expectedDueCents, ...(whole ? {} : { amountCents: amount }) }
    if (sending) return void charge!({ ...base, method: method.id, methodVersion: method.version, terminalId })
    void submit({ ...base, ...paidWith(method, paying),
      ...(settling ?? {}), tendered: cash ? received.value : undefined },
      `#${order.number} · ${method.name} ${money(amount / 100)}` + (cash ? ` · Troco ${money(((cents(received.value) ?? 0) - amount) / 100)}` : ""))
  }}>
    <div>
      <BenefitLines benefits={order.benefits} />
      <div className={ledgerLine}><span>Total do pedido</span><b>{money(order.total)}</b></div>
      {!!order.courtesy && <div className={ledgerLine}><span>Cortesia</span><b>− {money(order.courtesy)}</b></div>}
      {parts?.map(p => <div key={p.id} className={ledgerLine}><span>Já recebido<small className="block text-muted">{p.name}{p.terminal && " · " + p.terminal}</small></span><b className="text-ok">{money(p.remaining)}</b></div>)}
      <div className={ledgerLine}><b>{parts ? "Saldo a receber" : "A receber"}</b><strong className="text-[1.6rem]! text-warning">{money(expectedDueCents / 100)}</strong></div>
      {part === undefined && expectedDueCents > 1 && <Button type="button" onClick={() => setAmount("")}>Dividir pagamento</Button>}
    </div>
    {part !== undefined && <div className="grid gap-2 border-0 border-s-4 border-solid border-accent ps-3">
      <Field label="Valor desta parte (R$)" autoFocus placeholder="0,00" value={part} onChange={e => setAmount(e.target.value)} input={{ inputMode: "decimal", maxLength: 15 }}
        error={invalid} hint={invalid ? "Informe até " + money(expectedDueCents / 100) + "." : amount !== null && !whole && "Fica faltando " + money((expectedDueCents - amount) / 100)} />
      <FilterGroup label="Preencher valor desta parte" className="grid grid-cols-3 [&_button]:px-1.5">
        <Button type="button" onClick={() => setAmount(reais(Math.ceil(expectedDueCents / 2)))}>Metade</Button>
        <Button type="button" onClick={() => setAmount(reais(Math.ceil(expectedDueCents / 3)))}>Um terço</Button>
        <Button type="button" onClick={() => setAmount()}>Valor total</Button>
      </FilterGroup>
    </div>}
    {planned && !method && chosen === planned && <p role="alert" className="text-danger">{methodName(planned)} não está mais disponível. Escolha outra forma de pagamento.</p>}
    <MethodPicker compact label="Forma de pagamento" methods={methods} value={method?.id ?? ""} change={id => { setMethod(id); setPaying({}); setByHand(false) }} />
    {method?.category === "cash" && amount !== null && <CashInput due={amount} entry={received} update={setReceived} separateChange />}
    {method?.category === "customerCredit" && amount !== null && <CreditTerms key={order.customerId} customerId={order.customerId} amount={amount} ready={setCreditOk} />}
    {method && (sending ? <TerminalChoice method={method} value={terminalId} change={id => setPaying({ terminalId: id })} />
      : <MethodDetails method={method} value={paying} update={setPaying} amountCents={amount} />)}
    {machine && <div className="grid gap-2">
      <p role="status" className={"m-0 [overflow-wrap:anywhere] " + (mode === "integrated" ? "text-ok" : "text-warning")}>
        <strong>{machine.name} · {mode === "integrated" ? "Modo PDV" : mode === "alone" ? "Modo manual" : mode === "unknown" ? "Modo não confirmado" : "Verificando modo…"}</strong>
        {sending && mode === "alone" && <span className="block">Digite o valor na maquininha. Registre só depois da aprovação.</span>}
        {sending && mode === "unknown" && <span className="block">Confira a maquininha. O Caixa vai consultar de novo.</span>}
      </p>
      <Button type="button" onClick={() => { setPaying({ terminalId: machine.id }); setByHand(!byHand) }}>{byHand ? "Cobrar na maquininha" : "Já cobrei: só registrar"}</Button>
    </div>}
    {/* Always in sight, however many methods or fields come before it. */}
    <div className="sticky -bottom-[22px] z-10 grid gap-2 bg-white py-2 max-[660px]:-bottom-4">
      {method?.category === "cash" && amount !== null && <CashChange due={amount} value={received.value} />}
      <Button type="submit" fullWidth variant="contained" color="primary" disabled={blocked}>{!method ? "Escolha a forma de pagamento" : sending ? `Cobrar em ${machine.name}` + (amount === null ? "" : " · " + money(amount / 100))
        : `${order.pix && whole && method.category === "pix" ? "Pix recebido" : "Registrar " + method.name}${whole && finishing ? " e finalizar" : ""}` + (amount === null ? "" : " · " + money(amount / 100))}</Button>
    </div>
  </form>
}
