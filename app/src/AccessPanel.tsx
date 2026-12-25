import SearchField from "./SearchField"
import { normalize } from "./search"
import { terminalLabels } from "./terminals"
import { useState, type FormEvent } from "react"
import DedicatedButton from "./DedicatedButton"
import { changeAccess } from "./api"
import type { ManagementCommand, ManagerData, RoleSummary } from "./manager"
import StationChoices from "./StationChoices"
import { useStations } from "./useStations"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { ChoiceGroup, Field, Modal, SelectField } from "./ui"
import { isCourierRole } from "./permissions"
import { managementPanel, managementRow, rowActions } from "./styles"

const promptLayout = "grid grid-cols-[minmax(0,1fr)] gap-[18px] [overflow-wrap:anywhere]"
const footer = "flex flex-wrap justify-end gap-3 max-[760px]:[&_button]:flex-1"

const when = (date: string) => new Date(date).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
type Prompt = { title: string; description: string; command: ManagementCommand }
type Props = {
  page: "Equipe" | "Dispositivos" | "Registro"
  data: ManagerData
  login: string
  online: boolean
  refresh: () => void
}


function Confirmation({ prompt, online, refresh, close, roles, accounts, couriers }: Pick<Props, "online" | "refresh"> & { prompt: Prompt; close: () => void; roles: RoleSummary[]
  accounts: NonNullable<ManagerData["accounts"]>; couriers: NonNullable<ManagerData["couriers"]> }) {
  const [command, setCommand] = useState(prompt.command)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [secret, setSecret] = useState("")
  const [visible, setVisible] = useState(false)
  const [generated, setGenerated] = useState(false)
  // A courier account also needs its entry in Entregas → Entregadores: a new one, or one registered there without a login.
  const [courier, setCourier] = useState("new")
  const [courierName, setCourierName] = useState("")
  const role = command.action === "add" || command.action === "role" ? roles.find(({ id }) => id === command.roleId) : undefined
  const needsCourier = !!role && isCourierRole(role.permissions)
    && (command.action === "add" || !accounts.some(account => "login" in command && account.login === command.login && account.courier))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !online) return
    setBusy(true)
    setVisible(false)
    setError("")
    try {
      const response = await changeAccess(needsCourier && (command.action === "add" || command.action === "role")
        ? { ...command, courier: courier === "new" ? { name: courierName.trim() } : { id: Number(courier) } } : command)
      refresh()
      if (response.secret) setSecret(response.secret)
      else if (generated && "password" in command && command.password) setSecret(command.password)
      else close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a alteração.")
    } finally { setBusy(false) }
  }
  const sameRole = command.action === "role" && "roleId" in prompt.command && command.roleId === prompt.command.roleId
  return <Modal aria-labelledby="access-title" onCancel={e => busy ? e.preventDefault() : close()}>
    {secret ? <div className={promptLayout}>
      <Typography variant="h2" id="access-title">Senha de {"login" in command && command.login}</Typography>
      <p>Entregue a senha em particular. Ela só aparece agora.</p>
      <code className="min-w-0 select-all bg-[#edf0eb] p-3.5 text-[1.25rem]">{secret}</code>
      <Button variant="contained" color="primary" onClick={close}>Concluir</Button>
    </div> : <form className={promptLayout} onSubmit={submit}>
      <Typography variant="h2" id="access-title">{prompt.title}</Typography>
      {prompt.description && <p>{prompt.description}</p>}
      {command.action === "add" && <Field label="Usuário" autoComplete="off" value={command.login} required
        input={{ autoCapitalize: "none", minLength: 2, maxLength: 32 }}
        onChange={e => setCommand({ ...command, login: e.target.value.trim().toLowerCase() })} />}
      {(command.action === "add" || command.action === "role") && <SelectField label="Função" value={command.roleId}
        onChange={e => setCommand({ ...command, roleId: Number(e.target.value) })}>
        {roles.filter(role => !role.archived || role.id === command.roleId).map(role =>
          <option key={role.id} value={role.id} disabled={role.archived}>{role.name}{role.system ? " · todas as permissões" : ""}</option>)}
      </SelectField>}
      {needsCourier && !sameRole && couriers.length > 0 && <ChoiceGroup label="Entregador" value={courier} change={setCourier} disabled={busy} maxButtons={6}
        options={[["new", "Novo entregador"], ...couriers.map(({ id, name }) => [String(id), name] as const)]} />}
      {needsCourier && !sameRole && courier === "new" && <Field label="Nome do entregador" autoComplete="off" value={courierName} required disabled={busy}
        input={{ maxLength: 60 }} onChange={e => setCourierName(e.target.value)} />}
      {(command.action === "add" || command.action === "reset") && <div className="grid gap-2">
        <Field label="Nova senha" id="new-password" type={visible ? "text" : "password"} autoComplete="new-password" disabled={busy}
          input={{ autoCapitalize: "none", spellCheck: false, minLength: 8, maxLength: 128 }}
          hint="8 a 128 caracteres. Em branco, gera uma senha."
          action={<Button type="button" className="min-w-[92px]" disabled={busy} aria-controls="new-password"
            onClick={() => setVisible(!visible)}>{visible ? "Ocultar" : "Mostrar"}</Button>}
          value={command.password ?? ""} onChange={event => {
            setGenerated(false)
            setCommand({ ...command, password: event.target.value || undefined })
          }} />
        <Button type="button" disabled={busy} onClick={() => {
          const bytes = crypto.getRandomValues(new Uint8Array(12))
          const password = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_")
          setCommand({ ...command, password })
          setGenerated(true)
          setVisible(true)
          setError("")
        }}>Gerar senha aleatória</Button>
      </div>}
      {command.action === "rename" && <Field label="Nome da tela" required value={command.name} input={{ maxLength: 60 }}
        onChange={e => setCommand({ ...command, name: e.target.value })} />}
      {command.action === "stations" && <StationChoices value={command.stations} disabled={busy} change={stations => setCommand({ ...command, stations })} />}
      {!online && <p role="alert">Aguarde a reconexão para salvar.</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className={footer}>
        <Button type="button" disabled={busy} onClick={close}>Cancelar</Button>
        <Button type="submit" variant="contained" color="primary" disabled={busy || sameRole || !online || (command.action === "stations" && !command.stations.length)}>{busy ? "Salvando…" : "Confirmar"}</Button>
      </div>
    </form>}
  </Modal>
}

