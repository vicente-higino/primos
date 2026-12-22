import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { changeShortcuts } from "./api"
import { pinLimit, type MenuShortcuts, type ReadyShortcut, type Shortcut, type ShortcutCommand } from "./shortcuts"
import { managementRow, modalHeading } from "./styles"
import { money } from "./ticketLabels"
import { CloseButton, Field, Modal } from "./ui"

/** One tap adds everything on the card to the order, where each item can still be changed. */
export function ShortcutCard({ shortcut, disabled, add }: { shortcut: ReadyShortcut; disabled: boolean; add: () => void }) {
  const { name, items, flags, unavailable, incomplete, price, orders } = shortcut
  const warnings = [...unavailable.map(text => "Indisponível: " + text), ...flags.map(flag => flag.text)]
  // A name made of the items themselves would only repeat them.
  const named = orders === undefined
  return <Button type="button" disabled={disabled || !items.length} onClick={add}
    className={`grid grid-rows-[auto_1fr_auto_auto] items-start justify-start justify-items-start gap-1 p-3.5 text-left leading-tight [overflow-wrap:anywhere] max-[759px]:p-2.5 ${warnings.length ? "border-danger" : ""}`}>
    {named && <strong>{name}</strong>}
    <span className={`grid gap-1 ${named ? "text-[.92rem] font-normal" : ""}`}>{items.map(({ text, details }, index) => <span key={index}>
      {text}{details && <small className="block font-normal text-muted">{details}</small>}</span>)}</span>
    {warnings.length > 0 && <span className="grid gap-0.5 text-[.88rem] font-semibold text-danger">{warnings.map((text, index) => <span key={index}>{text}</span>)}</span>}
    {items.length > 0 && <span className="mt-2">{incomplete && "A partir de "}{money(price)}{unavailable.length > 0 && <small className="font-normal"> sem o que falta</small>}</span>}
    {items.length > 0 && <small className="font-[650] text-ok">{unavailable.length ? "+ Adicionar o restante" : "+ Adicionar"}{orders !== undefined && <span className="font-normal text-muted"> · {orders} pedidos em 30 dias</span>}</small>}
  </Button>
}

type Props = { online: boolean; done: (list: MenuShortcuts) => void; close: () => void }

function useCommand(done: Props["done"]) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function run(command: ShortcutCommand) {
    if (busy) return false
    setBusy(true)
    setError("")
    try {
      done(await changeShortcuts(command))
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a combinação.")
      return false
    } finally { setBusy(false) }
  }
  return { busy, error, run }
}

/** Names and pins the items of the open order. */
export function PinShortcut({ shortcut, online, done, close }: Props & { shortcut: ReadyShortcut }) {
  const [name, setName] = useState("")
  const { busy, error, run } = useCommand(done)
  const value = name.trim()
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (value.length >= 2 && await run({ action: "pin", name: value,
      lines: shortcut.lines.map(({ productId, name, quantity, changes, notes }) => ({ productId, name, quantity, changes, ...(notes?.trim() ? { notes: notes.trim() } : {}) })) })) close()
  }
  return <Modal aria-labelledby="pin-title" onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <form className="grid gap-4 [overflow-wrap:anywhere]" onSubmit={submit}>
      <div className={modalHeading}>
        <Typography variant="h2" id="pin-title">Fixar combinação</Typography>
        <CloseButton disabled={busy} onClick={close} />
      </div>
      <Field label="Nome" required value={name} placeholder="Ex.: X-duplo com batata" input={{ maxLength: 40, autoComplete: "off", enterKeyHint: "done" }}
        onChange={event => setName(event.target.value)} />
      <ul className="m-0 grid list-none gap-2 p-0" aria-label="Itens da combinação">{shortcut.items.map(({ text, details }, index) =>
        <li key={index}><b>{text}</b>{details && <small className="block text-muted">{details}</small>}</li>)}</ul>
      <strong>Preço de hoje · {money(shortcut.price)}</strong>
      {error && <p role="alert" className="m-0 text-danger">{error}</p>}
      <Button type="submit" variant="contained" color="primary" className="min-h-12" disabled={busy || !online || value.length < 2}>{busy ? "Salvando…" : "Fixar"}</Button>
    </form>
  </Modal>
}

type Pin = Shortcut & { id: number }

function PinRow({ pin, first, last, disabled, move, run }: {
  pin: Pin; first: boolean; last: boolean; disabled: boolean; move: (by: number) => void; run: (command: ShortcutCommand) => Promise<boolean>
}) {
  const [name, setName] = useState<string>()
  const value = name?.trim() ?? ""
  return <li className={`${managementRow} [&_small]:text-muted`}>
    {name === undefined ? <>
      <div><b>{pin.name}</b><small className="block">{pin.lines.map(line => line.quantity + "× " + line.name).join(", ")}</small></div>
      <div className="flex w-full flex-wrap gap-2 [&_button]:min-h-12">
        <Button type="button" className="min-w-12" aria-label={"Subir " + pin.name} disabled={disabled || first} onClick={() => move(-1)}>↑</Button>
        <Button type="button" className="min-w-12" aria-label={"Descer " + pin.name} disabled={disabled || last} onClick={() => move(1)}>↓</Button>
        <Button type="button" aria-label={"Renomear " + pin.name} disabled={disabled} onClick={() => setName(pin.name)}>Renomear</Button>
        <Button type="button" color="error" className="ml-auto" aria-label={"Desafixar " + pin.name} disabled={disabled} onClick={() => {
          if (window.confirm("Desafixar “" + pin.name + "”? Ela sai de Novo pedido em todas as telas.")) void run({ action: "remove", id: pin.id })
        }}>Desafixar</Button>
      </div>
    </> : <form className="grid w-full gap-2" onSubmit={async event => {
      event.preventDefault()
      if (value.length >= 2 && (value === pin.name || await run({ action: "rename", id: pin.id, name: value }))) setName(undefined)
    }}>
      <Field label="Nome" value={name} input={{ maxLength: 40, autoComplete: "off", enterKeyHint: "done" }} onChange={event => setName(event.target.value)} />
      <div className="flex justify-between gap-2 [&_button]:min-h-12">
        <Button type="button" disabled={disabled} onClick={() => setName(undefined)}>Voltar</Button>
        <Button type="submit" variant="contained" color="primary" disabled={disabled || value.length < 2}>Salvar nome</Button>
      </div>
    </form>}
  </li>
}

/** Order, names and removal of the pinned combinations. */
export function ManageShortcuts({ shortcuts, online, done, close }: Props & { shortcuts: Shortcut[] }) {
  const { busy, error, run } = useCommand(done)
  const pins = shortcuts.filter((s): s is Pin => s.id !== undefined)
  return <Modal aria-labelledby="pins-title" onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <div className="grid gap-4 [overflow-wrap:anywhere]">
      <div className={modalHeading}>
        <Typography variant="h2" id="pins-title">Combinações fixadas · {pins.length}/{pinLimit}</Typography>
        <CloseButton disabled={busy} onClick={close} />
      </div>
      {error && <p role="alert" className="m-0 text-danger">{error}</p>}
      {pins.length ? <ul className="m-0 list-none p-0">{pins.map((pin, index) => <PinRow key={pin.id} pin={pin} first={!index} last={index === pins.length - 1}
        disabled={busy || !online} run={run} move={by => {
          const ids = pins.map(p => p.id)
          ids.splice(index + by, 0, ...ids.splice(index, 1))
          void run({ action: "reorder", ids })
        }} />)}</ul> : <p className="m-0">Nenhuma combinação fixada.</p>}
    </div>
  </Modal>
}
