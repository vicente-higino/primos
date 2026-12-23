import { useEffect, useState, type FormEvent } from "react"
import Alert from "@mui/material/Alert"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { ApiError, clearDeviceToken, createFirstManager, dataRestored, login, needsSetup } from "./api"
import { waitingSteps } from "./outbox"
import { Brand, Field, ScreenCard, Loading } from "./ui"

/** Staff sign-in. On first run, while no account exists, it creates the manager and signs in. */
export default function StaffLogin() {
  const [setup, setSetup] = useState<boolean>()
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const [unsent, setUnsent] = useState(0)
  useEffect(() => { void waitingSteps().then(setUnsent, () => {}) }, [])
  useEffect(() => {
    let stopped = false
    // Without an answer, show the sign-in form. It reports connection problems itself.
    needsSetup().catch(() => false).then(needed => { if (!stopped) setSetup(needed) })
    return () => { stopped = true }
  }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError("")
    setPending(false)
    const fields = new FormData(event.currentTarget)
    const user = String(fields.get("login")).trim().toLowerCase()
    const secret = String(fields.get("secret"))
    if (setup && secret !== fields.get("repeat")) return setError("As senhas não conferem.")
    setBusy(true)
    setVisible(false)
    try {
      if (setup) await createFirstManager(user, secret)
      if (await login(user, secret)) return window.location.reload()
      setPending(true)
      setBusy(false)
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        clearDeviceToken()
        window.location.reload()
        return
      }
      // Another screen created the account first.
      if (setup && reason instanceof ApiError && reason.status === 409) setSetup(false)
      setError(reason instanceof ApiError ? reason.message : "Confira a conexão e o armazenamento deste navegador.")
      setBusy(false)
    }
  }
  if (setup === undefined) return <ScreenCard header={<Brand />}><Loading>Carregando acesso…</Loading></ScreenCard>
  const password = { autoCapitalize: "none", spellCheck: false, minLength: setup ? 8 : undefined, maxLength: 128 }
  return <ScreenCard header={<Brand />}>
    <Typography variant="h1">{setup ? "Criar conta de gerente" : "Entrar no turno"}</Typography>
    {dataRestored() && <Alert severity="success" className="mb-4">Dados restaurados. Entre com uma conta da cópia.</Alert>}
    {unsent > 0 && <Alert severity="warning" role="status" className="mb-4">{unsent === 1 ? "1 registro de entrega ainda não foi enviado" : unsent + " registros de entrega ainda não foram enviados"}. Entre com a mesma conta para enviar.</Alert>}
    <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-[18px] short:gap-3">
      <Field label="Usuário" name="login" required autoComplete="username"
        hint={setup && "Letras sem acento, números, ponto, traço ou sublinhado."}
        input={{ enterKeyHint: "next", autoCapitalize: "none", spellCheck: false, maxLength: 32,
          pattern: setup ? "\\s*[A-Za-z0-9._\\-]{2,32}\\s*" : undefined }} />
      <Field label="Senha" id="staff-password" name="secret" type={visible ? "text" : "password"} required
        autoComplete={setup ? "new-password" : "current-password"} hint={setup && "8 a 128 caracteres."}
        input={{ ...password, enterKeyHint: setup ? "next" : "go" }}
        action={<Button disabled={busy} aria-controls="staff-password" className="min-w-[92px]"
          onClick={() => setVisible(!visible)}>{visible ? "Ocultar" : "Mostrar"}</Button>} />
      {setup && <Field label="Repita a senha" name="repeat" type={visible ? "text" : "password"} required
        autoComplete="new-password" input={{ ...password, enterKeyHint: "go" }} />}
      {pending && <Alert severity="info" role="status"><b>Telefone aguardando aprovação.</b> Peça ao gerente em Gestão → Dispositivos e toque em Entrar de novo.</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      <Button type="submit" variant="contained" color="primary" disabled={busy}>
        {setup ? busy ? "Criando…" : "Criar conta" : busy ? "Entrando…" : "Entrar"}</Button>
    </form>
    <small className="mt-4 block text-muted">Protótipo local</small>
  </ScreenCard>
}
