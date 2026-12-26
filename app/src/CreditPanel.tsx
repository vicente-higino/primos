import { useEffect, useRef, useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { request, requestId } from "./api"
import QuickFill from "./QuickFill"
import CashInput from "./CashInput"
import { cashSettles, cents } from "./cash"
import type { Submit } from "./CounterPayment"
import { creditLabels, type CreditAccount, type CreditCommand, type CreditStatement } from "./credit"
import type { SearchResult } from "./customers"
import { dateLabel } from "./finance"
import { useLive } from "./live"
import { MethodDetails, MethodPicker, paidWith, payingIssue } from "./PaymentFields"
import ReasonField from "./ReasonField"
import SearchField from "./SearchField"
import { Notice } from "./Shell"
import { permissions } from "./staff"
import { ledgerLine, managementPanel, managementRow, modalHeading, rowActions, stack } from "./styles"
import { SlipPrint } from "./ThermalPrint"
import { money } from "./ticketLabels"
import { ChoiceGroup, CloseButton, Field, Modal, Loading } from "./ui"
import { usePayments } from "./usePayments"
import { useReport } from "./useReport"

const reais = (units: number) => money(units / 100)
const when = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
const problem = (reason: unknown) => reason instanceof Error ? reason.message : "Não foi possível salvar."

function Balance({ account }: { account: CreditAccount }) {
  return <div>
    <div className={ledgerLine}><b>{account.balance < 0 ? "Crédito do cliente" : "Dívida"}</b><strong>{reais(Math.abs(account.balance))}</strong></div>
    {account.overdue > 0 && <div className={ledgerLine + " text-danger"}><span>Vencido</span><b>{reais(account.overdue)}</b></div>}
    {account.nextDue && <div className={ledgerLine}><span>Vencimento mais antigo em aberto</span><b>{dateLabel(account.nextDue)}</b></div>}
    <div className={ledgerLine}><span>Disponível de {reais(account.limit)}</span><b>{account.blocked ? "Bloqueado" : reais(account.available)}</b></div>
    <div className={ledgerLine}><span>Prazo</span><b>{account.dueDays} dias</b></div>
  </div>
}

const adjustReasons = { less: ["Acordo com o cliente", "Lançado por engano", "Desconto"], more: ["Dívida antiga", "Lançado por engano"] }

/** Limit, due days, block, adjustments and history of one customer. The balance only changes through entries. */
export function CreditDetails({ customerId, name }: { customerId: number; name: string }) {
  const { staff, online, orders } = useLive()
  const access = permissions(staff!)
  const manage = access["credit.manage"]
  const [refresh, setRefresh] = useState(0)
  const { data, failed } = useReport<{ account: CreditStatement | null }>("/api/credit/" + customerId, online, refresh, orders)
  const [form, setForm] = useState<"terms" | "adjust">()
  const [limit, setLimit] = useState("")
  const [days, setDays] = useState("30")
  const [side, setSide] = useState<"less" | "more">("less")
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const attempt = useRef<{ id: string; body: string }>(undefined)
  if (failed) return <Notice severity="error">Não foi possível consultar o fiado.</Notice>
  if (!data) return <Loading>Consultando o fiado…</Loading>
  const { account } = data
  async function send(command: CreditCommand) {
    setBusy(true)
    setError("")
    const body = JSON.stringify(command)
    if (attempt.current?.body !== body) attempt.current = { id: requestId(), body }
    try {
      await request("/api/credit", { method: "POST", body: JSON.stringify(command.action === "adjust" ? { ...command, requestId: attempt.current.id } : command) })
      setForm(undefined); setAmount(""); setReason("")
      setRefresh(n => n + 1)
    } catch (reason) { setError(problem(reason)) } finally { setBusy(false) }
  }
  const units = cents(amount), limitUnits = cents(limit), dueDays = /^\d{1,3}$/.test(days) && Number(days) <= 365 ? Number(days) : null
  const openTerms = () => { setLimit(account ? (account.limit / 100).toFixed(2).replace(".", ",") : ""); setDays(String(account?.dueDays ?? 30)); setError(""); setForm("terms") }
  return <div className="grid gap-3">
    {account ? <Balance account={account} /> : <p>{name} não tem conta de fiado.</p>}
    {error && !form && <p role="alert" className="text-danger">{error}</p>}
    {!form && <div className={rowActions}>
      {manage && <Button type="button" disabled={busy || !online} onClick={openTerms}>{account ? "Alterar limite e prazo" : "Abrir conta de fiado"}</Button>}
      {account && <SlipPrint label="Imprimir extrato" title="Extrato de fiado" number={account.name} lines={account.entries.slice(-40).map(e =>
        `${when(e.at)} · ${creditLabels[e.kind]}${e.order ? " #" + e.order : ""}${e.method ? " " + e.method : ""} · ${reais(e.amount)}${e.kind === "sale" && e.dueOn ? " · vence " + dateLabel(e.dueOn) : ""}`)}
        totals={[["Dívida", account.balance / 100], ["Vencido", account.overdue / 100]]} />}
      {account && manage && <Button type="button" disabled={busy || !online} onClick={() => { setError(""); setForm("adjust") }}>Ajustar dívida</Button>}
      {account && manage && <Button type="button" className="ml-auto" color={account.blocked ? "success" : "error"} disabled={busy || !online}
        onClick={() => void send({ action: "block", customerId, version: account.version, blocked: !account.blocked })}>{account.blocked ? "Desbloquear" : "Bloquear fiado"}</Button>}
    </div>}
    {form === "terms" && <form className="grid gap-3 border-0 border-s-4 border-solid border-accent ps-3" onSubmit={e => {
      e.preventDefault()
      if (limitUnits !== null && dueDays !== null) void send({ action: "terms", customerId, version: account?.version, limit, dueDays })
    }}>
      <Field label="Limite (R$)" required autoFocus value={limit} placeholder="0,00" input={{ inputMode: "decimal", maxLength: 15 }} error={!!limit && limitUnits === null} onChange={e => setLimit(e.target.value)} />
      <QuickFill label="Preencher valor" options={["100,00", "200,00", "300,00", "500,00"].map(v => [v, "R$ " + v.slice(0, 3)] as const)} value={limit} choose={setLimit} />
      <Field label="Prazo para pagar (dias)" required value={days} input={{ inputMode: "numeric", maxLength: 3 }} error={dueDays === null} onChange={e => setDays(e.target.value)} />
      <QuickFill label="Preencher dias" options={[["7", "7 dias"], ["15", "15 dias"], ["30", "30 dias"]]} value={days} choose={setDays} />
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className={rowActions}><Button type="button" disabled={busy} onClick={() => setForm(undefined)}>Voltar</Button>
        <Button type="submit" variant="contained" color="primary" disabled={busy || limitUnits === null || dueDays === null}>{account ? "Salvar limite e prazo" : "Abrir conta"}</Button></div>
    </form>}
    {form === "adjust" && account && <form className="grid gap-3 border-0 border-s-4 border-solid border-accent ps-3" onSubmit={e => {
      e.preventDefault()
      if (units) void send({ action: "adjust", customerId, amountCents: side === "less" ? -units : units, expectedDebtCents: account.balance, reason })
    }}>
      <ChoiceGroup label="Ajuste" value={side} change={next => { setSide(next); if (adjustReasons[side].includes(reason)) setReason("") }} options={[["less", "Diminuir a dívida"], ["more", "Aumentar a dívida"]]} />
      <Field label="Valor (R$)" required value={amount} placeholder="0,00" input={{ inputMode: "decimal", maxLength: 15 }} error={!!amount && !units} onChange={e => setAmount(e.target.value)} />
      <ReasonField reasons={adjustReasons[side]} value={reason} change={setReason} />
      {!!units && <div className={ledgerLine}><span>Dívida após o ajuste</span><b>{reais(account.balance + (side === "less" ? -units : units))}</b></div>}
      <p>{account.balance < 0 ? "Se devolver o crédito em dinheiro, registre também uma sangria no Caixa." : "Um ajuste não é dinheiro recebido. Pagamentos são registrados no Caixa."}</p>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className={rowActions}><Button type="button" disabled={busy} onClick={() => setForm(undefined)}>Voltar</Button>
        <Button type="submit" variant="contained" color="primary" disabled={busy || !units || !reason.trim()}>Registrar ajuste</Button></div>
    </form>}
    {account && <div>
      <h3 className="mb-1">Histórico</h3>
      {!account.entries.length && <p>Nenhum movimento.</p>}
      {account.entries.toReversed().map(e => <div key={e.id} className={ledgerLine}>
        <span>{creditLabels[e.kind]}{e.order && " #" + e.order}{e.method && " · " + e.method}
          <small className="block text-muted">{when(e.at)} · {e.actor}{e.kind === "sale" && e.dueOn && " · vence " + dateLabel(e.dueOn)}{e.reason && " · " + e.reason}</small></span>
        <b className="whitespace-nowrap">{e.amount > 0 ? "+" : "−"} {reais(Math.abs(e.amount))}</b>
      </div>)}
    </div>}
  </div>
}

function AccountRow({ account, open }: { account: CreditAccount; open: () => void }) {
  return <Button type="button" onClick={open} className="flex min-h-14 w-full items-center justify-between gap-3 text-left [overflow-wrap:anywhere]">
    <span>{account.name}<small className={`block font-normal ${account.overdue > 0 ? "text-danger" : "text-muted"}`}>{account.blocked && "Bloqueado · "}
      {account.overdue > 0 ? "Vencido " + reais(account.overdue) : account.nextDue ? "Vence " + dateLabel(account.nextDue) : account.balance < 0 ? "Crédito do cliente" : "Sem dívida"}</small></span>
    <strong className="whitespace-nowrap">{reais(account.balance)}</strong>
  </Button>
}

type Accounts = { enabled: boolean; accounts: CreditAccount[] }

function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return <Modal aria-labelledby="credit-title" onCancel={close}><div className="grid gap-4">
    <div className={modalHeading}><Typography variant="h2" id="credit-title">{title}</Typography><CloseButton onClick={close} /></div>{children}</div></Modal>
}

