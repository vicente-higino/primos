import { useEffect, useRef, useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import GuidedOrder from "./GuidedOrder"
import { aiWithdrawal, type Guide } from "./guide"
import OrderNotices, { type NoticeSnapshot } from "./OrderNotices"
import { summaryClass } from "./styles"
import { request } from "./api"
import { useLive } from "./live"
import { Notice } from "./Shell"
import { ChoiceGroup, Field, Loading } from "./ui"
import usePhoneMatch from "./usePhoneMatch"
import type { Customer } from "./customers"
import type { OrderStatus } from "./domain"

const authors = { customer: "Cliente", phone: "Celular da equipe", companion: "Segundo celular",
  web: "WhatsApp Web", staff: "Equipe · Primos", bot: "Automático · Simulação" }
const samples = { photo: "Foto da entrada com portão azul", voice: "Quero dois xis tudo sem cebola e uma batata média",
  location: "Localização · Rua de Teste, 20" }
type Origin = keyof typeof authors
type Sender = Exclude<Origin, "bot">
type Message = {
  id: number
  body: string
  kind: keyof typeof samples | "text" | "notice" | "guide" | "pilot"
  origin: Origin
  createdAt: string
  order: { number: string; canceledAt: string | null; status: OrderStatus } | null
}
function author(message: Message) {
  if (message.kind === "pilot") return "IA · Envio aceito pelo provedor"
  if (message.kind === "guide" && message.origin === "bot") return "Pedido guiado · Simulação"
  return message.kind === "notice" ? "Aviso de pedido · Simulação" : authors[message.origin]
}
const modes = { manual: "Manual", waiting: "Na fila", human: "Em atendimento", automatic: "Automático" }
type Conversation = NoticeSnapshot & {
  guide?: Guide | null
  id: string; name: string; phone: string; messages: Message[]
  aiPause: string | null; aiAfter: number
  version: number; mode: keyof typeof modes; assignee: string | null; disconnected: boolean; replyAt: string | null
  _count: { messages: number }
  audit: { id: number; actor: string; action: string; createdAt: string }[]
}
function status(t: Conversation) {
  if (t.disconnected) return "Sem conexão simulada · Pendentes: " + t._count.messages
  if (t.guide?.stage === "confirmed") return "Aguardando aceite da equipe"
  return modes[t.mode] + (t.assignee ? " · " + t.assignee : "")
}
const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })
const endpoint = "/api/messaging"

const statuses = { new: "Novo", preparing: "Em preparo", ready: "Pronto", completed: "Concluído" }
type Props = {
  reply: boolean
  newId: () => string
  draftId?: number
  start: (message: Message, thread: Conversation, profile?: Customer) => void
}

