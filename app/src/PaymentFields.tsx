import { useId, useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import type { PaidWith } from "./cash"
import PaymentIcon from "./PaymentIcon"
import type { MethodInfo } from "./payments"
import { ChoiceGroup } from "./ui"
import { money } from "./ticketLabels"

/** Methods shown before "Mais formas". The managers' order decides which. */
const direct = 6
const tile = "min-h-14 justify-start gap-2 px-3 text-left normal-case leading-tight [overflow-wrap:anywhere] aria-pressed:border-pressed aria-pressed:bg-pressed aria-pressed:text-white disabled:opacity-60 disabled:aria-pressed:opacity-100"

/** Payment methods as buttons, all visible up to six. More than that opens in place, below the common ones. */
export function MethodPicker({ label, methods, value, change, detail, disabled, children, compact }: {
  label: string; methods: MethodInfo[]; value: string; change: (id: string) => void
  detail?: (method: MethodInfo) => string; disabled?: boolean; children?: ReactNode; compact?: boolean
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const long = methods.length > direct
  // Five and the button that shows the rest keep the same six places.
  const common = long ? methods.slice(0, direct - 1) : methods
  const rest = methods.slice(common.length)
  // A choice made among the others stays in sight.
  const shown = open || !long ? methods : [...common, ...rest.filter(m => m.id === value)]
  return <div role="group" aria-labelledby={id} className="grid gap-2">
    <span id={id} className="font-semibold">{label}</span>
    <div className={compact ? "grid grid-cols-[repeat(auto-fit,minmax(min(100%,108px),1fr))] gap-2 [&>button]:min-h-12 [&>button]:gap-1 [&>button]:px-1.5"
      : "grid grid-cols-[repeat(auto-fit,minmax(min(100%,132px),1fr))] gap-2"}>
      {shown.map(m => <Button type="button" key={m.id} disabled={disabled} aria-pressed={value === m.id} className={tile}
        onClick={() => { if (value !== m.id) change(m.id) }}>
        <PaymentIcon name={m.icon} /><span className="grid"><strong>{m.name}</strong>{detail && <small className="font-normal">{detail(m)}</small>}</span></Button>)}
      {long && <Button type="button" className="min-h-14" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>{open ? "Menos formas" : `Mais formas (${rest.length})`}</Button>}
      {children}
    </div>
  </div>
}

/** Which card machine took the money. Shown only when there is a choice, and required only when it changes something. */
export function TerminalChoice({ method, value, change, label = "Maquininha" }: { method: MethodInfo; value?: string; change: (id: string) => void; label?: string }) {
  if (method.terminals.length < 2) return null
  return <ChoiceGroup label={label + (method.pickTerminal ? "" : " (opcional)")} maxButtons={6} placeholder="Escolha a maquininha" value={value ?? ""} change={change}
    options={method.terminals.map(t => [t.id, t.name] as const)} />
}

/** The only terminal is taken without asking. */
export const withTerminal = (method?: MethodInfo, terminalId?: string) =>
  method?.terminals.some(t => t.id === terminalId) ? terminalId : method?.terminals.length === 1 ? method.terminals[0].id : undefined

/** What is missing before this method can be recorded. */
export function payingIssue(method: MethodInfo | undefined, value: Omit<PaidWith, "method">) {
  if (!method) return "Escolha a forma de pagamento."
  if (method.pickTerminal && !withTerminal(method, value.terminalId)) return method.terminals.length ? "Escolha a maquininha." : "Nenhuma maquininha aceita " + method.name + "."
  return method.confirm && !value.confirmed ? "Confirme o recebimento." : ""
}

/** What goes to the server: the choice and the version of the settings behind the button. */
export const paidWith = (method: MethodInfo, value: Omit<PaidWith, "method">): PaidWith => ({ method: method.id, methodVersion: method.version,
  terminalId: withTerminal(method, value.terminalId), confirmed: method.confirm ? value.confirmed : undefined })

const guidance = (method: MethodInfo) => method.category === "pix" || method.category === "transfer" ? "no banco"
  : method.category === "wallet" ? "no aplicativo" : "na maquininha"

/** Terminal and confirmation for one method. Cash and Fiado have their own fields. */
export function MethodDetails({ method, value, update, amountCents }: {
  method: MethodInfo; value: Omit<PaidWith, "method">; update: (value: Omit<PaidWith, "method">) => void
  /** A split in progress has no amount to verify until a valid part is entered. */
  amountCents?: number | null
}) {
  const issue = method.pickTerminal && !method.terminals.length
  return <>
    <TerminalChoice method={method} value={value.terminalId} change={terminalId => update({ ...value, terminalId })} />
    {issue && <p role="alert" className="text-danger">Nenhuma maquininha em uso aceita {method.name}. Escolha outra forma ou avise o gerente.</p>}
    {method.confirm ? <label className="flex min-h-12 cursor-pointer items-center gap-1 font-semibold">
      <Checkbox color="success" disabled={amountCents === null} checked={!!value.confirmed} onChange={e => update({ ...value, confirmed: e.target.checked })} />
      Conferi {amountCents == null ? "o valor" : money(amountCents / 100)} em {method.name}
    </label> : method.category !== "cash" && method.category !== "customerCredit" && <p>Confirme o recebimento {guidance(method)} antes de registrar.</p>}
  </>
}