/** Finds a registered customer to open an account for. */
function CustomerSearch({ choose }: { choose: (customer: { id: number; name: string }) => void }) {
  const [query, setQuery] = useState("")
  const [result, setResult] = useState<SearchResult>()
  const [error, setError] = useState("")
  useEffect(() => {
    if (query.trim().length < 2) return
    const controller = new AbortController()
    const timer = setTimeout(() => void request<SearchResult>("/api/customers", { method: "POST", signal: controller.signal, body: JSON.stringify({ action: "search", query, offset: 0 }) })
      .then(rows => { if (!controller.signal.aborted) { setResult(rows); setError("") } }).catch(e => { if (!controller.signal.aborted) setError(problem(e)) }), 180)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query])
  return <div className="grid gap-2">
    <SearchField label="Buscar cliente por nome ou telefone" value={query} update={setQuery} />
    {error && <p role="alert" className="text-danger">{error}</p>}
    {query.trim().length >= 2 && result?.customers.map(c => <Button type="button" key={c.id} className="min-h-14 flex-wrap justify-between text-left" onClick={() => choose({ id: c.id!, name: c.name })}>
      <strong>{c.name}</strong><span>{c.phone}</span></Button>)}
    {query.trim().length >= 2 && result && !result.customers.length && <p role="status">Nenhum cliente encontrado. Cadastre em Clientes.</p>}
  </div>
}