export default function Messaging({ reply, newId, draftId, start }: Props) {
  const { orders, online } = useLive()
  const [threads, setThreads] = useState<Conversation[]>()
  const [selected, select] = useState("")
  const [refresh, reload] = useState(0)
  const [error, setError] = useState("")
  const [failure, setFailure] = useState("")
  const [pending, setPending] = useState(false)
  const submitted = useRef(0)
  // Queue snapshots also change on reconnect and after a committed simulated event.
  useEffect(() => {
    const controller = new AbortController()
    const revision = refresh
    void request<Conversation[]>(endpoint, { signal: controller.signal }).then(rows => {
      if (controller.signal.aborted) return
      setThreads(rows.sort((a, b) => b.messages[0].id - a.messages[0].id))
      setError("")
    }).catch(() => {
      if (!controller.signal.aborted) setError("Não foi possível atualizar as conversas.")
    })
    .finally(() => { if (!controller.signal.aborted && revision >= submitted.current) setPending(false) })
    return () => controller.abort()
  }, [orders, refresh])

  async function submit(data: object, path = endpoint) {
    submitted.current = refresh + 1
    setPending(true)
    setFailure("")
    try {
      await request(path, { method: "POST", body: JSON.stringify(data) })
      return true
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Não foi possível salvar a simulação.")
      return false
    } finally { reload(count => count + 1) }
  }
  const thread = threads?.find(t => t.id === selected)
  return <section aria-label="Atendimento simulado">
    <h1 className="text-2xl font-bold">WhatsApp · Simulação</h1>
    <p className="mb-4 text-muted">Use dados fictícios. As respostas digitadas aqui são simuladas. Em Teste de conexão, o agente iniciado no terminal pode responder pelo WhatsApp.</p>
    {error && <Notice severity="error" action={<Button onClick={() => reload(n => n + 1)}>Atualizar</Button>}>{error}</Notice>}
    {failure && <Notice severity="error">{failure}</Notice>}
    {!threads && !error && <Loading page>Carregando conversas…</Loading>}
    {threads?.length === 0 && (reply
      ? <Button variant="contained" disabled={pending || !online} onClick={() => void submit({ action: "start" })}>Iniciar conversas de exemplo</Button>
      : <p>Nenhuma conversa. Peça à equipe para iniciar a simulação.</p>)}
    {!!threads?.length && <div className="grid overflow-hidden rounded-lg border border-rule bg-white min-[800px]:grid-cols-[minmax(16rem,30%)_1fr]">
      <div className={`min-w-0 border-rule min-[800px]:border-r ${thread ? "max-[799px]:hidden" : ""}`}>
        <h2 className="border-b border-rule p-4 font-bold">Conversas</h2>
        {threads.map(t => {
          const last = t.messages[0]
          return <button type="button" key={t.id} onClick={() => select(t.id)} disabled={pending}
            aria-pressed={thread?.id === t.id}
            className="grid w-full cursor-pointer gap-1 border-b border-rule p-4 text-left hover:bg-chip focus-visible:outline-2 focus-visible:-outline-offset-2 aria-pressed:bg-pressed aria-pressed:text-white">
            <strong>{t.name}</strong>
            <small className="truncate">{status(t)}
              {t.notices.some(n => n.state === "approval" || n.state === "failed") && " · Revisar avisos"}
            </small>
            <span className="truncate">{last.body}</span>
            <small>{last.order ? "Pedido #" + last.order.number : last.origin === "customer" ? "Aguardando resposta" : author(last)} · {time.format(new Date(last.createdAt))}</small>
          </button>
        })}
      </div>
      {thread ? <Thread key={thread.id} thread={thread} newId={newId} start={start} draftId={draftId} reply={reply} submit={submit} failure={failure}
        disabled={!online || pending} back={() => select("")} />
        : <p className="m-auto p-6 text-muted max-[799px]:hidden">Selecione uma conversa para começar.</p>}
    </div>}
  </section>
}

