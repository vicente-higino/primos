import { openDialog } from "./dialog"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { terminalLabels } from "./terminals"
import { useState, type FormEvent } from "react"
import { changeAccess } from "./api"
import type { ManagementCommand, ManagerData } from "./manager"
import { roles } from "./staff"
import { stationNames } from "./ticketLabels"

const when = (date: string) => new Date(date).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
type Prompt = { title: string; description: string; command: ManagementCommand }
type Props = {
  page: "Equipe" | "Dispositivos" | "Registro"
  data: ManagerData
  login: string
  online: boolean
  refresh: () => void
}


function Confirmation({ prompt, online, refresh, close }: Pick<Props, "online" | "refresh"> & { prompt: Prompt; close: () => void }) {
  const [command, setCommand] = useState(prompt.command)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [secret, setSecret] = useState("")
  const [visible, setVisible] = useState(false)
  const [generated, setGenerated] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !online) return
    setBusy(true)
    setVisible(false)
    setError("")
    try {
      const response = await changeAccess(command)
      refresh()
      if (response.secret) setSecret(response.secret)
      else if (generated && "password" in command && command.password) setSecret(command.password)
      else close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a alteração.")
    } finally { setBusy(false) }
  }
  const sameRole = command.action === "role" && "role" in prompt.command && command.role === prompt.command.role
  return <dialog ref={openDialog} aria-labelledby="access-title" onCancel={e => busy ? e.preventDefault() : close()}>
    {secret ? <div className="access-prompt">
      <h2 id="access-title">Senha de {"login" in command && command.login}</h2>
      <p>Entregue a senha em particular. Ela só aparece agora.</p>
      <code>{secret}</code>
      <button className="primary" onClick={close}>Concluir</button>
    </div> : <form className="access-prompt" onSubmit={submit}>
      <h2 id="access-title">{prompt.title}</h2>
      <p>{prompt.description}</p>
      {command.action === "add" && <label className="field-label">Usuário
        <input autoCapitalize="none" autoComplete="off" value={command.login} minLength={2} maxLength={32} required
          onChange={e => setCommand({ ...command, login: e.target.value.trim().toLowerCase() })} />
      </label>}
      {(command.action === "add" || command.action === "role") && <label className="field-label">Função
        <select value={command.role} onChange={e => {
          const role = Object.keys(roles).find((key): key is keyof typeof roles => key === e.target.value)
          if (role) setCommand({ ...command, role })
        }}>
          {Object.entries(roles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>}
      {(command.action === "add" || command.action === "reset") && <div className="password-entry">
        <label className="field-label" htmlFor="new-password">Nova senha</label>
        <input id="new-password" type={visible ? "text" : "password"} autoComplete="new-password"
          autoCapitalize="none" spellCheck={false} minLength={8} maxLength={128} disabled={busy}
          aria-describedby="password-hint" value={command.password ?? ""} onChange={event => {
            setGenerated(false)
            setCommand({ ...command, password: event.target.value || undefined })
          }} />
        <button type="button" disabled={busy} aria-controls="new-password"
          onClick={() => setVisible(!visible)}>{visible ? "Ocultar" : "Mostrar"}</button>
        <small id="password-hint">Use de 8 a 128 caracteres. Em branco, a senha será gerada ao confirmar.</small>
        <button type="button" disabled={busy} onClick={() => {
          const bytes = crypto.getRandomValues(new Uint8Array(12))
          const password = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_")
          setCommand({ ...command, password })
          setGenerated(true)
          setVisible(true)
          setError("")
        }}>Gerar senha aleatória</button>
      </div>}
      {command.action === "rename" && <label className="field-label">Nome da tela
        <input required maxLength={60} value={command.name} onChange={e => setCommand({ ...command, name: e.target.value })} />
      </label>}
      {!online && <p role="alert">Aguarde a reconexão para salvar.</p>}
      {error && <p role="alert" className="late">{error}</p>}
      <div className="stations">
        <button type="button" disabled={busy} onClick={close}>Cancelar</button>
        <button className="primary" disabled={busy || sameRole || !online}>{busy ? "Salvando…" : "Confirmar"}</button>
      </div>
    </form>}
  </dialog>
}

export default function AccessPanel({ page, data, login, online, refresh }: Props) {
  const [prompt, ask] = useState<Prompt>()
  const [search, setSearch] = useState("")
  const matches = (value: string) => normalize(value).includes(normalize(search))
  const accounts = data.accounts.filter(account => matches(account.login + " " + roles[account.role]))
  const devices = data.devices.filter(device => matches([device.name, device.id,
    device.station ? stationNames[device.station] : device.terminal ? terminalLabels[device.terminal] : "Painel geral",
    ...device.logins.map(session => session.login)].join(" ")))
  const events = data.events.filter(event => matches([event.action, event.target, event.detail, event.actor].join(" ")))
  const labels = { Equipe: "Buscar funcionário ou função", Dispositivos: "Buscar tela ou usuário", Registro: "Buscar alteração" }
  const count = { Equipe: accounts.length, Dispositivos: devices.length, Registro: events.length }[page]
  const filter = <>
    <SearchField label={labels[page]} value={search} update={setSearch} />
    {search && !count && <p role="status">Nenhum resultado encontrado.</p>}
  </>
  if (page === "Registro") return <section className="management-list">
    <h2>Últimas alterações de acesso</h2>
    {filter}
    <p>Até 50 registros recentes.</p>
    {events.map(event => <div key={event.id} className="management-row">
      <div><b>{event.action} · {event.target}</b><small>{event.detail}</small></div>
      <div>{event.actor}<small>{when(event.createdAt)}</small></div>
    </div>)}
    {!data.events.length && <p>Nenhuma alteração registrada.</p>}
  </section>
  return <>
    <fieldset className="management-list" disabled={!online}>
      {page === "Equipe" ? <>
        <div className="management-row">
          <h2>Contas da equipe</h2>
          <button className="primary" onClick={() => ask({ title: "Adicionar funcionário", description: "Defina o usuário, a função e a senha individual.",
            command: { action: "add", login: "", role: "attendant" } })}>Adicionar funcionário</button>
        </div>
        {filter}
        {accounts.map(account => <div className="management-row" key={account.login}>
          <div><b>{account.login}{login === account.login && " · Você"}</b>
            <small>{roles[account.role]} · {account.enabled ? "Ativa" : "Desativada"}</small>
          </div>
          {account.login !== login && <div className="stations">
            <button onClick={() => ask({ title: "Alterar função de " + account.login, description: "As sessões atuais serão encerradas.",
              command: { action: "role", login: account.login, role: account.role } })}>Alterar função</button>
            <button onClick={() => ask({ title: "Definir nova senha para " + account.login,
              description: "A conta ficará ativa com uma nova senha. As sessões anteriores serão encerradas.",
              command: { action: "reset", login: account.login } })}>{account.enabled ? "Redefinir senha" : "Reativar"}</button>
            {account.enabled && <button className="caution" onClick={() => ask({ title: "Desativar " + account.login + "?", description: "O acesso será interrompido em todas as telas. O histórico será mantido.",
              command: { action: "disable", login: account.login } })}>Desativar</button>}
          </div>}
        </div>)}
      </> : <>
        <h2>Telas pareadas</h2>
        <p>Para trocar de estação, revogue a tela e faça o pareamento novamente.</p>
        {filter}
        {devices.map(device => <div key={device.id} className="device-entry">
          <div className="management-row">
            <div><b>{device.name}{device.current && " · Esta tela"}</b>
              <small>{device.station ? "KDS · " + stationNames[device.station] : device.terminal ? terminalLabels[device.terminal] : "Painel geral"} · {when(device.createdAt)} · {device.id.slice(0, 8)}</small>
            </div>
            <div className="stations">
              <button onClick={() => ask({ title: "Renomear dispositivo", description: "Use um nome que identifique a tela no restaurante.",
                command: { action: "rename", id: device.id, name: device.name } })}>Renomear</button>
              {!device.current && <button className="caution" onClick={() => ask({ title: "Revogar " + device.name + "?", description: "O dispositivo perderá o acesso até um novo pareamento.",
                command: { action: "revokeDevice", id: device.id } })}>Revogar tela</button>}
            </div>
          </div>
          {device.logins.map(session => <div key={session.id} className="management-row session-row">
            <span>{session.login} · #{session.id}<small>Expira em {when(session.expiresAt)}</small></span>
            {session.current ? <b>Sessão atual</b> : <button className="caution" onClick={() => ask({ title: "Encerrar sessão de " + session.login + "?",
              description: device.name + " continuará pareada. Será preciso entrar novamente.",
              command: { action: "revokeSession", id: session.id } })}>Encerrar sessão</button>}
          </div>)}
        </div>)}
      </>}
    </fieldset>
    {prompt && <Confirmation prompt={prompt} online={online} refresh={refresh} close={() => ask(undefined)} />}
  </>
}
