import { useEffect, useRef, useState, type FormEvent } from "react"
import type { EmailAttempt, EmailResult } from "../src/store/model.ts"
import { api, ApiError } from "./api.ts"
import { loadCode, saveCode, type Code } from "./keep.ts"
import { Entry } from "./parts.tsx"
import { phoneText } from "./store.ts"

/** Asks for the address, then for the code sent to it, and for a name when the address has no account yet. */
export default function EmailCode({ change = false, name: known = "", phone: typed = "", done, close }: { change?: boolean; name?: string; phone?: string; done: () => Promise<unknown>; close: () => void }) {
  // Reading the message often means leaving the page, and phones may then load it again.
  const [sent, setSent] = useState(() => loadCode(change)), [email, setEmail] = useState(sent?.email ?? ""), [code, setCode] = useState(""), [naming, setNaming] = useState(false), [name, setName] = useState(sent?.name || known), [phone, setPhone] = useState(sent?.phone || typed)
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [now, setNow] = useState(Date.now), box = useRef<HTMLFormElement>(null)
  const wait = sent ? Math.ceil((sent.again - now) / 1_000) : 0, step = !sent ? "email" : naming ? "name" : "code"
  useEffect(() => { if (wait <= 0) return; const timer = setTimeout(() => setNow(Date.now()), 1_000); return () => clearTimeout(timer) }, [wait, now])
  useEffect(() => { box.current?.querySelector("input")?.focus() }, [step])
  const run = async (work: () => Promise<unknown>) => { setBusy(true); setError(""); try { await work() } catch (reason) { setError(reason instanceof ApiError ? reason.message : "Não foi possível agora. Tente de novo.") } finally { setBusy(false) } }
  const put = (next: Code | null) => { saveCode(next); setSent(next); setCode(""); setNaming(false); setError("") }
  const ask = () => run(async () => {
    const { attempt, minutes, again } = await api<EmailAttempt>(change ? "account/email/change" : "account/email", { email }, {}, 40_000), at = Date.now()
    setNow(at); put({ attempt, email: email.trim(), change, until: at + minutes * 60_000, again: at + again * 1_000, name, phone })
  })
  const confirm = () => run(async () => {
    const result = await api<EmailResult>("account/email/finish", { attempt: sent!.attempt, code, name: name.trim(), phone })
      // Too long over the name: back to where another code can be asked for. The name stays.
      .catch(reason => { if (reason instanceof ApiError && reason.code === "expired") { setNaming(false); setCode("") } throw reason })
    if ("need" in result) return setNaming(true)
    saveCode(null)
    await done()
  })
  const submit = (event: FormEvent) => { event.preventDefault(); if (!busy) void (sent ? confirm() : ask()) }
  return <form ref={box} className="stack" onSubmit={submit}>
    {step === "email" && <><Entry label="E-mail" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254} value={email} error={error} onChange={e => setEmail(e.target.value)} />
      <button className="button primary" disabled={busy || !email.trim()}>Enviar código</button></>}
    {step === "code" && <><p role="status">Enviamos um código para <b>{sent!.email}</b>. Confira também o spam.</p>
      <Entry label="Código de 6 números" inputMode="numeric" autoComplete="one-time-code" required maxLength={6} pattern="[0-9]{6}" className="pin" value={code} error={error} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
      <button className="button primary" disabled={busy || code.length < 6}>Confirmar</button>
      <button type="button" className="button" disabled={busy || wait > 0} onClick={() => void ask()}>{wait > 0 ? `Enviar outro código em ${wait} s` : "Enviar outro código"}</button>
      <button type="button" className="plain" disabled={busy} onClick={() => put(null)}>Usar outro e-mail</button></>}
    {step === "name" && <><p role="status">E-mail confirmado. Falta seu nome para criar a conta.</p>
      <Entry label="Nome" required minLength={2} maxLength={60} autoComplete="name" value={name} error={error} onChange={e => setName(e.target.value)} />
      <Entry label="Telefone (opcional)" type="tel" inputMode="tel" autoComplete="tel-national" value={phone} onChange={e => setPhone(phoneText(e.target.value))} />
      <button className="button primary" disabled={busy || name.trim().length < 2}>Criar conta</button></>}
    <button type="button" className="plain" disabled={busy} onClick={() => { saveCode(null); close() }}>{change ? "Cancelar" : "Voltar"}</button>
  </form>
}
