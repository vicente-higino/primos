import { useRef, useState } from "react"
import { usePolling } from "./usePolling"
import Button from "@mui/material/Button"
import { request } from "./api"
import { ChoiceGroup, CloseButton, FilterButton, FilterGroup, Modal, Loading } from "./ui"
import { equipmentWarnings, orderTypes, paperLabels, paperPrefix, printLabels, routeWarnings, targetName, triggers, typedTriggers, printStates, type PrinterConfig, type PrintPanel, type QueueEntry } from "./printing"
import { Notice } from "./Shell"
import { managementPanel, managementRow } from "./styles"
import ReasonField from "./ReasonField"
import PrintAgents from "./PrintAgents"
import PrinterEditor from "./PrinterEditor"
import PrinterSetup from "./PrinterSetup"
import { typeLabels } from "./ticketLabels"
import { useStations } from "./useStations"

const endpoint = "/api/printers"
const actionNames = { retry: "Tentar novamente", redirect: "Redirecionar", reprint: "Imprimir 2ª via", dismiss: "Encerrar sem imprimir" }
type Action = keyof typeof actionNames
const reasons: Record<Action, string[]> = {
  retry: ["Papel acabou", "Impressora desligada", "Sem conexão"], redirect: ["Impressora parada", "Destino errado"],
  reprint: ["Não saiu", "Ilegível", "Via perdida"], dismiss: ["Já saiu", "Pedido cancelado", "Não precisa mais"],
}
type Preview = { text: string; captured: boolean }

