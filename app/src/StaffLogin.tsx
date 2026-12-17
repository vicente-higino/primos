import { useState, type FormEvent } from "react"
import { ApiError, clearDeviceToken, login } from "./api"

export default function StaffLogin() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setBusy(true)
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
        <label className="field-label">Usuário<input name="login" autoComplete="username" autoCapitalize="none" required maxLength={32} /></label>
        <label className="field-label">Senha<input name="secret" type="password" autoComplete="current-password" required maxLength={128} /></label>
        {error && <p role="alert" className="pairing-error">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
      </form>
      <small>Protótipo local · Peça o acesso ao responsável pelo servidor.</small>
    </section>
  </main>
}
