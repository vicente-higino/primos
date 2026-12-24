import { useRef, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { request } from "./api"
import { Field, Modal } from "./ui"

const digits = (value: string) => value.replace(/\D/g, "").slice(0, 8)
const pinInput = { inputMode: "numeric" as const, pattern: "[0-9]*", maxLength: 8, autoComplete: "off" }

/** Sets the personal PIN an employee uses to approve others at the counter, or to record a batch on a kitchen screen. */
export default function PinButton() {
  const [open, setOpen] = useState(false)
  const [secret, setSecret] = useState("")
  const [pin, setPin] = useState("")
  const [repeat, setRepeat] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)
  const password = useRef<HTMLInputElement>(null)
  function close() {
    setOpen(false); setSecret(""); setPin(""); setRepeat(""); setError(""); setDone(false)
  }
  async function save() {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      await request("/api/pin", { method: "POST", body: JSON.stringify({ secret, pin }) })
      setDone(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar o PIN.")
      password.current?.focus()
    } finally {
      setSecret("")
      setBusy(false)
    }
  }
  return <>
    <Button onClick={() => setOpen(true)}>PIN</Button>
    {open && <Modal aria-labelledby="pin-title" onCancel={e => busy ? e.preventDefault() : close()}>
      {done ? <div className="grid gap-4">
        <Typography variant="h2" id="pin-title">PIN salvo</Typography>
        <Button variant="contained" color="primary" autoFocus onClick={close}>Concluir</Button>
      </div> : <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void save() }}>
        <Typography variant="h2" id="pin-title">PIN de aprovação</Typography>
        <p className="text-muted">4 a 8 números, sem sequências.</p>
        <Field label="Sua senha" type="password" autoComplete="current-password" required value={secret} inputRef={password}
          input={{ maxLength: 128 }} onChange={e => setSecret(e.target.value)} />
        <Field label="Novo PIN" type="password" required value={pin} input={pinInput} onChange={e => setPin(digits(e.target.value))} />
        <Field label="Repita o PIN" type="password" required value={repeat} input={pinInput}
          error={repeat.length >= 4 && repeat !== pin} hint={repeat.length >= 4 && repeat !== pin ? "Os PINs não conferem." : undefined}
          onChange={e => setRepeat(digits(e.target.value))} />
        {error && <p role="alert" className="text-danger">{error}</p>}
        <div className="flex flex-wrap justify-end gap-3 max-[660px]:[&_button]:flex-1">
          <Button type="button" disabled={busy} onClick={close}>Cancelar</Button>
          <Button type="submit" variant="contained" color="primary" disabled={busy || !secret || pin.length < 4 || pin !== repeat}>
            {busy ? "Salvando…" : "Salvar PIN"}</Button>
        </div>
      </form>}
    </Modal>}
  </>
}
