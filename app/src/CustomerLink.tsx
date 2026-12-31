import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { type Address, type Customer, type RememberMode } from "./customers"
import type { RestaurantOrder } from "./domain"
import { changeBlocks } from "./shortcuts"
import type { Repeated } from "./sale"
import { menuLabel, money } from "./ticketLabels"
import { Field } from "./ui"
import { checkLabel } from "./styles"

const pressed = "aria-pressed:border-ok aria-pressed:bg-ok aria-pressed:text-white"

/** Offers appear below the phone being typed, often behind the action bar or the on-screen keyboard. */
const reveal = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest" })

/** Offer the saved profile for the phone just typed. */
export function PhoneMatch({ customer, others = [], use, disabled }: { customer: Customer; others?: Customer[]; use: (customer: Customer) => void; disabled?: boolean }) {
  // Several people at one number: whoever is calling says who they are.
  if (others.length) return <div ref={reveal} role="group" aria-label="Quem está pedindo?" className="grid gap-2 rounded-md border border-solid border-ok bg-[#e5f4e9] p-3 [overflow-wrap:anywhere]">
    <strong>Quem está pedindo?</strong>
    {[customer, ...others].map(c => <Button type="button" key={c.id} disabled={disabled} className="min-h-12 justify-start text-left" onClick={() => use(c)}>{c.name}</Button>)}
  </div>
  const count = customer.addresses.length
  return <div ref={reveal} role="status" className="grid gap-2 rounded-md border border-solid border-ok bg-[#e5f4e9] p-3 [overflow-wrap:anywhere]">
    <span>Telefone já cadastrado · <strong>{customer.name}</strong>
      {" · "}{count === 0 ? "sem endereço salvo" : count === 1 ? "1 endereço salvo" : `${count} endereços salvos`}</span>
    <Button type="button" variant="contained" color="primary" disabled={disabled} onClick={() => use(customer)}>Usar cadastro</Button>
  </div>
}

/** What one line of an earlier order had of its own: "Sem cebola, + 1× Bacon". */
function lineChanges(line: RestaurantOrder["lines"][number]) {
  return [...changeBlocks({ ...line, productId: line.productId ?? "", changes: line.changes ?? {} }, line.parts ?? []).map(({ name, changes }) => (name ? name + ": " : "") + changes.join(", ")),
    line.notes?.trim() && "Obs.: " + line.notes.trim()].filter(Boolean).join(" · ")
}

/** The customer's last orders and the most repeated one, one tap each to bring back at today's prices. */
export function RepeatOrders({ orders, repeat, disabled, offer }: {
  /** today: the items at current prices, and what can no longer be made as it was. */
  orders: { order: RestaurantOrder; times: number; today?: { subtotal: number; before: number; problems: string[] } }[]; repeat: (order: RestaurantOrder) => void; disabled?: boolean
  /** Appears while the operator types the phone, so it scrolls into view. */
  offer?: boolean
}) {
  if (!orders.length) return null
  return <div ref={offer ? reveal : undefined} role="group" aria-label="Repetir pedido" className="grid gap-2">
    {orders.map(({ order, times, today }) => <Button type="button" key={order.id} disabled={disabled} aria-label={"Repetir pedido #" + order.number}
      className="flex min-h-14 items-center justify-between gap-3 border-ok text-left [overflow-wrap:anywhere]" onClick={() => repeat(order)}>
      <span className="grid min-w-0 gap-0.5">{order.lines.map((line, index) => { const changes = lineChanges(line); return <span key={index}>{line.quantity}× {menuLabel(line.name)}
        {changes && <small className="block font-normal text-muted">{changes}</small>}</span> })}
        <small className="block font-normal text-muted">#{order.number} · {new Date(order.createdAt).toLocaleDateString("pt-BR")} · {money(order.total)}{times > 1 && " · pedido " + times + " vezes"}</small>
        {today && today.subtotal !== today.before && !today.problems.length && <small className="font-semibold">Itens hoje · {money(today.before)} → {money(today.subtotal)}</small>}
        {today?.problems.map(text => <small key={text} className="font-semibold text-danger">{text}</small>)}</span>
      <strong className="shrink-0 text-ok">Repetir</strong>
    </Button>)}
  </div>
}

