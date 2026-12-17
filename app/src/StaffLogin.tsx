import { useState, type FormEvent } from "react"
import { ApiError, clearDeviceToken, login } from "./api"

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
  return <main className="pairing-screen">
    <section className="pairing-card">
      <header><strong className="brand">PRIMOS<span>.</span></strong> Tela pareada</header>
      <h1>Entrar no turno</h1>
      <p>Use sua conta individual para acessar o painel.</p>
      <form onSubmit={submit}>
        <label className="field-label">Usuário<input name="login" enterKeyHint="next" spellCheck={false} autoComplete="username" autoCapitalize="none" required maxLength={32} /></label>
        <div className="password-entry">
          <label className="field-label" htmlFor="staff-password">Senha</label>
          <input id="staff-password" name="secret" type={visible ? "text" : "password"} autoComplete="current-password"
            autoCapitalize="none" spellCheck={false} enterKeyHint="go" required maxLength={128} />
          <button type="button" disabled={busy} aria-controls="staff-password"
            onClick={() => setVisible(!visible)}>{visible ? "Ocultar" : "Mostrar"}</button>
        </div>
        {error && <p role="alert" className="pairing-error">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
      </form>
      <small>Protótipo local · Peça o acesso ao responsável pelo servidor.</small>
    </section>
  </main>
}