// randomUUID is unavailable on the private HTTP phone launcher.
function requestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return [...bytes].map((v, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0")).join("")
}

export function PrinterAlert() {
  const { data } = usePolling<{ problems: number; issues?: string[] }>(endpoint + "/alerts", true, 10000)
  if (!data?.problems && !data?.issues?.length) return null
  return <Notice severity="warning">{data.problems > 0 && <>Impressões para conferir · {data.problems}. </>}
    {data.issues?.[0]} Acesse Gestão → Impressoras.</Notice>
}

function JobDialog({ job, data, busy, error, close, submit }: {
  job: QueueEntry; data: PrintPanel; busy: boolean; error: string; close: () => void; submit: (command: object) => void
}) {
  const { data: preview, failed } = usePolling<Preview>(endpoint + "/jobs/" + job.id, true, 0)
  const [action, setAction] = useState<Action>()
  const [reason, setReason] = useState("")
  const choose = (next?: Action) => { setAction(next); setReason("") }
  const active = data.printers.filter(p => p.enabled)
  const [destination, select] = useState(active.find(p => p.id === job.printerId)?.id ?? active[0]?.id)
  const [token] = useState(requestId)
  const uncertain = job.status === "uncertain"
  const canMove = ["failed", "pending", "retry"].includes(job.status)
  const canCopy = uncertain || ["captured", "sent"].includes(job.status)
  const needsDestination = action === "reprint" || action === "redirect"
  return <Modal aria-label="Detalhes da impressão" onClose={close} onCancel={e => { if (busy) e.preventDefault() }}>
    <header className="flex items-center justify-between gap-3">
      <h2 className="text-xl font-bold">{job.label}</h2>
      <CloseButton disabled={busy} onClick={close} />
    </header>
    <p className="my-2">{printStates[job.status]} · {job.attempts} {job.attempts === 1 ? "tentativa" : "tentativas"}</p>
    {job.note && <p className="mb-3">{job.note}</p>}
    {uncertain && <Notice severity="warning">Confira se a via saiu antes de repetir. O sistema não tentará de novo sozinho.</Notice>}
    {failed ? <Notice severity="error">Não foi possível abrir a via.</Notice> : preview ? <>
      <b>{preview.captured ? "Via virtual capturada" : "Prévia com as configurações atuais"}</b>
      <pre className="my-3 max-h-[38dvh] overflow-auto bg-kitchen p-3 font-mono text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{preview.text}</pre>
    </> : <Loading>Abrindo via…</Loading>}
    {!action ? <div className="grid gap-3">
      {job.status === "failed" && <Button variant="contained" onClick={() => choose("retry")}>{actionNames.retry}</Button>}
      {canMove && <Button onClick={() => choose("redirect")}>{actionNames.redirect}</Button>}
      {canCopy && <Button onClick={() => choose("reprint")}>{actionNames.reprint}</Button>}
      {(canMove || uncertain) && <Button className="mt-4" color="error" onClick={() => choose("dismiss")}>{actionNames.dismiss}</Button>}
    </div> : <div className="grid gap-3">
      <b>{actionNames[action]}</b>
      {needsDestination && (active.length ? <ChoiceGroup label="Destino da via" maxButtons={6}
        value={String(destination)} change={value => select(Number(value))}
        options={active.map(p => [String(p.id), p.name + " · " + targetName(p.target, data.agents)])} />
        : <Notice severity="warning">Ative uma impressora antes de continuar.</Notice>)}
      <ReasonField reasons={reasons[action]} limit={120} value={reason} change={setReason} />
      {error && <Notice severity="error">{error}</Notice>}
      <Button variant="contained" color={action === "dismiss" ? "error" : "primary"}
        disabled={busy || !reason.trim() || (needsDestination && !active.some(p => p.id === destination))}
        onClick={() => submit({ action, id: job.id, updatedAt: job.updatedAt, requestId: token, reason,
          ...(needsDestination ? { printerId: destination } : {}) })}>Confirmar</Button>
      <Button disabled={busy} onClick={() => choose(undefined)}>Voltar</Button>
    </div>}
  </Modal>
}

/** What comes out by itself, and for which orders when not for all of them. */
function rulesOf(p: PrinterConfig) {
  const typed = p.triggers.some(t => typedTriggers.includes(t)) && p.orderTypes.length < orderTypes.length
  return [triggers.filter(t => p.triggers.includes(t)).map(t => printLabels[t]).join(", ") || "Nada automático",
    ...(typed ? ["Pedidos: " + orderTypes.filter(t => p.orderTypes.includes(t)).map(t => typeLabels[t]).join(", ")] : [])].join(" · ")
}

type Dialog = { type: "setup" } | { type: "config"; printer: PrinterConfig | null } | { type: "job"; job: QueueEntry }
export default function PrinterPanel({ online, refresh }: { online: boolean; refresh: number }) {
  const [filter, setFilter] = useState("all")
  const [before, setBefore] = useState<number[]>([])
  const [reload, update] = useState(0)
  const query = new URLSearchParams({ filter })
  if (before.length) query.set("before", String(before.at(-1)))
  const { data, failed } = usePolling<PrintPanel>(endpoint + "?" + query, online, 2500, refresh + reload)
  const [dialog, setDialog] = useState<Dialog>()
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const { all } = useStations()
  const submitting = useRef(false)
  const queue = useRef<HTMLHeadingElement>(null)
  function show(next?: Dialog) {
    setDialog(next)
    setMessage("")
    setError("")
  }
  async function submit(command: object) {
    if (!online || submitting.current) return
    submitting.current = true
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await request(endpoint, { method: "POST", body: JSON.stringify(command) })
      show()
      setBefore([])
      setFilter("all")
      setMessage(dialog?.type === "setup" ? "Impressoras configuradas." : dialog?.type === "config" ? "Impressora salva." : dialog ? "Operação registrada." : "Teste na fila de impressão.")
      update(n => n + 1)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Confira a fila antes de repetir.")
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  if (!online) return <Notice severity="warning">Reconecte para consultar as impressoras.</Notice>
  if (!data) return failed ? <Notice severity="error">Falha ao carregar. Toque em Atualizar painel.</Notice> : <Loading>Carregando impressoras…</Loading>
  const shared = { data, busy, submit, error, close: () => show() }
  const issues = [...equipmentWarnings(data.printers, data.agents, data.paper), ...routeWarnings(data.printers, all)]
  const selected = dialog?.type === "job" ? data.jobs.find(job => job.id === dialog.job.id) ?? dialog.job : undefined
  return <section aria-label="Impressoras e fila" className="grid gap-4">
    {failed && <Notice severity="error">A fila pode estar desatualizada. Confira a conexão.</Notice>}
    {!dialog && error && <Notice severity="error">{error}</Notice>}
    {message && <Notice severity="success">{message}</Notice>}
    {(data.problems > 0 || issues.length > 0) && <Notice severity="warning" action={data.problems > 0 && <Button onClick={() => {
      setBefore([]); setFilter("problems"); queue.current?.focus()
    }}>Ver falhas</Button>}>
      {data.problems > 0 && <p>Impressões para conferir · {data.problems}. Confira o papel antes de repetir uma via incerta.</p>}
      {issues.map(issue => <p key={issue}>{issue}</p>)}
    </Notice>}
    <div className={managementPanel}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Impressoras</h2>
        <div className="flex flex-wrap gap-2 [&>button]:min-h-12">
          <Button variant="outlined" onClick={() => show({ type: "setup" })}>Configuração pronta</Button>
          <Button variant="contained" onClick={() => show({ type: "config", printer: null })}>Nova impressora</Button>
        </div>
      </div>
      {data.printers.map(p => <div key={p.id} className={managementRow}>
        <div className="mr-auto"><b>{p.name}</b> · {p.enabled ? "Ativa" : "Pausada"}
          <small>{targetName(p.target, data.agents)} · {p.width} mm · {p.copies} {p.copies === 1 ? "via" : "vias"}{p.id === 1 ? " · Padrão" : ""}</small>
          <small>{rulesOf(p)}</small>
          {p.enabled && p.target.startsWith(paperPrefix) && <small>{data.paper?.[p.id]
            ? paperLabels[data.paper[p.id].state] + " · " + new Date(data.paper[p.id].at).toLocaleTimeString("pt-BR")
            : "Aguardando leitura do sensor"}</small>}
          {p.target === "virtual" && p.simulation !== "normal" && <b className="text-warning">Simulação de falha ativa</b>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || !p.enabled} aria-label={"Testar " + p.name}
            onClick={() => void submit({ action: "test", id: p.id, version: p.version, requestId: requestId() })}>Testar</Button>
          <Button aria-label={"Configurar " + p.name} onClick={() => show({ type: "config", printer: p })}>Configurar</Button>
        </div>
      </div>)}
      <small>Protótipo · Virtual guarda a via sem imprimir em papel. Em impressoras físicas, o envio não confirma a saída do papel.</small>
    </div>
    <PrintAgents data={data} reload={() => update(n => n + 1)} />
    <div className={managementPanel}>
      <h2 ref={queue} tabIndex={-1} className="mb-3 text-xl font-bold">Fila de impressão</h2>
      <FilterGroup label="Filtrar impressões" className="mb-3">
        {[["all", "Todas"], ["pending", "Na fila · " + data.pending], ["problems", "Conferir · " + data.problems]].map(([key, label]) =>
          <FilterButton key={key} pressed={filter === key} onClick={() => { setBefore([]); setFilter(key) }}>{label}</FilterButton>)}
      </FilterGroup>
      {!data.jobs.length && <p>Nenhuma impressão nesta lista.</p>}
      {data.jobs.map(job => <div className={managementRow} key={job.id}>
        <div><b>{job.label}</b><small>{new Date(job.createdAt).toLocaleString("pt-BR")} · {data.printers.find(p => p.id === job.printerId)?.name}</small>
          <span className={["failed", "retry", "uncertain"].includes(job.status) ? "font-bold text-danger" : ""}>{printStates[job.status]}</span>
          {job.note && job.status !== "captured" && <small>{job.note}</small>}
        </div>
        <Button aria-label={"Ver impressão " + job.id} onClick={() => show({ type: "job", job })}>Ver via</Button>
      </div>)}
      <div className="mt-2 flex flex-wrap justify-between gap-2">
        {!!before.length && <Button onClick={() => setBefore(before.slice(0, -1))}>Mais recentes</Button>}
        {data.more && <Button onClick={() => setBefore([...before, data.jobs.at(-1)!.id])}>Mais antigas</Button>}
      </div>
    </div>
    {dialog?.type === "setup" && <PrinterSetup {...shared} create={() => show({ type: "config", printer: null })} />}
    {dialog?.type === "config" && <PrinterEditor {...shared} printer={dialog.printer} />}
    {selected && <JobDialog {...shared} job={selected} key={selected.updatedAt} />}
  </section>
}