/** Gestão → Fiado. */
export default function CreditPanel({ online, refresh }: { online: boolean; refresh: number }) {
  const { orders, staff } = useLive()
  const access = permissions(staff!)
  const { data, failed } = useReport<Accounts>("/api/credit", online, refresh, orders)
  const [open, setOpen] = useState<{ id: number; name: string }>()
  const [adding, setAdding] = useState(false)
  const [search, setSearch] = useState("")
  if (failed && !data) return <Notice severity="error">Falha ao carregar as contas de fiado.</Notice>
  if (!data) return <Loading>Carregando contas de fiado…</Loading>
  const { accounts, enabled } = data
  const shown = accounts.filter(a => a.name.toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR")))
  const sum = (key: "balance" | "overdue") => accounts.reduce((total, a) => total + Math.max(0, a[key]), 0)
  return <section className={managementPanel}>
    <div className={managementRow}>
      <Typography variant="h2">Contas de fiado</Typography>
      {access["credit.manage"] && access["orders.create"] && <Button variant="contained" color="primary" disabled={!online} onClick={() => setAdding(true)}>Abrir conta</Button>}
    </div>
    {!enabled && <Notice severity="info">Fiado desativado para novas vendas.{sum("balance") > 0 && " As dívidas em aberto são recebidas no Caixa."}</Notice>}
    {accounts.length > 0 && <>
      <div className={managementRow}><span>Total em aberto</span><b>{reais(sum("balance"))}</b></div>
      {sum("overdue") > 0 && <div className={managementRow + " text-danger"}><span>Vencido</span><b>{reais(sum("overdue"))}</b></div>}
    </>}
    {accounts.length > 6 && <SearchField className="my-3" label="Buscar conta por cliente" value={search} update={setSearch} />}
    <div className="mt-3 grid gap-1.5">{shown.map(a => <AccountRow key={a.customerId} account={a} open={() => setOpen({ id: a.customerId, name: a.name })} />)}</div>
    {!accounts.length ? <p>Nenhuma conta aberta.</p> : !shown.length && <p role="status">Nenhuma conta encontrada.</p>}
    {adding && <Dialog title="Abrir conta de fiado" close={() => setAdding(false)}><CustomerSearch choose={customer => { setAdding(false); setOpen(customer) }} /></Dialog>}
    {open && <Dialog title={open.name} close={() => setOpen(undefined)}><CreditDetails customerId={open.id} name={open.name} /></Dialog>}
  </section>
}

/** With Fiado off, the Caixa offers it only while someone still owes, or when that could not be checked. */
export function RepaymentButton({ open }: { open: () => void }) {
  const { online, orders } = useLive()
  const { config } = usePayments()
  const enabled = config.methods.some(m => m.category === "customerCredit" && m.active)
  const { data, failed } = useReport<Accounts>("/api/credit", online && !enabled, 0, orders)
  if (!enabled && !failed && !data?.accounts.some(a => a.balance > 0)) return null
  return <Button type="button" className="justify-self-start" onClick={open}>Receber fiado</Button>
}

/** Caixa → Receber fiado: money for a debt, whole or in part, into the open drawer. */
export function RepaymentDialog({ shiftId, submit, busy, error, close }: { shiftId: number; submit: Submit; busy: boolean; error: string; close: () => void }) {
  const { online, orders, staff } = useLive()
  const { config } = usePayments()
  const role = staff!.role
  const { data, failed } = useReport<Accounts>("/api/credit", online, 0, orders)
  const [chosen, setChosen] = useState<number>()
  const [methodId, setMethod] = useState("cash")
  const [paying, setPaying] = useState<{ terminalId?: string; confirmed?: boolean }>({})
  const [part, setPart] = useState("")
  const [received, setReceived] = useState({ value: "", confirmed: false })
  const owing = data?.accounts.filter(a => a.balance > 0) ?? []
  const account = owing.find(a => a.customerId === chosen)
  const methods = config.methods.filter(m => m.active && m.category !== "customerCredit" && (!m.roleIds.length || role.system || m.roleIds.includes(role.id)))
  const method = methods.find(m => m.id === methodId)
  const typed = !account ? null : part ? cents(part) : account.balance
  const amount = account && typed && typed <= account.balance ? typed : null
  const blocked = !account || !method || amount === null || !!payingIssue(method, paying) || (method.category === "cash" && !cashSettles(amount, received))
  return <Modal aria-labelledby="repay-title" onCancel={e => busy ? e.preventDefault() : close()}>
    <form className={stack} onSubmit={e => {
      e.preventDefault()
      if (blocked) return
      const cash = method.category === "cash"
      void submit({ action: "repay", shiftId, customerId: account.customerId, amountCents: amount, expectedDebtCents: account.balance, ...paidWith(method, paying), tendered: cash ? received.value : undefined },
        `${method.name} ${reais(amount)}` + (cash ? " · Troco " + reais((cents(received.value) ?? 0) - amount) : ""))
    }}>
      <div className={modalHeading}><Typography variant="h2" id="repay-title">Receber fiado{account && " · " + account.name}</Typography><CloseButton disabled={busy} onClick={close} /></div>
      {failed ? <p role="alert" className="text-danger">Não foi possível consultar as contas.</p> : !data ? <Loading>Consultando contas de fiado…</Loading>
        : !account ? <div className="grid gap-1.5">{owing.map(a => <AccountRow key={a.customerId} account={a} open={() => setChosen(a.customerId)} />)}
          {!owing.length && <p>Nenhum cliente com dívida.</p>}</div>
        : <>
          <Balance account={account} />
          <Field label="Valor recebido da dívida (R$)" placeholder="Em branco para a dívida toda" value={part} input={{ inputMode: "decimal", maxLength: 15 }} error={!!part && amount === null}
            hint={part && (amount === null ? "Informe até " + reais(account.balance) + "." : "Continua devendo " + reais(account.balance - amount))}
            onChange={e => { setPart(e.target.value); setReceived({ value: "", confirmed: false }) }} />
          <QuickFill label="Preencher pagamento" options={[["", "Tudo"], ...(account.balance > 1 ? [[(Math.ceil(account.balance / 2) / 100).toFixed(2).replace(".", ","), "Metade"] as const] : [])]} value={part}
            choose={value => { setPart(value); setReceived({ value: "", confirmed: false }) }} />
          <MethodPicker label="Forma de pagamento" methods={methods} value={method?.id ?? ""} change={id => { setMethod(id); setPaying({}) }} />
          {method?.category === "cash" && amount !== null && <CashInput label="Dinheiro entregue (R$)" due={amount} entry={received} update={setReceived} />}
          {method && <MethodDetails method={method} value={paying} update={setPaying} />}
          {error && <p role="alert" className="text-danger">{error}</p>}
          <Button type="submit" variant="contained" color="primary" disabled={blocked || busy || !online}>Registrar pagamento{amount !== null && " · " + reais(amount)}</Button>
          <Button type="button" disabled={busy} onClick={() => setChosen(undefined)}>Escolher outro cliente</Button>
        </>}
    </form>
  </Modal>
}
