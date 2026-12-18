import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { type Address, type Customer, type RememberMode } from "./customers"
import { Field } from "./ui"
import { checkLabel } from "./styles"

const pressed = "aria-pressed:border-ok aria-pressed:bg-ok aria-pressed:text-white"

/** Offer the saved profile for the phone just typed. */
export function PhoneMatch({ customer, use, disabled }: { customer: Customer; use: () => void; disabled?: boolean }) {
  const count = customer.addresses.length
  return <div role="status" className="grid gap-2 rounded-md border border-solid border-ok bg-[#e5f4e9] p-3 [overflow-wrap:anywhere]">
    <span>Telefone já cadastrado · <strong>{customer.name}</strong>
      {" · "}{count === 0 ? "sem endereço salvo" : count === 1 ? "1 endereço salvo" : `${count} endereços salvos`}</span>
    <Button type="button" variant="contained" color="primary" disabled={disabled} onClick={use}>Usar cadastro</Button>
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
