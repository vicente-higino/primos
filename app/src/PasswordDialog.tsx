import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { request } from "./api"
import { Field, Modal } from "./ui"

const input = { maxLength: 128, autoCapitalize: "none", spellCheck: false }

/** Lets the signed-in employee change their own password. */
export default function PasswordButton() {
  const [open, setOpen] = useState(false)
  const [secret, setSecret] = useState("")
  const [password, setPassword] = useState("")
  const [repeat, setRepeat] = useState("")
  const [visible, setVisible] = useState(false)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)
  const short = checked && password.length < 8
  const different = checked && password !== repeat
  function clear() {
    setSecret(""); setPassword(""); setRepeat(""); setVisible(false); setChecked(false); setError("")
  }
  function close() {
    clear(); setOpen(false); setDone(false)
  }
  async function save() {
    if (busy) return
    setChecked(true)
    setError("")
    if (password.length < 8 || password !== repeat) return
    setBusy(true)
    try {
      await request("/api/password", { method: "POST", body: JSON.stringify({ secret, password }) })
      clear()
      setDone(true)
    } catch (reason) {
      setSecret("")
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a senha.")
    } finally {
      setBusy(false)
    }
  }
  return <>
    <Button onClick={() => setOpen(true)}>Senha</Button>
    {open && <Modal aria-labelledby="password-title" onCancel={e => busy ? e.preventDefault() : close()}>
      {done ? <div className="grid gap-4">
        <Typography variant="h2" id="password-title">Senha alterada</Typography>
        <p role="status">Suas outras telas foram desconectadas.</p>
        <Button variant="contained" color="primary" onClick={close}>Concluir</Button>
      </div> : <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void save() }}>
        <Typography variant="h2" id="password-title">Alterar senha</Typography>
        <Field label="Senha atual" type="password" autoComplete="current-password" required value={secret} disabled={busy}
          input={{ ...input, enterKeyHint: "next" }} onChange={e => setSecret(e.target.value)} />
        <Field label="Nova senha" id="own-new-password" type={visible ? "text" : "password"} autoComplete="new-password" required
          value={password} disabled={busy} error={short} hint="8 a 128 caracteres." input={{ ...input, enterKeyHint: "next" }}
          action={<Button disabled={busy} aria-controls="own-new-password" className="min-w-[92px]"
            onClick={() => setVisible(!visible)}>{visible ? "Ocultar" : "Mostrar"}</Button>}
          onChange={e => setPassword(e.target.value)} />
        <Field label="Repita a nova senha" type={visible ? "text" : "password"} autoComplete="new-password" required
          value={repeat} disabled={busy} error={different} hint={different ? "As senhas não conferem." : undefined}
          input={{ ...input, enterKeyHint: "go" }} onChange={e => setRepeat(e.target.value)} />
        {error && <p role="alert" className="text-danger">{error}</p>}
        <div className="flex flex-wrap justify-end gap-3 max-[660px]:[&_button]:flex-1">
          <Button type="button" disabled={busy} onClick={close}>Cancelar</Button>
          <Button type="submit" variant="contained" color="primary" disabled={busy || !secret || !password || !repeat}>
            {busy ? "Salvando…" : "Salvar senha"}</Button>
        </div>
      </form>}
    </Modal>}
  </>
}
