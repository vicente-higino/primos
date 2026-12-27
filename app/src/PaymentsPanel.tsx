import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { request } from "./api"
import { cents } from "./cash"
import { dateLabel } from "./finance"
import { useLive } from "./live"
import QuickFill from "./QuickFill"
import { MethodPicker } from "./PaymentFields"
import MachineConnect from "./MachineConnect"
import PaymentIcon from "./PaymentIcon"
import { addDays, categories, external, feeOf, fits, icons, openCategories, percentText, percentUnits, places, ruleInForce, settlementDay, usesTerminal,
  type AccountSettings, type Category, type FeeRow, type IconName, type MethodFields, type MethodInfo, type MethodSettings, type PaymentCommand, type PaymentSettings, type State, type TerminalSettings } from "./payments"
import { Notice } from "./Shell"
import { permissions } from "./staff"
import { checkLabel, formRow, ledgerLine, managementPanel, managementRow, modalHeading, summaryClass } from "./styles"
import { money, sourceLabels, typeLabels } from "./ticketLabels"
import { ChoiceGroup, CloseButton, Field, FilterButton, FilterGroup, Modal, SelectField, Loading } from "./ui"

type Run = (command: PaymentCommand) => Promise<boolean>
type Editing = { kind: "method"; row?: MethodSettings } | { kind: "terminal"; row?: TerminalSettings } | { kind: "account"; row?: AccountSettings } | { kind: "fees"; row: MethodSettings } | { kind: "copy"; row: MethodSettings } | { kind: "machine"; row: TerminalSettings }
type FormProps = { settings: PaymentSettings; busy: boolean; error: string; run: Run; close: () => void }

const stateText: Record<State, string> = { active: "Ativa", inactive: "Desativada", archived: "Arquivada" }
const days = (n: number, business: boolean) => n === 0 ? business ? "no mesmo dia útil" : "no mesmo dia" : `em ${n} ${business ? n === 1 ? "dia útil" : "dias úteis" : n === 1 ? "dia corrido" : "dias corridos"}`
const ruleText = (rule: FeeRow) => rule.inherits ? "Usa a taxa da forma de pagamento"
  : (rule.percent || rule.fixedCents ? [rule.percent && percentText(rule.percent), rule.fixedCents && money(rule.fixedCents / 100)].filter(Boolean).join(" + ") : "Sem taxa") + " · recebe " + days(rule.settlementDays, rule.businessDays)

function Dialog({ title, busy, close, children }: { title: string; busy: boolean; close: () => void; children: ReactNode }) {
  return <Modal aria-labelledby="payment-title" onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <div className="grid gap-4">
      <div className={modalHeading}><Typography variant="h2" id="payment-title">{title}</Typography><CloseButton disabled={busy} onClick={close} /></div>
      {children}
    </div>
  </Modal>
}