function Thread({ thread, reply, newId, disabled, submit, failure, back, start, draftId }: Props & {
  thread: Conversation; disabled: boolean; failure: string; submit: (data: object, path?: string) => Promise<boolean>; back: () => void
}) {
  const [body, setBody] = useState("")
  const composedFor = useRef<number | undefined>(undefined)
  const [sender, setOrigin] = useState<Sender>("staff")
  const [kind, setKind] = useState<Exclude<Message["kind"], "notice" | "guide">>("text")
  const [history, setHistory] = useState<Message[]>([])
  const [loading, setLoading] = useState(false)
  const [historyError, setHistoryError] = useState(false)
  const { staff } = useLive()
  const lookup = !!staff?.permissions.includes("orders.create")
  const owned = thread.assignee === staff?.login
  const canAssign = reply && !!staff?.permissions.includes("messaging.assign")
  const canControl = reply && (!thread.assignee || owned || canAssign)
  const canRecover = reply && thread.id !== "action-test" && staff?.permissions.includes("messaging.recover")
  const withdrawn = thread.aiPause === aiWithdrawal
  const blocked = thread.disconnected || (!!thread.assignee && !owned)
  const origin = blocked && sender === "staff" ? "customer" : sender
  const control = (action: string, login?: string) => submit({ action, login, conversationId: thread.id, version: thread.version })
  const { match } = usePhoneMatch(thread.phone, lookup)
  const composer = useRef<HTMLFormElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const event = useRef("")
  useEffect(() => {
    if (window.matchMedia("(max-width: 799px)").matches)
      log.current?.closest("section")?.scrollIntoView({ block: "start" })
  }, [])
  const inbound = thread.messages.find(m => m.origin === "customer")
  const customerMessage = thread.messages.find(m => m.origin === "customer" && (m.kind !== "guide" || m.order))
  const messages = history.length ? history : thread.messages
  const latest = messages[0].id
  async function older() {
    setLoading(true)
    setHistoryError(false)
    try {
      const query = new URLSearchParams({ conversationId: thread.id, before: String(messages.at(-1)!.id) })
      const page = await request<Message[]>(endpoint + "/history?" + query)
      if (page.length) setHistory(page)
      else setHistoryError(true)
    } catch { setHistoryError(true) }
    finally { setLoading(false) }
  }
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [latest])

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!body.trim() || disabled) return
    event.current ||= newId()
    const recapId = origin === "customer" && kind === "text" &&
      /^confirmo o pedido[.!]?$/i.test(body.trim()) ? composedFor.current : undefined
    if (await submit({ action: "message", conversationId: thread.id, recapId, kind, origin, eventId: event.current, body })) {
      event.current = ""
      setKind("text")
      setBody("")
      setOrigin("staff")
    }
  }

  return <div className="min-w-0">
    <header className="flex flex-wrap items-center gap-3 p-3">
      <Button className="min-[800px]:hidden" onClick={back}>Voltar</Button>
      <div className="min-w-0 flex-[1_1_12rem] [overflow-wrap:anywhere]">
        <h2 className="font-bold">{thread.name}</h2>
        <p className="text-sm text-muted">{thread.phone}</p>
        {lookup && <p className="text-sm">{match ? "Cadastro encontrado · " + match.name
          : match === null ? "Sem cadastro" : "Cadastro não confirmado"}</p>}
      </div>
      {lookup && !blocked && !history.length && !thread.guide && customerMessage && !customerMessage.order &&
        <Button variant="contained" className="max-[500px]:w-full" disabled={disabled}
          onClick={() => start(customerMessage, thread, match ?? undefined)}>
          {draftId === customerMessage.id ? "Continuar pedido" : "Novo pedido"}
        </Button>}
    </header>
    <div className="flex flex-wrap items-center gap-2 border-t border-rule px-3 py-1">
      <div role="status" className="grow py-1 text-sm [overflow-wrap:anywhere]">
        <strong>{status(thread)}</strong>
        {thread.mode === "automatic" && <p>{thread.replyAt ? "Resposta agendada · Assuma para cancelar."
          : "Resposta após 15 s de uma nova mensagem do cliente."}</p>}
      </div>
      {thread.disconnected ? canRecover &&
        <Button variant="contained" disabled={disabled} onClick={() => control("reconnect")}>Reconectar e sincronizar</Button>
        : canControl && <>
          {!owned && <Button disabled={disabled} variant="outlined" onClick={() => control("take")}>Assumir atendimento</Button>}
          {thread.mode === "human" && <Button disabled={disabled} onClick={() => control("release")}>Devolver à fila</Button>}
          {thread.id !== "action-test" && !withdrawn && thread.mode !== "automatic" && staff?.permissions.includes("messaging.automate") &&
            <Button disabled={disabled} onClick={() => control("automatic")}>
              {thread.mode === "manual" ? "Ativar automático" : "Retomar automático"}
            </Button>}
        </>}
    </div>
    {thread.id !== "action-test" && thread.aiPause && <section className="grid gap-2 border-t border-rule p-3">
      <p role="status"><strong>IA pausada</strong> · {thread.aiPause}</p>
      {withdrawn ? <p>Para autorizar novamente, simule “Autorizo o uso de IA” como cliente.</p> :
        reply && lookup && !blocked && <Button variant="outlined" disabled={disabled}
          onClick={() => control("resumeAi")}>Retomar assistência</Button>}
      <p className="text-sm text-muted">O pedido guiado continua disponível. Retomar a assistência não envia mensagens.</p>
    </section>}
    {thread.id !== "action-test" && <OrderNotices chat={thread} disabled={disabled} reply={reply} approve={canControl}
      manage={reply && !!staff?.permissions.includes("messaging.automate")}
      send={data => submit({ ...data, conversationId: thread.id, version: thread.version })} />}
    {messages.length === 100 && <Button disabled={loading} onClick={older}>Mensagens anteriores</Button>}
    {!!history.length && <Button disabled={loading} onClick={() => { setHistory([]); setHistoryError(false) }}>Voltar às recentes</Button>}
    {historyError && <p role="status">Não há mais mensagens disponíveis no momento.</p>}
    <div ref={log} role="log" aria-label="Mensagens" tabIndex={0}
      className="flex h-[clamp(11rem,36dvh,30rem)] flex-col gap-3 overflow-y-auto border-y border-rule bg-canvas p-3">
      {[...messages].reverse().map(message =>
        <div key={message.id} className={`max-w-[90%] rounded-lg px-3 py-2 [overflow-wrap:anywhere] ${message.origin === "customer" ? "self-start bg-white" : "self-end bg-pressed text-white"}`}>
          <small>{author(message)} · {time.format(new Date(message.createdAt))}</small>
          {message.kind !== "text" && message.kind !== "notice" && message.kind !== "guide" && message.kind !== "pilot" && <strong className="block text-sm">
            {{ photo: "Foto", voice: "Áudio", location: "Localização" }[message.kind]} · Exemplo
          </strong>}
          <p className="whitespace-pre-wrap">{message.body}</p>
          {message.order && <strong className="block text-ok">Pedido #{message.order.number} · {message.order.canceledAt ? "Cancelado" : statuses[message.order.status]}</strong>}
        </div>)}
    </div>
    {reply && lookup && thread.id !== "action-test" && !history.length &&
      <GuidedOrder thread={thread} profile={match} newId={newId} disabled={disabled || blocked}
        canRecover={!!canRecover}
        source={!thread.aiPause && inbound && inbound.id > thread.aiAfter && !inbound.order && (inbound.kind === "text" || inbound.kind === "voice")
          ? { id: inbound.id, body: inbound.body, voice: inbound.kind === "voice" } : undefined}
        release={() => control("release")} canAsk={!body && kind === "text"}
        ask={question => {
          event.current = ""
          setOrigin("staff")
          setBody(question)
          requestAnimationFrame(() => composer.current?.querySelector("input")?.focus())
        }}
        failure={failure} applyAi={data => submit(data, endpoint + "/ai")} send={data => submit(data, endpoint + "/guide")} />}
    {reply && !history.length && <form ref={composer} onSubmit={send} className="grid gap-3 p-3">
      <ChoiceGroup label="Simular mensagem de" compact className="max-[540px]:[&_button]:basis-[28%]!" options={[["staff", "Equipe", { disabled: blocked }], ["customer", "Cliente"], ["phone", "Celular"], ["companion", "2º celular"], ["web", "Web"]]}
        value={origin} disabled={disabled} change={value => { event.current = ""; setOrigin(value) }} />
      {kind !== "text" && <div><Button disabled={disabled} onClick={() => {
        event.current = ""; setBody(""); setKind("text")
      }}>Remover exemplo</Button></div>}
      <Field label={kind === "voice" ? "Transcrição fictícia" : "Mensagem"} input={{ maxLength: 1000, readOnly: kind === "photo" || kind === "location" }} value={body} disabled={disabled}
        onChange={e => {
          event.current = ""
          composedFor.current = thread.guide?.stage === "review" ? thread.guide.recapId : undefined
          setBody(e.target.value)
        }}
        action={<Button variant="contained" type="submit" disabled={disabled || !body.trim()}>Simular</Button>} />
      <details>
        <summary className={summaryClass}>Simular anexo ou localização</summary>
        <div className="flex flex-wrap gap-2">
          {(["photo", "voice", "location"] as const).map(key =>
            <Button key={key} disabled={disabled || (!!body && kind === "text")} variant="outlined" aria-pressed={kind === key}
              onClick={() => { event.current = ""; setKind(key); setBody(samples[key]) }}>
              {{ photo: "Foto", voice: "Áudio", location: "Localização" }[key]}
            </Button>)}
        </div>
        <p className="text-sm text-muted">Use o campo vazio para inserir um exemplo fictício. Nenhum arquivo é enviado.</p>
      </details>
    </form>}
    <div className="border-t border-rule px-3">
      {canAssign && !thread.disconnected && <Transfer disabled={disabled} assign={login => control("assign", login)} />}
      {canRecover && !thread.disconnected && <div className="flex flex-wrap gap-2">
        <Button disabled={disabled} onClick={() => control("disconnect")}>Simular queda</Button>
        <Button disabled={disabled} onClick={() => control("replay")}>Repetir último evento</Button>
      </div>}
      <details>
        <summary className={summaryClass}>Registro de atendimento</summary>
        {!thread.audit.length && <p>Nenhuma ação registrada.</p>}
        <ol className="pb-3 text-sm [overflow-wrap:anywhere]">{thread.audit.map(entry =>
          <li className="py-1" key={entry.id}>{time.format(new Date(entry.createdAt))} · {entry.actor} · {entry.action}</li>)}</ol>
      </details>
    </div>
  </div>
}

function Transfer({ disabled, assign }: { disabled: boolean; assign: (login: string) => Promise<boolean> }) {
  const [agents, setAgents] = useState<string[]>()
  const [selected, select] = useState("")
  return <details onToggle={e => {
    if (e.currentTarget.open) {
      select("")
      void request<string[]>(endpoint + "/agents").then(setAgents).catch(() => setAgents([]))
    }
  }}>
    <summary className={summaryClass}>Atribuir atendimento</summary>
    {agents && (agents.length ? <>
      <ChoiceGroup label="Atendente" value={selected} change={select} disabled={disabled}
        maxButtons={6} options={agents.map(login => [login, login])} />
      <Button disabled={disabled || !selected} onClick={async () => {
        if (await assign(selected)) select("")
      }}>Confirmar atribuição</Button>
    </> : <p>Lista indisponível. Feche e abra para tentar novamente.</p>)}
  </details>
}
