import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { request } from "../api"
import { connectedFields, settingField, type SettingsView } from "../settings"
import { Notice } from "../Shell"
import { managementRow, reviewContent, stack } from "../styles"
import { ChoiceGroup, Field, Modal } from "../ui"
import { accountKey, type ConnectAnswer, type WhatsappNumber } from "./model"

const reason = (error: unknown) => error instanceof Error ? error.message : "Não foi possível conectar."

/** Action Connect from one key. The number, the webhook and the agent's own key are found or made by the server. */
export function WhatsappConnection({ view, online, update }: { view: SettingsView; online: boolean; update: (view: SettingsView) => void }) {
  const [key, setKey] = useState(""), [account, setAccount] = useState(""), [domain, setDomain] = useState("")
  const [numbers, setNumbers] = useState<WhatsappNumber[]>([]), [naming, setNaming] = useState(false), [hosts, setHosts] = useState<string[]>([])
  const [changing, setChanging] = useState(false), [removing, setRemoving] = useState(false), [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<{ key?: string; account?: string; domain?: string }>({}), [result, setResult] = useState<{ ok: boolean; text: string }>()
  const state = (name: typeof connectedFields[number]) => view.fields[name]?.state ?? "empty"
  const connected = (["WA_LIVE_PROFILE", "WA_LIVE_ACCOUNT", "WA_LIVE_SEND_KEY", "WA_LIVE_WEBHOOK_SECRET"] as const).every(name => state(name) === "saved")
  const locked = busy || !online || !view.local, typing = !connected || changing

  function forget() { setKey(""); setAccount(""); setDomain(""); setNumbers([]); setNaming(false); setHosts([]); setChanging(false); setErrors({}) }
  async function run(action: () => Promise<string>) {
    if (locked) return
    setBusy(true); setResult(undefined)
    try { const text = await action(); if (text) setResult({ ok: true, text }) } catch (error) { setResult({ ok: false, text: reason(error) }) } finally { setBusy(false) }
  }
  function connect(event: FormEvent) {
    event.preventDefault()
    const wrong = { ...(accountKey.test(key.trim()) ? {} : { key: "Use a chave que começa com ak_live_." }), ...(numbers.length && !account ? { account: "Escolha o número do restaurante." } : {}),
      ...(naming && !settingField("WA_LIVE_DOMAIN").pattern.test(domain.trim()) ? { domain: hosts.length ? "Escolha o endereço." : settingField("WA_LIVE_DOMAIN").invalid } : {}) }
    setErrors(wrong)
    if (!Object.keys(wrong).length) void run(async () => {
      const answer = await request<ConnectAnswer>("/api/settings/whatsapp-live/connect", { method: "POST", body: JSON.stringify({ key: key.trim(), ...(account ? { account } : {}), ...(naming ? { domain: domain.trim() } : {}) }) })
      if (answer.ask === "number") { setAccount(""); setNumbers(answer.numbers); return "" }
      if (answer.ask === "domain") { setNaming(true); setHosts(answer.hosts); return "" }
      forget(); update(answer.view)
      return "Conta conectada. Nada foi enviado."
    })
  }

  return <section aria-label="Action Connect" className="mb-6 grid grid-cols-[minmax(0,1fr)] gap-4 border-0 border-b border-solid border-rule pb-6">
    <Typography variant="h2" className="text-[1.2rem]">Action Connect</Typography>
    {connected && <div className={managementRow}>
      <div><span>Número conectado</span><br /><b className="[overflow-wrap:anywhere]">{view.fields.WA_LIVE_NUMBER?.value ?? "Conta configurada"}</b></div>
      {!changing && <div className="flex flex-wrap gap-3">
        <Button type="button" disabled={locked} onClick={() => { setResult(undefined); setChanging(true) }}>Conectar de novo</Button>
        <Button type="button" color="error" disabled={locked} onClick={() => setRemoving(true)}>Remover</Button>
      </div>}
    </div>}
    {connectedFields.some(name => state(name) === "unreadable") && <Notice severity="warning">A conexão foi salva em outro computador. Conecte de novo.</Notice>}
    {typing && <form className={stack} onSubmit={connect} noValidate>
      <Field label="Chave da Action Connect" type="password" autoComplete="new-password" disabled={locked} error={!!errors.key} hint={errors.key ?? "Em Chaves de API, na Action Connect."}
        input={{ maxLength: 512, autoCapitalize: "none", spellCheck: false }} value={key}
        onChange={event => { setKey(event.target.value); setNumbers([]); setAccount(""); setErrors({}); setResult(undefined) }} />
      {numbers.length > 0 && <ChoiceGroup label="Número do restaurante" maxButtons={6} disabled={locked} value={account} error={errors.account}
        options={numbers.map(({ id, phone, name }) => [id, phone, name ? { detail: name } : undefined] as const)} change={value => { setAccount(value); setErrors({}) }} />}
      {naming && hosts.length > 0 && <ChoiceGroup label="Endereço para os avisos" maxButtons={6} disabled={locked} value={domain} error={errors.domain}
        options={hosts.map(host => [host, host] as const)} change={value => { setDomain(value); setErrors({}) }} />}
      {naming && !hosts.length && <Field label="Endereço para os avisos" disabled={locked} error={!!errors.domain} hint={errors.domain ?? "whatsapp. e o seu domínio da Cloudflare."}
        input={{ inputMode: "url", maxLength: 200, autoCapitalize: "none", spellCheck: false }} value={domain} onChange={event => { setDomain(event.target.value); setErrors({}) }} />}
      <span>O Primos cadastra o webhook e cria na sua conta uma chave só para este número. A chave da conta fica salva neste computador, só para cuidar do webhook.</span>
      <div className="flex flex-wrap gap-3 max-[760px]:[&_button]:flex-1">
        <Button type="submit" variant="contained" disabled={locked || !key.trim()}>{busy ? "Conectando…" : "Conectar"}</Button>
        {changing && <Button type="button" disabled={busy} onClick={() => { forget(); setResult(undefined) }}>Cancelar</Button>}
      </div>
    </form>}
    {result && <Notice severity={result.ok ? "success" : "error"}>{result.text}</Notice>}
    {removing && <Modal aria-labelledby="remove-action-connect" onCancel={() => setRemoving(false)}>
      <div className={reviewContent}>
        <Typography variant="h2" id="remove-action-connect">Remover a conexão?</Typography>
        <p>O atendente para de responder. Na Action Connect, exclua o webhook e a chave “Primos · atendente do WhatsApp”.</p>
        <div className="flex flex-wrap justify-end gap-3 max-[760px]:[&_button]:flex-1">
          <Button type="button" onClick={() => setRemoving(false)}>Cancelar</Button>
          <Button type="button" variant="contained" color="error" disabled={locked} onClick={() => {
            setRemoving(false)
            // The webhook's id stays, so connecting again changes that one instead of adding another.
            void run(async () => {
              update(await request<SettingsView>("/api/settings", { method: "POST", body: JSON.stringify({ values: Object.fromEntries(connectedFields.filter(name => name !== "WA_LIVE_WEBHOOK").map(name => [name, null])) }) }))
              return "Conexão removida."
            })
          }}>Remover</Button>
        </div>
      </div>
    </Modal>}
  </section>
}