function Check({ checked, change, children, disabled }: { checked: boolean; change: (on: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return <label className={checkLabel}><Checkbox color="success" checked={checked} disabled={disabled} onChange={e => change(e.target.checked)} />{children}</label>
}

function Checks({ legend, children }: { legend: string; children: ReactNode }) {
  return <fieldset className="m-0 min-w-0 border-0 p-0"><legend className="mb-1.5 text-[.94rem] font-semibold">{legend}</legend>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-1.5">{children}</div></fieldset>
}

const toggle = <T,>(list: T[], value: T, on: boolean) => on ? [...list, value] : list.filter(v => v !== value)

function AccountChoice({ settings, value, change, none }: { settings: PaymentSettings; value: string | null; change: (id: string | null) => void; none: string }) {
  const accounts = settings.accounts.filter(a => a.state === "active" || a.id === value)
  if (!accounts.length) return null
  return <ChoiceGroup label="Conta de recebimento" maxButtons={6} value={value ?? "none"} change={id => change(id === "none" ? null : id)}
    options={[["none", none] as const, ...accounts.map(a => [a.id, a.name] as const)]} />
}

function MethodForm({ row, settings, busy, error, run, close }: FormProps & { row?: MethodSettings }) {
  const [fields, setFields] = useState<MethodFields>(() => {
    if (!row) return { name: "", receiptName: "", icon: "voucher", category: "meal", accountId: null, terminalRequired: false, confirm: false, roleIds: [], notes: "", terminalIds: [],
      counter: true, phone: true, kiosk: true, dineIn: true, pickup: true, delivery: true }
    const { state: _state, used: _used, id: _id, version: _version, ...rest } = row
    return rest
  })
  const set = (part: Partial<MethodFields>) => setFields(old => ({ ...old, ...part }))
  const name = fields.name.trim()
  const receiptName = fields.receiptName.trim() || name.slice(0, 20)
  const own = !external(fields.category)
  const terminals = settings.terminals.filter(t => t.state === "active" || fields.terminalIds.includes(t.id))
  const kinds = (["dineIn", "pickup", "delivery"] as const).some(p => fields[p])
  const invalid = name.length < 2 || receiptName.length < 2 || !kinds
  return <form className="grid gap-4" onSubmit={async (event: FormEvent) => {
    event.preventDefault()
    if (!invalid && await run({ action: "saveMethod", id: row?.id, version: row?.version, fields: { ...fields, name, receiptName } })) close()
  }}>
    <Field label="Nome" required value={fields.name} placeholder="Ex.: Pluxee" input={{ maxLength: 40, autoComplete: "off" }} onChange={e => set({ name: e.target.value })} />
    <Field label="Nome curto no comprovante" value={fields.receiptName} placeholder={name.slice(0, 20)} input={{ maxLength: 20, autoComplete: "off" }} onChange={e => set({ receiptName: e.target.value })} />
    {!own && <SelectField label="Categoria" value={fields.category} disabled={row?.used} hint={row?.used && "Já tem recebimentos. Para outra categoria, crie outra forma."}
      onChange={e => { const category = e.target.value as Category; set({ category, ...(usesTerminal(category) ? {} : { terminalIds: [], terminalRequired: false }) }) }}>
      {openCategories.map(c => <option key={c} value={c}>{categories[c]}</option>)}
    </SelectField>}
    <fieldset className="m-0 min-w-0 border-0 p-0"><legend className="mb-1.5 text-[.94rem] font-semibold">Ícone</legend>
      <div className="flex flex-wrap gap-2">{(Object.keys(icons) as IconName[]).map(icon => <Button type="button" key={icon} aria-label={icons[icon]} aria-pressed={fields.icon === icon}
        className="min-h-12 min-w-12 p-0 aria-pressed:bg-pressed aria-pressed:text-white" onClick={() => set({ icon })}><PaymentIcon name={icon} /></Button>)}</div></fieldset>
    <Checks legend="Aceita em">{(["dineIn", "pickup", "delivery"] as const).map(p => <Check key={p} checked={fields[p]} change={on => set({ [p]: on })}>{places[p]}</Check>)}</Checks>
    <Checks legend="Canais">{(["counter", "phone", "kiosk"] as const).map(p => <Check key={p} checked={fields[p]} change={on => set({ [p]: on })}>{places[p]}</Check>)}</Checks>
    {usesTerminal(fields.category) && terminals.length > 0 && <Checks legend="Maquininhas">{terminals.map(t => <Check key={t.id} checked={fields.terminalIds.includes(t.id)}
      change={on => set({ terminalIds: toggle(fields.terminalIds, t.id, on) })}>{t.name}{t.state !== "active" && " (desativada)"}</Check>)}</Checks>}
    {usesTerminal(fields.category) && <Check checked={fields.terminalRequired} change={terminalRequired => set({ terminalRequired })}>Exigir a escolha da maquininha</Check>}
    {fields.terminalRequired && !fields.terminalIds.length && <p className="text-warning">Sem uma maquininha marcada, não será possível receber nesta forma.</p>}
    {!own && <AccountChoice settings={settings} value={fields.accountId} change={accountId => set({ accountId })} none="Sem conta" />}
    <Check checked={fields.confirm} change={confirm => set({ confirm })}>Exigir confirmação de que o valor foi conferido</Check>
    {settings.roles.length > 0 && <Checks legend={fields.roleIds.length ? "Só estas funções podem registrar, além de Gerente" : "Todas as funções podem registrar"}>
      {settings.roles.map(r => <Check key={r.id} checked={fields.roleIds.includes(r.id)} change={on => set({ roleIds: toggle(fields.roleIds, r.id, on) })}>{r.name}</Check>)}</Checks>}
    <Field label="Observações internas" value={fields.notes} multiline minRows={2} input={{ maxLength: 500 }} onChange={e => set({ notes: e.target.value })} />
    {error && <p role="alert" className="m-0 text-danger">{error}</p>}
    <Button type="submit" variant="contained" color="primary" disabled={busy || invalid}>{busy ? "Salvando…" : row ? "Salvar alterações" : "Criar forma de pagamento"}</Button>
  </form>
}

function CopyForm({ row, busy, error, run, close }: FormProps & { row: MethodSettings }) {
  const [name, setName] = useState("")
  return <form className="grid gap-4" onSubmit={async event => { event.preventDefault(); if (await run({ action: "duplicateMethod", id: row.id, name: name.trim() })) close() }}>
    <Field label="Nome da cópia" required autoFocus value={name} input={{ maxLength: 40, autoComplete: "off" }} onChange={e => setName(e.target.value)} />
    <p>Copia categoria, maquininhas, conta e taxas de {row.name}. Começa desativada.</p>
    {error && <p role="alert" className="m-0 text-danger">{error}</p>}
    <Button type="submit" variant="contained" color="primary" disabled={busy || name.trim().length < 2}>Duplicar</Button>
  </form>
}

function TerminalForm({ row, settings, busy, error, run, close }: FormProps & { row?: TerminalSettings }) {
  const [fields, setFields] = useState(() => ({ name: row?.name ?? "", provider: row?.provider ?? "", identifier: row?.identifier ?? "", notes: row?.notes ?? "", accountId: row?.accountId ?? null, methodIds: row?.methodIds ?? [] }))
  const set = (part: Partial<typeof fields>) => setFields(old => ({ ...old, ...part }))
  const methods = settings.methods.filter(m => usesTerminal(m.category) && (m.state !== "archived" || fields.methodIds.includes(m.id)))
  return <form className="grid gap-4" onSubmit={async event => {
    event.preventDefault()
    if (await run({ action: "saveTerminal", id: row?.id, version: row?.version, fields })) close()
  }}>
    <Field label="Nome" required value={fields.name} placeholder="Ex.: Stone 01" input={{ maxLength: 40, autoComplete: "off" }} onChange={e => set({ name: e.target.value })} />
    <div className={formRow}>
      <Field label="Operadora" value={fields.provider} input={{ maxLength: 40, autoComplete: "off" }} onChange={e => set({ provider: e.target.value })} />
      <Field label="Identificação" value={fields.identifier} placeholder="Ex.: número de série" input={{ maxLength: 60, autoComplete: "off" }} onChange={e => set({ identifier: e.target.value })} />
    </div>
    <Checks legend="Formas aceitas">{methods.map(m => <Check key={m.id} checked={fields.methodIds.includes(m.id)} change={on => set({ methodIds: toggle(fields.methodIds, m.id, on) })}>{m.name}{m.state === "inactive" && " (desativada)"}</Check>)}</Checks>
    <AccountChoice settings={settings} value={fields.accountId} change={accountId => set({ accountId })} none="A da forma de pagamento" />
    <Field label="Observações internas" value={fields.notes} multiline minRows={2} input={{ maxLength: 500 }} onChange={e => set({ notes: e.target.value })} />
    {error && <p role="alert" className="m-0 text-danger">{error}</p>}
    <Button type="submit" variant="contained" color="primary" disabled={busy || fields.name.trim().length < 2}>{busy ? "Salvando…" : row ? "Salvar alterações" : "Cadastrar maquininha"}</Button>
  </form>
}

function AccountForm({ row, busy, error, run, close }: FormProps & { row?: AccountSettings }) {
  const [fields, setFields] = useState(() => ({ name: row?.name ?? "", institution: row?.institution ?? "", notes: row?.notes ?? "" }))
  return <form className="grid gap-4" onSubmit={async event => { event.preventDefault(); if (await run({ action: "saveAccount", id: row?.id, version: row?.version, fields })) close() }}>
    <Field label="Nome" required value={fields.name} placeholder="Ex.: Pix principal" input={{ maxLength: 40, autoComplete: "off" }} onChange={e => setFields({ ...fields, name: e.target.value })} />
    <Field label="Banco ou instituição" value={fields.institution} input={{ maxLength: 40, autoComplete: "off" }} onChange={e => setFields({ ...fields, institution: e.target.value })} />
    <Field label="Observações internas" value={fields.notes} multiline minRows={2} hint="Não anote senhas nem dados de cartão." input={{ maxLength: 500 }} onChange={e => setFields({ ...fields, notes: e.target.value })} />
    {error && <p role="alert" className="m-0 text-danger">{error}</p>}
    <Button type="submit" variant="contained" color="primary" disabled={busy || fields.name.trim().length < 2}>{busy ? "Salvando…" : row ? "Salvar alterações" : "Cadastrar conta"}</Button>
  </form>
}

/** Fees of one method: its own rule and, for each terminal that accepts it, an optional replacement. */
function FeeForm({ row, settings, busy, error, run }: FormProps & { row: MethodSettings }) {
  const { today } = settings, fees = settings.fees ?? []
  const terminals = settings.terminals.filter(t => t.methodIds.includes(row.id) && t.state !== "archived")
  const [scope, setScope] = useState("method")
  const terminalId = scope === "method" ? null : scope
  const [percent, setPercent] = useState("")
  const [fixed, setFixed] = useState("")
  const [delay, setDelay] = useState("1")
  const [business, setBusiness] = useState(true)
  const [refundable, setRefundable] = useState(false)
  const [from, setFrom] = useState(today)
  const inForce = ruleInForce(fees, row.id, terminalId, today)
  const own = fees.filter(f => f.methodId === row.id && f.terminalId === terminalId)
  const replaced = terminalId && inForce?.terminalId === terminalId
  const upcoming = own.filter(f => f.effectiveFrom > today).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.id - b.id)
  const units = percent ? percentUnits(percent) : 0, fixedUnits = fixed ? cents(fixed) : 0
  const settlementDays = /^\d{1,3}$/.test(delay) && Number(delay) <= 365 ? Number(delay) : null
  const invalid = units === null || fixedUnits === null || settlementDays === null || (!percent && !fixed) || from < today
  const example = invalid ? null : feeOf(10_000, { percent: units, fixedCents: fixedUnits })
  return <form className="grid gap-4" onSubmit={async event => {
    event.preventDefault()
    if (!invalid && await run({ action: "addFee", methodId: row.id, terminalId, effectiveFrom: from,
      rule: { percent: percent || "0", fixed: fixed || "0", settlementDays, businessDays: business, refundable } })) { setPercent(""); setFixed("") }
  }}>
    {terminals.length > 0 && <ChoiceGroup label="Taxa de" value={scope} change={setScope} maxButtons={6} options={[["method", "Todas as maquininhas"] as const, ...terminals.map(t => [t.id, t.name] as const)]} />}
    <div>
      <div className={ledgerLine}><span>Em vigor{terminalId && !replaced && <small className="block text-muted">Da forma de pagamento</small>}</span><b>{inForce ? ruleText(inForce) : "Não cadastrada"}</b></div>
      {inForce && inForce.refundable && <div className={ledgerLine}><span>Em devoluções</span><b>Operadora devolve a parte percentual</b></div>}
      {upcoming.map(f => <div key={f.id} className={ledgerLine}><span>A partir de {dateLabel(f.effectiveFrom)}<small className="block text-muted">{ruleText(f)}</small></span>
        <Button type="button" color="error" disabled={busy} onClick={() => void run({ action: "removeFee", id: f.id })}>Cancelar</Button></div>)}
    </div>
    {replaced && <Button type="button" disabled={busy} onClick={() => void run({ action: "addFee", methodId: row.id, terminalId, effectiveFrom: today, rule: null })}>Voltar à taxa da forma de pagamento</Button>}
    <h3 className="m-0">Nova taxa</h3>
    <div className={formRow}>
      <Field label="Percentual (%)" value={percent} placeholder="0" input={{ inputMode: "decimal", maxLength: 8 }} error={units === null} hint={units === null && "De 0 a 100, com até quatro casas."} onChange={e => setPercent(e.target.value)} />
      <Field label="Fixa por transação (R$)" value={fixed} placeholder="0,00" input={{ inputMode: "decimal", maxLength: 8 }} error={fixedUnits === null} onChange={e => setFixed(e.target.value)} />
    </div>
    <div className={formRow}>
      <div className="grid min-w-0 content-start gap-2"><Field label="Prazo do repasse (dias)" value={delay} input={{ inputMode: "numeric", maxLength: 3 }} error={settlementDays === null} onChange={e => setDelay(e.target.value)} />
        <QuickFill label="Preencher repasse" options={[["0", "Na hora"], ["1", "1 dia"], ["14", "14 dias"], ["30", "30 dias"]]} value={delay} choose={setDelay} /></div>
      <ChoiceGroup label="Contar" value={business ? "business" : "calendar"} change={value => setBusiness(value === "business")} options={[["business", "Dias úteis"], ["calendar", "Dias corridos"]]} />
    </div>
    <Field type="date" label="Começa em" value={from} input={{ min: today, max: addDays(today, 730) }} error={from < today} onChange={e => setFrom(e.target.value)} />
    <Check checked={refundable} change={setRefundable}>Operadora devolve a taxa percentual em devoluções</Check>
    {example !== null && settlementDays !== null && <div role="status">
      <div className={ledgerLine}><span>Venda de R$ 100,00 em {dateLabel(from)}</span><b>Taxa {money(example / 100)}</b></div>
      <div className={ledgerLine}><span>Repasse em {dateLabel(settlementDay(from, settlementDays, business))}</span><b>{money((10_000 - example) / 100)}</b></div>
    </div>}
    <p>Recebimentos já registrados mantêm a taxa de quando foram feitos.</p>
    {error && <p role="alert" className="m-0 text-danger">{error}</p>}
    <Button type="submit" variant="contained" color="primary" disabled={busy || invalid}>{busy ? "Salvando…" : from > today ? "Agendar taxa" : "Salvar taxa"}</Button>
  </form>
}

type RowProps = { title: ReactNode; detail: (string | false | null | undefined)[]; warning?: string; state: State; name: string; disabled: boolean; edit: () => void
  change: (state: State) => void; archivable?: boolean; before?: ReactNode; actions?: ReactNode; more?: ReactNode }

function Row({ title, detail, warning, state, name, disabled, edit, change, archivable = true, before, actions, more }: RowProps) {
  return <li className={`${managementRow} border-t first:!pt-3`}>
    <div className="min-w-0 flex-1 basis-60">
      <b className="flex items-center gap-2">{title}</b>
      <small>{detail.filter(Boolean).join(" · ")}</small>
      {warning && <small className="!text-warning">{warning}</small>}
    </div>
    <div className="flex flex-wrap gap-3 max-[760px]:w-full max-[760px]:gap-2 max-[760px]:[&>button]:flex-auto">
      {before}
      {state !== "archived" && <Button aria-label={"Editar " + name} disabled={disabled} onClick={edit}>Editar</Button>}
      {actions}
      {state === "archived" ? <Button color="success" aria-label={"Restaurar " + name} disabled={disabled} onClick={() => change("inactive")}>Restaurar</Button>
        : <Button color={state === "active" ? "inherit" : "success"} aria-label={(state === "active" ? "Desativar " : "Ativar ") + name} disabled={disabled}
          onClick={() => change(state === "active" ? "inactive" : "active")}>{state === "active" ? "Desativar" : "Ativar"}</Button>}
    </div>
    {state !== "archived" && (more || archivable) && <details className="w-full"><summary className={summaryClass} aria-label={"Mais ações para " + name}>Mais ações</summary>
      <div className="flex flex-wrap justify-between gap-3 pb-2">{more}
        {archivable && <Button color="error" className="ml-auto" aria-label={"Arquivar " + name} disabled={disabled} onClick={() => {
          if (window.confirm("Arquivar “" + name + "”? O histórico é mantido.")) change("archived") }}>Arquivar</Button>}</div></details>}
  </li>
}

const tabs = [["methods", "Formas"], ["terminals", "Maquininhas"], ["accounts", "Contas"], ["preview", "Prévia"], ["gifts", "Cortesia"]] as const
type Tab = typeof tabs[number][0]

/** The buttons the cashier will see, from the settings on screen. */
function Preview({ settings }: { settings: PaymentSettings }) {
  const [source, setSource] = useState<keyof typeof sourceLabels>("Counter")
  const [orderType, setType] = useState<keyof typeof typeLabels>("Pickup")
  const [value, setValue] = useState("")
  const methods = settings.methods.filter(m => m.state === "active" && fits(m, { source, orderType })).map((m): MethodInfo => ({ ...m, active: true, pickTerminal: m.terminalRequired,
    terminals: settings.terminals.filter(t => t.state === "active" && m.terminalIds.includes(t.id)).map(({ id, name }) => ({ id, name })) }))
  const restricted = methods.filter(m => m.roleIds.length).map(m => m.name)
  return <div className="mt-4 grid gap-4">
    <ChoiceGroup label="Canal" value={source} change={setSource} options={Object.entries(sourceLabels) as [typeof source, string][]} />
    <ChoiceGroup label="Tipo" value={orderType} change={setType} options={Object.entries(typeLabels) as [typeof orderType, string][]} />
    <div className="max-w-[520px] rounded-md border border-solid border-rule p-4">
      {methods.length ? <MethodPicker key={source + orderType} label="Forma de pagamento" methods={methods} value={value} change={setValue} /> : <p role="alert">Nenhuma forma de pagamento aceita este pedido.</p>}
    </div>
    {restricted.length > 0 && <small>Só para algumas funções: {restricted.join(", ")}</small>}
  </div>
}

/** Gestão → Formas de pagamento. */
export default function PaymentsPanel({ online, refresh }: { online: boolean; refresh: number }) {
  const { payments, staff } = useLive()
  const seesFees = permissions(staff!)["payments.fees"]
  const [settings, setSettings] = useState<PaymentSettings>()
  const [tab, setTab] = useState<Tab>("methods")
  const [editing, setEditing] = useState<Editing>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [failed, setFailed] = useState(false)
  // The live version changes when another screen saves, so this list is never an old one.
  useEffect(() => {
    if (!online || busy) return
    const controller = new AbortController()
    request<PaymentSettings>("/api/payments", { signal: controller.signal }).then(data => { if (!controller.signal.aborted) { setSettings(data); setFailed(false) } })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [online, busy, refresh, payments?.version])
  const run: Run = async command => {
    if (busy || !online) return false
    setBusy(true)
    setError("")
    try {
      setSettings((await request<{ settings: PaymentSettings }>("/api/payments", { method: "POST", body: JSON.stringify(command) })).settings)
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar.")
      return false
    } finally { setBusy(false) }
  }
  if (!settings) return failed ? <Notice severity="error">Falha ao carregar as formas de pagamento.</Notice> : <Loading>Carregando formas de pagamento…</Loading>
  const { methods, terminals, accounts, fees, today } = settings
  const disabled = busy || !online || failed
  const open = (next: Editing) => { setError(""); setEditing(next) }
  const close = () => { setEditing(undefined); setError("") }
  const inUse = methods.filter(m => m.state !== "archived")
  const move = (index: number, by: number) => {
    const ids = inUse.map(m => m.id)
    ids.splice(index + by, 0, ...ids.splice(index, 1))
    void run({ action: "orderMethods", ids })
  }
  const feeOfMethod = (m: MethodSettings) => { const rule = fees && external(m.category) && ruleInForce(fees, m.id, null, today); return rule ? ruleText(rule) : fees && external(m.category) && "Taxa não cadastrada" }
  const accountName = (id: string | null) => accounts.find(a => a.id === id)?.name
  const methodRow = (m: MethodSettings, index?: number) => <Row key={m.id} name={m.name} title={<><PaymentIcon name={m.icon} />{m.name}</>} state={m.state} disabled={disabled}
    detail={[stateText[m.state], categories[m.category] !== m.name && categories[m.category], feeOfMethod(m), accountName(m.accountId)]}
    warning={m.state === "active" && m.terminalRequired && !terminals.some(t => t.state === "active" && m.terminalIds.includes(t.id)) ? "Exige maquininha, mas nenhuma em uso aceita esta forma" : undefined}
    edit={() => open({ kind: "method", row: m })} change={state => void run({ action: "methodState", id: m.id, version: m.version, state })} archivable={external(m.category)}
    before={index !== undefined && <div className="flex gap-2">
      <Button className="min-w-12" aria-label={"Subir " + m.name} disabled={disabled || index === 0} onClick={() => move(index, -1)}>↑</Button>
      <Button className="min-w-12" aria-label={"Descer " + m.name} disabled={disabled || index === inUse.length - 1} onClick={() => move(index, 1)}>↓</Button></div>}
    actions={seesFees && external(m.category) && m.state !== "archived" && <Button aria-label={"Taxas de " + m.name} disabled={disabled} onClick={() => open({ kind: "fees", row: m })}>Taxas</Button>}
    more={external(m.category) && <Button aria-label={"Duplicar " + m.name} disabled={disabled} onClick={() => open({ kind: "copy", row: m })}>Duplicar</Button>} />
  const terminalRow = (t: TerminalSettings) => <Row key={t.id} name={t.name} title={t.name} state={t.state} disabled={disabled}
    detail={[stateText[t.state], t.machineId && "Cobrança automática ligada", t.provider, t.identifier, t.methodIds.map(id => methods.find(m => m.id === id)?.name).join(", ") || "Nenhuma forma marcada", accountName(t.accountId)]}
    edit={() => open({ kind: "terminal", row: t })} actions={t.state !== "archived" && <Button aria-label={"Cobrança automática em " + t.name} disabled={disabled} onClick={() => open({ kind: "machine", row: t })}>Cobrança automática</Button>} change={state => void run({ action: "terminalState", id: t.id, version: t.version, state })} />
  const accountRow = (a: AccountSettings) => <Row key={a.id} name={a.name} title={a.name} state={a.state} disabled={disabled}
    detail={[stateText[a.state], a.institution, [...methods, ...terminals].filter(r => r.accountId === a.id && r.state !== "archived").map(r => r.name).join(", ") || "Sem uso"]}
    edit={() => open({ kind: "account", row: a })} change={state => void run({ action: "accountState", id: a.id, version: a.version, state })} />
  const list = <T extends { state: State }>(rows: T[], label: string, draw: (row: T, index?: number) => ReactNode, empty: string, ordered = false) => {
    const current = rows.filter(r => r.state !== "archived"), archived = rows.filter(r => r.state === "archived")
    return <>
      {current.length ? <ul className="m-0 list-none p-0" aria-label={label}>{current.map((r, i) => draw(r, ordered ? i : undefined))}</ul> : <p>{empty}</p>}
      {archived.length > 0 && <details className="mt-4"><summary className={summaryClass}>Arquivadas ({archived.length})</summary><ul className="m-0 list-none p-0">{archived.map(r => draw(r))}</ul></details>}
    </>
  }
  const add = { methods: ["Nova forma", { kind: "method" }], terminals: ["Nova maquininha", { kind: "terminal" }], accounts: ["Nova conta", { kind: "account" }] } as const satisfies Partial<Record<Tab, readonly [string, Editing]>>
  const adding = tab in add ? add[tab as keyof typeof add] : undefined
  const form: FormProps = { settings, busy: disabled, error, run, close }
  // The open fees read the list again after each change.
  const current = editing?.kind === "fees" ? methods.find(m => m.id === editing.row.id) : undefined
  return <section className={managementPanel}>
    <div className={managementRow}>
      <Typography variant="h2">Formas de pagamento</Typography>
      {adding && <Button variant="contained" color="primary" disabled={disabled} onClick={() => open(adding[1])}>{adding[0]}</Button>}
    </div>
    <FilterGroup label="Configurações de pagamento" className="my-3">{tabs.map(([key, label]) => <FilterButton key={key} pressed={tab === key} onClick={() => { setTab(key); setError("") }}>{label}</FilterButton>)}</FilterGroup>
    {failed && <Notice severity="error">Falha ao atualizar. A lista pode estar desatualizada.</Notice>}
    {error && !editing && <Notice severity="error">{error}</Notice>}
    {tab === "methods" && <>
      {list(methods, "Formas em uso", methodRow, "Nenhuma forma cadastrada.", true)}
    </>}
    {tab === "terminals" && list(terminals, "Maquininhas", terminalRow, "Nenhuma maquininha cadastrada.")}
    {tab === "accounts" && list(accounts, "Contas de recebimento", accountRow, "Nenhuma conta cadastrada. O cadastro só identifica o destino do dinheiro, sem conexão com o banco.")}
    {tab === "preview" && <Preview settings={settings} />}
    {tab === "gifts" && <div className="mt-4 grid gap-3">
      <div className={managementRow}><div><b>Cortesias {settings.courtesies ? "ativadas" : "desativadas"}</b><small>Exige motivo e a permissão Autorizar cortesias, ou o PIN de quem a tem.</small></div>
        <Button color={settings.courtesies ? "error" : "success"} disabled={disabled} onClick={() => void run({ action: "courtesies", enabled: !settings.courtesies })}>{settings.courtesies ? "Desativar cortesias" : "Ativar cortesias"}</Button></div>
    </div>}
    {editing?.kind === "method" && <Dialog title={editing.row ? "Editar " + editing.row.name : "Nova forma de pagamento"} busy={busy} close={close}><MethodForm {...form} row={editing.row} /></Dialog>}
    {editing?.kind === "copy" && <Dialog title={"Duplicar " + editing.row.name} busy={busy} close={close}><CopyForm {...form} row={editing.row} /></Dialog>}
    {editing?.kind === "terminal" && <Dialog title={editing.row ? "Editar " + editing.row.name : "Nova maquininha"} busy={busy} close={close}><TerminalForm {...form} row={editing.row} /></Dialog>}
    {editing?.kind === "machine" && <Dialog title={"Cobrança automática · " + editing.row.name} busy={false} close={close}><MachineConnect row={editing.row} settings={settings} online={online} saved={setSettings} close={close} /></Dialog>}
    {editing?.kind === "account" && <Dialog title={editing.row ? "Editar " + editing.row.name : "Nova conta de recebimento"} busy={busy} close={close}><AccountForm {...form} row={editing.row} /></Dialog>}
    {current && <Dialog title={"Taxas · " + current.name} busy={busy} close={close}><FeeForm {...form} row={current} /></Dialog>}
  </section>
}