export default function AccessPanel({ page, data, login, online, refresh }: Props) {
  const { screenName, shownOn } = useStations()
  const [prompt, ask] = useState<Prompt>()
  const [search, setSearch] = useState("")
  const matches = (value: string) => normalize(value).includes(normalize(search))
  const accounts = (data.accounts ?? []).filter(account => matches(account.login + " " + account.role.name))
  const roles = data.roles ?? []
  const defaultRole = roles.find(role => !role.archived && !role.system)?.id ?? roles[0]?.id ?? 0
  const devices = (data.devices ?? []).filter(device => matches([device.name, device.id,
    device.station ? screenName(device) : device.terminal ? terminalLabels[device.terminal] : "Painel geral",
    device.outsideLogin ?? "", ...device.logins.map(session => session.login)].join(" ")))
  const events = (data.events ?? []).filter(event => matches([event.action, event.target, event.detail, event.actor].join(" ")))
  const labels = { Equipe: "Buscar funcionário ou função", Dispositivos: "Buscar tela ou usuário", Registro: "Buscar alteração" }
  const count = { Equipe: accounts.length, Dispositivos: devices.length, Registro: events.length }[page]
  const filter = <>
    <SearchField className="my-4 max-w-[530px]" label={labels[page]} value={search} update={setSearch} />
    {search && !count && <p role="status">Nenhum resultado encontrado.</p>}
  </>
  if (page === "Registro") return <section className={managementPanel}>
    <Typography variant="h2">Últimas alterações de acesso</Typography>
    {filter}
    <p>Até 50 registros recentes.</p>
    {events.map(event => <div key={event.id} className={managementRow}>
      <div><b>{event.action} · {event.target}</b><small>{event.detail}</small></div>
      <div>{event.actor}<small>{when(event.createdAt)}</small></div>
    </div>)}
    {!data.events?.length && <p>Nenhuma alteração registrada.</p>}
  </section>
  const waiting = page === "Dispositivos" ? (data.devices ?? []).filter(device => device.outside === "pending") : []
  return <>
    {waiting.length > 0 && <fieldset className={managementPanel + " mb-5"} disabled={!online}>
      <Typography variant="h2">Telefones aguardando aprovação</Typography>
      {waiting.map(device => <div key={device.id} className={`${managementRow} border-t`}>
        <div><b>{device.outsideLogin}</b><small>{device.manager ? "Gerência" : "Entregador"} · Pedido em {when(device.createdAt)} · {device.id.slice(0, 8)}</small></div>
        <div className={rowActions}>
          <Button variant="contained" color="primary" onClick={() => ask({ title: "Aprovar o telefone de " + device.outsideLogin + "?",
            description: device.manager ? "Aprove só se a pessoa confirmar que está entrando agora. O telefone abrirá pela internet tudo o que a função dela permite." : "Aprove só com o entregador presente. Ele verá as próprias entregas pela internet.",
            command: { action: "approveOutside", id: device.id, login: device.outsideLogin! } })}>Aprovar</Button>
          <Button color="error" className="ms-2 max-[760px]:ms-0 max-[760px]:mt-1.5" onClick={() => ask({ title: "Recusar o telefone de " + device.outsideLogin + "?",
            description: "", command: { action: "revokeDevice", id: device.id } })}>Recusar</Button>
        </div>
      </div>)}
    </fieldset>}
    {page === "Dispositivos" && <DedicatedButton online={online} />}
    <fieldset className={managementPanel} disabled={!online}>
      {page === "Equipe" ? <>
        <div className={managementRow}>
          <Typography variant="h2">Contas da equipe</Typography>
          <Button variant="contained" color="primary" onClick={() => ask({ title: "Adicionar funcionário", description: "",
            command: { action: "add", login: "", roleId: defaultRole } })}>Adicionar funcionário</Button>
        </div>
        {filter}
        {accounts.map(account => <div className={`${managementRow} border-t`} key={account.login}>
          <div><b>{account.login}{login === account.login && " · Você"}</b>
            <small>{account.role.name} · {account.enabled ? "Ativa" : "Desativada"}{account.pin && (account.pinLocked ? " · PIN bloqueado" : " · Com PIN de aprovação")}
              {account.courier ? " · Entregador " + account.courier : isCourierRole(roles.find(({ id }) => id === account.role.id)?.permissions ?? []) && " · Sem entregador ligado"}</small>
          </div>
          {account.login !== login && <div className={rowActions}>
            <Button onClick={() => ask({ title: "Alterar função de " + account.login, description: "As sessões atuais serão encerradas.",
              command: { action: "role", login: account.login, roleId: account.role.id } })}>Alterar função</Button>
            <Button onClick={() => ask({ title: "Definir nova senha para " + account.login,
              description: "A conta ficará ativa com uma nova senha. As sessões anteriores serão encerradas.",
              command: { action: "reset", login: account.login } })}>{account.enabled ? "Redefinir senha" : "Reativar"}</Button>
            {account.pin && <Button onClick={() => ask({ title: "Limpar PIN de " + account.login + "?",
              description: "A pessoa não poderá aprovar no balcão até definir um novo PIN. Isso também desbloqueia o PIN.",
              command: { action: "clearPin", login: account.login } })}>Limpar PIN</Button>}
            {account.enabled && <Button color="error" className="ms-2 max-[760px]:ms-0 max-[760px]:mt-1.5" onClick={() => ask({ title: "Desativar " + account.login + "?", description: "O acesso será interrompido em todas as telas. O histórico será mantido.",
              command: { action: "disable", login: account.login } })}>Desativar</Button>}
          </div>}
        </div>)}
      </> : <>
        <Typography variant="h2">Dispositivos registrados</Typography>
        {filter}
        {devices.filter(device => device.outside !== "pending").map(device => <div key={device.id} className="border-0 border-t border-solid border-rule py-3.5">
          <div className={managementRow}>
            <div><b>{device.name}{device.current && " · Esta tela"}</b>
              <small>{device.station ? "KDS · " + screenName(device) : device.terminal ? terminalLabels[device.terminal] : device.outside ? (device.manager ? "Gerência" : "Entregador") + " · " + device.outsideLogin : "Painel geral"} · {when(device.createdAt)} · {device.id.slice(0, 8)}</small>
            </div>
            <div className={rowActions}>
              <Button onClick={() => ask({ title: "Renomear dispositivo", description: "",
                command: { action: "rename", id: device.id, name: device.name } })}>Renomear</Button>
              {device.station && <Button onClick={() => ask({ title: "Estações de " + device.name, description: "",
                command: { action: "stations", id: device.id, stations: shownOn(device) } })}>Alterar estações</Button>}
              {!device.current && <Button color="error" className="ms-2 max-[760px]:ms-0 max-[760px]:mt-1.5" onClick={() => ask({ title: "Revogar " + device.name + "?", description: "A função dedicada será removida e todas as sessões serão encerradas. Um novo login poderá registrar a tela novamente.",
                command: { action: "revokeDevice", id: device.id } })}>Revogar tela</Button>}
            </div>
          </div>
          {device.logins.map(session => <div key={session.id} className={`${managementRow} ml-4 text-[.94rem] max-[760px]:ml-0`}>
            <span>{session.login} · #{session.id}<small>Expira em {when(session.expiresAt)}</small></span>
            {session.current ? <b>Sessão atual</b> : <Button color="error" onClick={() => ask({ title: "Encerrar sessão de " + session.login + "?",
              description: device.name + " continuará registrada. Será preciso entrar novamente.",
              command: { action: "revokeSession", id: session.id } })}>Encerrar sessão</Button>}
          </div>)}
        </div>)}
      </>}
    </fieldset>
    {prompt && <Confirmation roles={roles} accounts={data.accounts ?? []} couriers={data.couriers ?? []} prompt={prompt} online={online} refresh={refresh} close={() => ask(undefined)} />}
  </>
}