/** What changed since the repeated or recovered order, above its items. */
export function RepeatNotice({ repeated, dismiss }: { repeated: Repeated; dismiss: () => void }) {
  const { number, shortcut, before, now, unavailable, flags, address, otherAddress, warnings = [] } = repeated
  const attention = unavailable.length > 0 || flags.length > 0 || warnings.length > 0 || otherAddress
  return <div role={attention ? "alert" : "status"} className={`mb-3 flex items-start justify-between gap-2 rounded-md border border-solid p-3 [overflow-wrap:anywhere] ${attention ? "border-danger bg-[#fff0e8]" : "border-ok bg-[#e5f4e9]"}`}>
    <div className="grid min-w-0 gap-1">
      <strong>{number ? "Repetido do #" + number : shortcut ? "Confira a combinação" : "Pedido recuperado"}{before !== now && !unavailable.length && <> · itens {money(before)} → {money(now)}</>}</strong>
      {unavailable.length > 0 && <strong className="text-danger">Indisponível, ficou de fora: {unavailable.join(", ")}</strong>}
      {flags.length > 0 && <span className="text-danger">{flags.length === 1 ? "1 item com opções para conferir" : flags.length + " itens com opções para conferir"}</span>}
      {warnings.map(text => <strong key={text} className="text-danger">{text}</strong>)}
      {address && <span className={otherAddress ? "font-semibold text-danger" : ""}>{otherAddress ? "Endereço diferente do pedido anterior: " : "Entrega em "}{address}</span>}
    </div>
    <Button type="button" variant="text" className="-my-2 -mr-2 shrink-0 text-[1.4rem] leading-none" aria-label="Dispensar aviso" onClick={dismiss}>×</Button>
  </div>
}

/** Saved addresses as large tappable rows. The pressed row is the one in use. */
export function SavedAddresses({ title, addresses, selected, choose, other, disabled }: {
  title: string; addresses: Address[]; selected: (address: Address, index: number) => boolean
  choose: (address: Address, index: number) => void; other?: { pressed: boolean; choose: () => void }; disabled?: boolean
}) {
  if (!addresses.length && !other) return null
  return <div role="group" aria-label={title} className="grid gap-2">
    <span className="font-semibold">{title}</span>
    {addresses.map((a, i) => <Button type="button" key={i} disabled={disabled} aria-pressed={selected(a, i)}
      className={`flex min-h-14 flex-col items-start gap-0.5 text-left normal-case [overflow-wrap:anywhere] ${pressed}`}
      onClick={() => choose(a, i)}>
      <strong>{a.label}</strong>
      <span>{a.address}</span>
      {(a.reference || a.point) && <small>{[a.reference, a.point && "Ponto no mapa salvo"].filter(Boolean).join(" · ")}</small>}
    </Button>)}
    {other && <Button type="button" disabled={disabled} aria-pressed={other.pressed} className={pressed} onClick={other.choose}>Outro endereço</Button>}
  </div>
}

const modeLabels: Record<RememberMode, (name: string) => string> = {
  new: () => "Salvar cliente para os próximos pedidos",
  add: name => `Adicionar este endereço ao cadastro de ${name}`,
  update: () => "Atualizar a referência e o ponto do endereço salvo",
}

/** Save the customer with the order. The server writes the profile in the order's transaction. */
export function RememberCustomer({ mode, name, on, label, suggested, used, change, problem, disabled }: {
  mode: RememberMode; name: string; on: boolean; label: string; suggested: string; used: string[]
  change: (next: { on: boolean; label: string }) => void; problem?: string; disabled?: boolean
}) {
  const chips = ["Casa", "Trabalho"].filter(chip => !used.includes(chip.toLowerCase()))
  return <div className="grid gap-2 rounded-md border border-solid border-rule p-3">
    <label className={checkLabel}>
      <Checkbox color="success" checked={on} disabled={disabled} onChange={e => change({ on: e.target.checked, label })} />
      {modeLabels[mode](name)}
    </label>
    {on && mode !== "update" && <>
      <Field label="Nome do endereço" value={label} placeholder={suggested} disabled={disabled} input={{ maxLength: 40, enterKeyHint: "done" }}
        hint={!label.trim() && `Em branco salva como “${suggested}”.`} onChange={e => change({ on, label: e.target.value })} />
      {!!chips.length && <div className="flex flex-wrap gap-2 [&_button]:flex-[1_1_120px]">
        {chips.map(chip => <Button type="button" key={chip} disabled={disabled} aria-pressed={label.trim() === chip} className={pressed}
          onClick={() => change({ on, label: chip })}>{chip}</Button>)}
      </div>}
    </>}
    {on && problem && <p role="alert" className="m-0 text-danger">{problem}</p>}
  </div>
}
