import { useState, type FormEvent } from "react"
import Alert from "@mui/material/Alert"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { ApiError, clearDeviceToken, login } from "./api"
import { Brand, Field, ScreenCard } from "./ui"

export default function StaffLogin() {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setVisible(false)
    try {
      await login(String(fields.get("login")).trim().toLowerCase(), String(fields.get("secret")))
      window.location.reload()
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        clearDeviceToken()
        window.location.reload()
        return
      }
      setError(reason instanceof Error ? reason.message : "Falha ao entrar.")
      setBusy(false)
    }
  }
  return <ScreenCard header={<><Brand /> Tela pareada</>}>
    <Typography variant="h1">Entrar no turno</Typography>
    <p className="mt-2 mb-6 short:mb-3">Use sua conta individual para acessar o painel.</p>
    <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-[18px] short:gap-3">
      <Field label="Usuário" name="login" required autoComplete="username"
        input={{ enterKeyHint: "next", autoCapitalize: "none", spellCheck: false, maxLength: 32 }} />
      <Field label="Senha" id="staff-password" name="secret" type={visible ? "text" : "password"} required
        autoComplete="current-password" input={{ enterKeyHint: "go", autoCapitalize: "none", spellCheck: false, maxLength: 128 }}
        action={<Button disabled={busy} aria-controls="staff-password" className="min-w-[92px]"
          onClick={() => setVisible(!visible)}>{visible ? "Ocultar" : "Mostrar"}</Button>} />
      {error && <Alert severity="error">{error}</Alert>}
      <Button type="submit" variant="contained" color="primary" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</Button>
    </form>
    <small className="mt-4 block text-muted">Protótipo local · Peça o acesso ao responsável pelo servidor.</small>
  </ScreenCard>
}
