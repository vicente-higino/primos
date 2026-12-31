import { useEffect, useState } from "react"
import Button from "@mui/material/Button"
import { request } from "./api"
import { networkIP, paperLabels, paperPrefix, privateIPv4, targetName, type Paper, type PrintAgent, type WindowsQueue } from "./printing"
import { ChoiceGroup, Field, Loading } from "./ui"

function WindowsPrinters({ target, change }: { target: string; change: (value: string) => void }) {
  const [queues, setQueues] = useState<WindowsQueue[]>([])
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    request<{ queues: WindowsQueue[] }>("/api/printers/windows", { signal })
      .then(result => { if (!signal.aborted) setQueues(result.queues) })
      .catch(() => { if (!signal.aborted) setError("Confira o serviço de impressão e o driver no PC Windows do servidor.") })
      .finally(() => { if (!signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [refresh])
  const name = target.slice(8)
  const missing = name && !queues.some(q => q.name === name && q.supported)
  return <div className="grid min-w-0 gap-2">
    {queues.length > 0 && <ChoiceGroup label="Impressoras do servidor" maxButtons={6}
      value={missing ? "" : name} change={v => change("windows:" + v)}
      options={queues.map(q => [q.name, q.name, { disabled: !q.supported, detail: q.supported ? undefined : "Incompatível" }])} />}
    {loading ? <Loading row>Buscando impressoras no servidor…</Loading> : <p role="status" className="text-sm">{error ||
      (missing ? "Fila indisponível · " + name : !queues.some(q => q.supported)
        ? "Instale uma impressora térmica no Windows e atualize a lista."
        : "Confira a bobina e o corte nas preferências do driver do Windows.")}</p>}
    <Button className="min-h-12" variant="outlined" disabled={loading}
      onClick={() => { setError(""); setQueues([]); setLoading(true); setRefresh(v => v + 1) }}>Atualizar lista</Button>
  </div>
}

function NetworkPrinter({ target, change }: { target: string; change: (value: string) => void }) {
  const ip = networkIP(target)
  const sensor = target.startsWith(paperPrefix)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const valid = privateIPv4(ip)
  async function check() {
    setBusy(true)
    try {
      const result = await request<{ connected: boolean; paper?: Paper }>("/api/printers/check", { method: "POST", body: JSON.stringify({ ip, sensor }) })
      setMessage(result.paper ? paperLabels[result.paper] : result.connected ? "Porta 9100 acessível. Salve e use Testar para conferir o papel."
        : "Sem conexão. Confira o IP, a rede e a alimentação da impressora.")
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao verificar a conexão.") }
    finally { setBusy(false) }
  }
  return <div className="grid gap-2">
    <Field label="IP da impressora" value={ip} placeholder="192.168.1.50" input={{ inputMode: "decimal", maxLength: 15 }}
      disabled={busy} error={!!ip && !valid} onChange={e => { setMessage(""); change((sensor ? paperPrefix : "tcp:") + e.target.value.trim().replaceAll(",", ".")) }}
      hint={ip && !valid ? "Use um IPv4 privado, como 192.168.1.50." : "ESC/POS na porta 9100. Use um IP fixo na rede local."} />
    <ChoiceGroup label="Sensor de papel" disabled={busy} value={sensor ? "on" : "off"}
      options={[["off", "Sem consulta"], ["on", "Consultar ESC/POS"]]}
      change={value => { setMessage(""); change((value === "on" ? paperPrefix : "tcp:") + ip) }}
      hint={sensor ? "Teste antes de salvar. Sem papel ou sem resposta válida, a via fica bloqueada nesta impressora."
        : "Ative só em modelos com consulta de papel DLE EOT 4."} />
    <Button className="min-h-12" variant="outlined" disabled={busy || !valid} onClick={check}>
      {busy ? "Verificando…" : "Testar conexão"}</Button>
    {message && <p role="status" className="text-sm">{message}</p>}
  </div>
}

function AgentPrinters({ target, agents, change }: { target: string; agents: PrintAgent[]; change: (value: string) => void }) {
  const options = agents.filter(a => a.installed).flatMap(a => a.queues.map(q => ["agent:" + a.id + ":" + q.name, q.name,
    { disabled: !q.supported, detail: a.name + (!q.supported ? " · Incompatível" : a.online ? "" : " · Sem conexão") }] as const))
  const missing = target !== "agent:" && !options.some(([value]) => value === target)
  return <div className="grid min-w-0 gap-2">
    {options.length > 0 && <ChoiceGroup label="Impressoras dos outros computadores" maxButtons={6}
      value={missing || target === "agent:" ? "" : target} change={change} options={options} />}
    {missing ? <p role="status" className="text-sm">Impressora indisponível · {targetName(target, agents)}</p>
      : !options.length && <p role="status" className="text-sm">Nenhum computador conectado. Use Conectar computador na tela Impressoras.</p>}
  </div>
}

type Props = { target: string; original: string; local: boolean; agents: PrintAgent[]; change: (value: string) => void }
export default function PrinterDestination({ target, original, local, agents, change }: Props) {
  const mode = target.startsWith("windows:") ? "windows:" : target.startsWith("tcp:") ? "tcp:" : target.startsWith("agent:") ? "agent:" : "virtual"
  if (!local) return <div><b>{targetName(target, agents)}</b><p>Para alterar o destino, abra o Primos no computador do servidor.</p></div>
  return <div className="grid min-w-0 gap-3">
    <ChoiceGroup label="Destino" value={mode} options={[["virtual", "Virtual"], ["windows:", "Windows"], ["agent:", "Outro PC"], ["tcp:", "Rede por IP"]]}
      change={value => { if (value !== mode) change(original.startsWith(value) ? original : value) }}
      hint={mode === "virtual" ? "Simula a impressão no servidor." : "Confirme o destino antes de enviar dados de clientes."} />
    {mode === "windows:" && <WindowsPrinters target={target} change={change} />}
    {mode === "agent:" && <AgentPrinters target={target} agents={agents} change={change} />}
    {mode === "tcp:" && <NetworkPrinter target={target} change={change} />}
  </div>
}
