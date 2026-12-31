import { useState } from "react"
import Button from "@mui/material/Button"
import { request } from "./api"
import { agentDescription, agentTarget, type AgentInfo, type PrintAgent, type PrintPanel } from "./printing"
import { ChoiceGroup, CloseButton, Field, Modal } from "./ui"
import { Notice } from "./Shell"
import { managementPanel, managementRow } from "./styles"

const endpoint = "/api/printers/agents"
const post = <T,>(body: object) => request<T>(endpoint, { method: "POST", body: JSON.stringify(body) })

function download(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }))
  const link = Object.assign(document.createElement("a"), { href: url, download: "Primos-Impressora.cmd" })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** On the server PC the browser says "localhost", which another computer cannot use. */
function serverAddress(lan: string[]) {
  const { protocol, hostname, port, origin } = location
  if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname) || !lan.length) return origin
  return protocol + "//" + lan[0] + (port ? ":" + port : "")
}

function InstallDialog({ agent, addresses, origin, close, done }: {
  agent: PrintAgent | null; addresses: string[]; origin: string | null; close: () => void; done: () => void
}) {
  const [name, setName] = useState(agent?.name ?? "")
  const [startup, setStartup] = useState<AgentInfo["startup"]>(agent?.info?.startup ?? "boot")
  const [server, setServer] = useState(() => origin ?? serverAddress(addresses))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [ready, setReady] = useState(false)
  async function install() {
    setBusy(true)
    setError("")
    try {
      const { installer } = await post<{ installer: string }>({ action: "install", id: agent?.id ?? null,
        name, startup, server: server.trim().replace(/\/+$/, "") })
      download(installer)
      setReady(true)
      done()
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível gerar o instalador.") }
    finally { setBusy(false) }
  }
  return <Modal aria-label="Conectar computador" onClose={close} onCancel={e => { if (busy) e.preventDefault() }}>
    <header className="flex items-center justify-between gap-3">
      <h2 className="text-xl font-bold">{agent ? "Reinstalar " + agent.name : "Conectar computador"}</h2>
      <CloseButton disabled={busy} onClick={close} />
    </header>
    {ready ? <div className="mt-3 grid gap-4">
      <Notice severity="success">Instalador baixado. Vale por 30 minutos e uma instalação.</Notice>
      <ol className="grid list-decimal gap-2 pl-5">
        <li>No computador da impressora, {startup === "boot"
          ? <>clique com o botão direito em <b>Primos-Impressora.cmd</b> e escolha <b>Executar como administrador</b>.</>
          : <>abra <b>Primos-Impressora.cmd</b> com a conta que vai imprimir.</>}</li>
        <li>Aguarde <b>Pronto</b> e confira se o computador aparece como <b>Conectado</b>.</li>
        <li>No servidor, confira o destino <b>Outro PC</b> e toque em <b>Testar</b>.</li>
      </ol>
      <Button variant="contained" className="min-h-12" onClick={close}>Concluir</Button>
    </div> : <div className="mt-3 grid gap-4">
      <Field label="Nome do computador" value={name} placeholder="Balcão" input={{ maxLength: 48 }} disabled={busy}
        onChange={e => setName(e.target.value)} />
      <Field label="Endereço do servidor" value={server} input={{ inputMode: "url", maxLength: 200 }} disabled={busy}
        onChange={e => setServer(e.target.value)} />
      <ChoiceGroup label="Iniciar o agente" value={startup} change={setStartup} disabled={busy}
        options={[["boot", "Ao ligar o PC"], ["login", "Ao entrar no Windows"]]}
        hint={startup === "boot" ? "Imprime antes do login. Requer administrador e impressora instalada para todo o computador."
          : "Use para impressoras da sua conta. É preciso entrar no Windows para imprimir."} />
      {error && <Notice severity="error">{error}</Notice>}
      <Button variant="contained" className="min-h-12" disabled={busy || !name.trim() || !server.trim()} onClick={() => void install()}>
        {busy ? "Gerando…" : "Baixar instalador"}</Button>
    </div>}
  </Modal>
}

function RemoveDialog({ agent, printers, close, done }: { agent: PrintAgent; printers: string[]; close: () => void; done: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function remove() {
    setBusy(true)
    setError("")
    try {
      await post({ action: "remove", id: agent.id })
      done()
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível remover.")
      setBusy(false)
    }
  }
  return <Modal aria-label="Remover computador" onClose={close} onCancel={e => { if (busy) e.preventDefault() }}>
    <h2 className="text-xl font-bold">Remover {agent.name}?</h2>
    {printers.length > 0 && <div className="mt-3"><Notice severity="warning">Deixam de imprimir: {printers.join(", ")}.</Notice></div>}
    {error && <div className="mt-3"><Notice severity="error">{error}</Notice></div>}
    <div className="mt-5 grid gap-4">
      <Button className="min-h-12" variant="outlined" disabled={busy} onClick={close}>Voltar</Button>
      <Button className="min-h-12" variant="contained" color="error" disabled={busy} onClick={() => void remove()}>Remover computador</Button>
    </div>
  </Modal>
}

const state = (agent: PrintAgent) => !agent.installed ? "Aguardando instalação" : agent.online ? "Conectado" : "Sem conexão"

export default function PrintAgents({ data, reload }: { data: PrintPanel; reload: () => void }) {
  const [dialog, setDialog] = useState<{ type: "install" | "remove"; agent: PrintAgent | null }>()
  const close = () => setDialog(undefined)
  const printersOf = (agent: PrintAgent) => data.printers.filter(p => agentTarget(p.target)?.id === agent.id).map(p => p.name)
  return <section aria-label="Computadores com impressora" className={managementPanel}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-bold">Computadores com impressora</h2>
      <Button variant="outlined" onClick={() => setDialog({ type: "install", agent: null })}>Conectar computador</Button>
    </div>
    {!data.agents.length && <p>Nenhum computador conectado.</p>}
    {data.agents.map(agent => {
      const queues = agent.queues.filter(q => q.supported).map(q => q.name)
      return <div key={agent.id} className={managementRow}>
        <div className="mr-auto min-w-0 [overflow-wrap:anywhere]">
          <b>{agent.name}</b> · <span className={agent.installed && !agent.online ? "font-bold text-danger" : ""}>{state(agent)}</span>
          {agent.installed && agent.info && <small>{agentDescription(agent.info)}</small>}
          {agent.installed && <small>{agent.info?.spooler === false ? "Não foi possível consultar as impressoras do Windows."
            : queues.join(", ") || "Nenhuma impressora compatível no Windows"}</small>}
        </div>
        <div className="flex flex-wrap gap-4">
          <Button aria-label={"Reinstalar " + agent.name} onClick={() => setDialog({ type: "install", agent })}>Reinstalar</Button>
          <Button color="error" aria-label={"Remover " + agent.name} onClick={() => setDialog({ type: "remove", agent })}>Remover</Button>
        </div>
      </div>
    })}
    {dialog?.type === "install" && <InstallDialog agent={dialog.agent} addresses={data.addresses} origin={data.origin} close={close} done={reload} />}
    {dialog?.type === "remove" && dialog.agent && <RemoveDialog agent={dialog.agent} printers={printersOf(dialog.agent)} close={close} done={reload} />}
  </section>
}
