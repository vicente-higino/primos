import { useEffect, useRef, useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import { request } from "./api"
import { useLive } from "./live"
import { Notice } from "./Shell"
import { ChoiceGroup, Field } from "./ui"
import usePhoneMatch from "./usePhoneMatch"
import type { Customer } from "./customers"
import type { OrderStatus } from "./domain"

type Origin = "customer" | "staff" | "phone"
type Message = {
  id: number
  body: string
  origin: Origin
  createdAt: string
  order: { number: string; canceledAt: string | null; status: OrderStatus } | null
}
type Conversation = { id: string; name: string; phone: string; messages: Message[] }
const authors = { customer: "Cliente", phone: "Celular da equipe", staff: "Equipe · Primos" }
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
  // Queue snapshots also change on reconnect and after a committed simulated event.
  useEffect(() => {
    const controller = new AbortController()
    void request<Conversation[]>(endpoint, { signal: controller.signal }).then(rows => {
      if (controller.signal.aborted) return
      setThreads(rows.sort((a, b) => b.messages[0].id - a.messages[0].id))
      setError("")
    }).catch(() => {
      if (!controller.signal.aborted) setError("Não foi possível atualizar as conversas.")
    })
    return () => controller.abort()
  }, [orders, refresh])

  async function submit(data: object) {
    setPending(true)
    setFailure("")
    try {
      await request(endpoint, { method: "POST", body: JSON.stringify(data) })
      reload(count => count + 1)
      return true
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Não foi possível salvar a simulação.")
      return false
    } finally { setPending(false) }
  }
  const thread = threads?.find(t => t.id === selected)
  return <section aria-label="Atendimento simulado">
    <h1 className="text-2xl font-bold">WhatsApp · Simulação</h1>
    <p className="mb-4 text-muted">Use dados fictícios. Nenhuma mensagem sai do Primos.</p>
    {error && <Notice severity="error" action={<Button onClick={() => reload(n => n + 1)}>Atualizar</Button>}>{error}</Notice>}
    {failure && <Notice severity="error">{failure}</Notice>}
    {!threads && !error && <p role="status">Carregando conversas…</p>}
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
            <span className="truncate">{last.body}</span>
            <small>{last.order ? "Pedido #" + last.order.number : last.origin === "customer" ? "Aguardando resposta" : authors[last.origin]} · {time.format(new Date(last.createdAt))}</small>
          </button>
        })}
      </div>
      {thread ? <Thread key={thread.id} thread={thread} newId={newId} start={start} draftId={draftId} reply={reply} submit={submit}
        disabled={!online || pending} back={() => select("")} />
        : <p className="m-auto p-6 text-muted max-[799px]:hidden">Selecione uma conversa para começar.</p>}
    </div>}
  </section>
}

function Thread({ thread, reply, newId, disabled, submit, back, start, draftId }: Props & {
  thread: Conversation; disabled: boolean; submit: (data: object) => Promise<boolean>; back: () => void
}) {
  const [body, setBody] = useState("")
  const [origin, setOrigin] = useState<Origin>("staff")
  const { staff } = useLive()
  const lookup = !!staff?.permissions.includes("orders.create")
  const match = usePhoneMatch(thread.phone, lookup)
  const log = useRef<HTMLDivElement>(null)
  const event = useRef("")
  useEffect(() => {
    if (window.matchMedia("(max-width: 799px)").matches)
      log.current?.closest("section")?.scrollIntoView({ block: "start" })
  }, [])
  const customerMessage = thread.messages.find(m => m.origin === "customer")
  const latest = thread.messages[0].id
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [latest])

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!body.trim() || disabled) return
    event.current ||= newId()
    if (await submit({ action: "message", conversationId: thread.id, origin, eventId: event.current, body })) {
      event.current = ""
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
      {lookup && customerMessage && !customerMessage.order &&
        <Button variant="contained" className="max-[500px]:w-full" disabled={disabled}
          onClick={() => start(customerMessage, thread, match ?? undefined)}>
          {draftId === customerMessage.id ? "Continuar pedido" : "Novo pedido"}
        </Button>}
    </header>
    <div ref={log} role="log" aria-label="Mensagens" tabIndex={0}
      className="flex h-[clamp(11rem,36dvh,30rem)] flex-col gap-3 overflow-y-auto border-y border-rule bg-canvas p-3">
      {[...thread.messages].reverse().map(message =>
        <div key={message.id} className={`max-w-[90%] rounded-lg px-3 py-2 [overflow-wrap:anywhere] ${message.origin === "customer" ? "self-start bg-white" : "self-end bg-pressed text-white"}`}>
          <small>{authors[message.origin]} · {time.format(new Date(message.createdAt))}</small>
          <p className="whitespace-pre-wrap">{message.body}</p>
          {message.order && <strong className="block text-ok">Pedido #{message.order.number} · {message.order.canceledAt ? "Cancelado" : statuses[message.order.status]}</strong>}
        </div>)}
    </div>
    {reply && <form onSubmit={send} className="grid gap-3 p-3">
      <ChoiceGroup label="Simular mensagem de" compact options={[["staff", "Equipe"], ["customer", "Cliente"], ["phone", "Celular"]]}
        value={origin} disabled={disabled} change={value => { event.current = ""; setOrigin(value) }} />
      <Field label="Mensagem" input={{ maxLength: 1000 }} value={body} disabled={disabled}
        onChange={e => { event.current = ""; setBody(e.target.value) }}
        action={<Button variant="contained" type="submit" disabled={disabled || !body.trim()}>Simular</Button>} />
    </form>}
  </div>
}
