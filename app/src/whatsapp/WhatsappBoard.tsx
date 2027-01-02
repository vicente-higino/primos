import { Activity, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react"
import Button from "@mui/material/Button"
import { ApiError, request } from "../api"
import type { RestaurantOrder } from "../domain"
import type { Menu } from "../catalog"
import { channelItems } from "../channelPrices"
import { draftTotal, previewLine } from "../recipes"
import WhatsappProfile from "./WhatsappProfile"
import { Dialog, Submit } from "../financial/parts"
import { HelpButton } from "../help/Help"
import { useLive } from "../live"
import CustomerBook from "../CustomerBook"
import { phoneKey, type Customer } from "../customers"
import type { Access } from "../permissions"
import { Notice } from "../Shell"
import { summaryClass } from "../styles"
import { money } from "../ticketLabels"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup, Loading, PageHeading } from "../ui"
import { useReport } from "../useReport"
import AgentClosed from "./AgentClosed"
import { at, nameOf, phoneText, timeOf } from "./labels"
import { useRoom } from "./useRoom"
import WhatsappList, { Filters, Wait } from "./WhatsappList"
import { ChatAlerts, DraftReading, Messages, type SentEntry } from "./WhatsappMessages"
import WhatsappOrder from "./WhatsappOrder"
import WhatsappPerformance from "./WhatsappPerformance"
import WhatsappMistake from "./WhatsappMistake"
import WhatsappTexts from "./WhatsappTexts"
import { ReadyAnswers } from "./ReadyAnswers"
import type { Ready } from "./answers"
import { WhoIcon } from "./WhatsappWho"
import { whoFill, whoHas } from "./who"
import { newId, returnHours, rewriteLimit, whatsappWarnings, type WhatsappOrder as Sent, type ChatRow, type ChatView, type WhatsappCommand, type WhatsappHealth, type ChatFilter, type WhatsappView, type ChatPlace } from "./model"
import { chatPlace } from "./places"

/** Shows an order opened from a conversation. `repeat` puts it in the draft of that conversation instead of a separate order. */
type ShowOrder = (opened: { id: string; number: string }, close: () => void, repeat?: (order: RestaurantOrder) => void) => ReactNode
/** What was typed and not sent yet, by conversation. The id goes with it, so a second try after a lost answer sends nothing twice. */
type Typed = Map<number, { body: string; id: string }>
/** Answers of the agent being changed before they are approved, by conversation. */
type Edits = Map<number, { outboundId: number; body: string; limit: number }>
/** Before a quote, only the current menu subtotal is known. Never price old choices that no longer fit. */
function draftPrice(chat: ChatView, menu: Menu | null) {
  if (chat.quote) return money(chat.quote.totalCents / 100)
  if (!menu || !chat.draft.lines.length) return ""
  const items = channelItems(menu.items, "WhatsApp")
  try {
    if (chat.draft.lines.some(line => previewLine(line, items).missing.length)) return ""
    return "Itens · " + money(draftTotal(chat.draft.lines, items))
  } catch { return "Confira o cardápio" }
}

/** Whether the profile stays beside the conversation, on this screen. */
const profileKey = "primos-whatsapp-profile"
function storedProfile() { try { return localStorage.getItem(profileKey) !== "hidden" } catch { return true } }

function useCommand(done: () => void) {
  const { online } = useLive(), [busy, setBusy] = useState(false), [error, setError] = useState("")
  async function send(path: string, body: object) {
    setBusy(true); setError("")
    try { await request(path, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) }); return true }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Confira a conversa antes de repetir."); return false }
    finally { setBusy(false); done() }
  }
  return { restore: (body: Sent) => send("/api/whatsapp/order", body), busy, blocked: busy || !online, error, setError, refresh: done, command: (body: WhatsappCommand) => send("/api/whatsapp", body), stop: (stopped: boolean) => send("/api/whatsapp/stop", { stopped }) }
}
type Call = ReturnType<typeof useCommand>
/** Something that would end the payment the customer is making, waiting for whoever asked to say yes. */
type Interrupt = { button: string; body?: string; run: () => Promise<boolean> }

function Status({ health, access, call }: { health: WhatsappHealth; access: Access; call: Call }) {
  const [asking, setAsking] = useState(false), warnings = whatsappWarnings(health)
  const mode = health.mode === "on" ? "Responde sozinho" : "A equipe aprova cada resposta"
  if (health.mode === "off") return <div className="order-3 basis-full [&>*]:mb-0!"><Notice severity="info">Atendente virtual desligado. {health.demo ? "Esta base é de demonstração." : "Responda pelo celular."}</Notice></div>
  return <section aria-label="Situação do atendente" className="contents">
    <div className="order-1 flex min-w-0 flex-[1_1_16rem] flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <div role="status" className="min-w-0 flex-[1_1_9rem] text-sm [overflow-wrap:anywhere]">
        <strong className={health.stopped ? "text-danger" : warnings.length ? "text-warning" : "text-ok"}>{health.stopped ? "Atendente parado" : "Atendente ligado"}</strong>
        <div>{health.stopped ? `Por ${health.stopped.by} em ${at(health.stopped.at)}` : `${mode} · ${health.everyone ? "Todos os clientes" : "Só números escolhidos"}`}</div>
      </div>
      {health.stopped ? access["messaging.automate"] && <Button variant="contained" color="primary" disabled={call.blocked} onClick={() => void call.stop(false)}>Retomar atendente</Button>
        : (access["messaging.reply"] || access["messaging.automate"]) && <Button variant="outlined" color="error" disabled={call.blocked} onClick={() => setAsking(true)}>Parar atendente</Button>}
    </div>
    {warnings.length > 0 && <div className="order-3 basis-full [&>*]:mb-0!"><Notice severity="warning">{warnings.join(" · ")}</Notice></div>}
    {asking && <Dialog title="Parar o atendente do WhatsApp?" busy={call.busy} close={() => setAsking(false)}>
      <form onSubmit={event => { event.preventDefault(); void call.stop(true).then(ok => { if (ok) setAsking(false) }) }}>
        <p>Nenhuma resposta sai mais do Primos. As conversas em andamento passam para a equipe, que continua pelo celular. Um Pix ou cartão ainda não pago deixa de valer. Os pedidos já feitos não mudam.</p>
        <Submit danger busy={call.busy} disabled={call.blocked} error={call.error} back={() => setAsking(false)}>Parar agora</Submit>
      </form>
    </Dialog>}
  </section>
}

function Thread({ id, health, agents, access, call, refresh, back, order, beside, setBeside, typed, edits, seen, next, show }: { /** Who waits longest besides this one. */ next?: ChatRow; show: (id: number) => void; id: number; health: WhatsappHealth; agents: string[]; access: Access; call: Call; refresh: number; back: () => void; order: ShowOrder; beside: boolean; setBeside: (shown: boolean) => void; typed: Typed; edits: Edits; /** Tells the list how the conversation is now. */ seen: (chat: ChatRow) => void }) {
  const { orders, staff, clock, menu } = useLive(), [before, setBefore] = useState(""), [body, setText] = useState(() => typed.get(id)?.body ?? ""), [login, setLogin] = useState(""), [said, setSaid] = useState(""), [ask, setAsk] = useState<"erase" | "mute" | "order" | "mistake" | SentEntry>(), [interrupt, setInterrupt] = useState<Interrupt>()
  const [profile, setProfile] = useState(false), [editing, setEditing] = useState<{ chat: ChatView; previous?: RestaurantOrder; chosen?: ChatPlace }>()
  const [person, setPerson] = useState<{ customer?: Customer; shared: boolean; start?: "edit" }>()
  const [opened, setOpened] = useState<{ id: string; number: string }>()
  const [undo, setUndo] = useState<Sent>(), [opening, setOpening] = useState(false)
  const { data: chat, failed, gone } = useReport<ChatView>(`/api/whatsapp/chat?id=${id}${before ? "&before=" + encodeURIComponent(before) : ""}`, true, refresh, orders)
  const { data: ready } = useReport<Ready[]>("/api/whatsapp/ready", access["messaging.reply"], 0), [picking, setPicking] = useState(false), composer = useRef<HTMLFormElement>(null)
  const log = useRef<HTMLDivElement>(null), last = chat?.entries.at(-1)?.id
  // Whoever is reading further up stays there. The newest message is one tap away.
  const atEnd = useRef(true), [ended, setEnded] = useState(true), [read, setRead] = useState<string>(), unread = !before && !ended && !!last && read !== last
  useEffect(() => { if (log.current && !before && atEnd.current) log.current.scrollTop = log.current.scrollHeight }, [last, before, profile])
  // The keyboard, a notice or a longer answer takes room from the messages. Whoever was at the last one stays there.
  const shown = !!chat
  useEffect(() => {
    const box = log.current
    if (!box) return
    const watch = new ResizeObserver(() => { if (atEnd.current) box.scrollTop = box.scrollHeight })
    watch.observe(box)
    return () => watch.disconnect()
  }, [shown])
  useEffect(() => { if (chat) seen(chat) }, [chat, seen])
  function scrolled() {
    const box = log.current
    // Hidden behind the profile it has no height, and says nothing.
    if (!box?.clientHeight) return
    atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80
    setEnded(atEnd.current)
    if (atEnd.current || ended) setRead(last)
  }
  const toEnd = () => { atEnd.current = true; setEnded(true); if (log.current) log.current.scrollTop = log.current.scrollHeight }
  /** Kept while other conversations are opened. */
  const [rewrite, keepRewrite] = useState(() => edits.get(id))
  const setRewrite = (next: typeof rewrite) => { keepRewrite(next); if (next) edits.set(id, next); else edits.delete(id) }
  const setBody = (text: string) => { setText(text); if (text) typed.set(id, { body: text, id: "" }); else typed.delete(id) }
  if (gone) return <div className="grid justify-items-start gap-3 p-4"><Notice severity="info">Esta conversa não existe mais. Ela foi apagada ou passou do prazo de guarda.</Notice><Button variant="outlined" onClick={back}>Voltar às conversas</Button></div>
  if (!chat) return failed ? <div className="grid justify-items-start gap-3 p-4"><Notice severity="error" action={<Button onClick={call.refresh}>Tentar de novo</Button>}>Não foi possível abrir a conversa.</Notice><Button variant="outlined" onClick={back}>Voltar às conversas</Button></div> : <Loading>Abrindo a conversa…</Loading>
  const mine = chat.assignee === staff?.login, others = !!chat.assignee && !mine, may = access["messaging.reply"] && (!others || access["messaging.assign"]), on = health.mode !== "off" && !health.stopped
  const open = !!chat.openUntil && Date.parse(chat.openUntil) > clock, base = { chatId: chat.id, version: chat.version }
  const why = chat.muted ? "Responda pelo celular. As mensagens deste contato não ficam no Primos." : !on ? "Responda pelo celular: o envio pelo Primos está parado." : !open ? "Passaram 24 horas da última mensagem do cliente. O WhatsApp não aceita esta resposta." : ""
  const paying = chat.paying
  /** One tap, unless the customer is paying: then it says what ends. The server checks again, with the chat held. */
  const mind = (button: string, run: (more: { endPayment?: true }) => Promise<boolean>, body?: string) => { if (call.blocked) return; call.setError(""); if (paying) setInterrupt({ button, body, run: () => run({ endPayment: true }) }); else void run({}) }
  const takeOver = () => mind("Interromper e assumir", more => call.command({ action: "take", ...base, ...more }))
  function reply(event: FormEvent) {
    event.preventDefault()
    if (!body.trim() || call.blocked) return
    // Kept until the server answers, so a second tap after a lost answer sends nothing twice.
    const key = typed.get(id)?.id || newId()
    typed.set(id, { body, id: key })
    mind("Interromper e enviar", async more => {
      const ok = await call.command({ action: "reply", chatId: id, id: key, body, ...more })
      if (ok) { setBody(""); toEnd() }
      return ok
    }, body)
  }
  const replaced = !!rewrite && !before && !chat.entries.some(e => "outboundId" in e && e.outboundId === rewrite.outboundId && e.state === "approval")
  function sendRewrite(event: FormEvent) {
    event.preventDefault()
    if (!rewrite?.body.trim() || replaced || call.blocked) return
    void call.command({ action: "approve", chatId: id, outboundId: rewrite.outboundId, body: rewrite.body.trim() }).then(ok => { if (ok) { setRewrite(undefined); toEnd() } })
  }
  /** The agent leaves the chat first, or both would change the same order. */
  const canEdit = may && !chat.muted && !health.demo && !!menu && access["orders.create"]
  const blocked = call.blocked || opening || !!chat.paying
  // Keep the version seen at opening. A live refresh must never authorise replacing a newer cart.
  async function edit(previous?: RestaurantOrder, chosen?: ChatPlace) {
    if (!chat || blocked) { if (chat?.paying) call.setError("Há um pagamento em andamento nesta conversa. Espere terminar para montar outro pedido."); return }
    setOpening(true); setSaid(""); setBefore(""); call.setError("")
    try {
      let snapshot = chat
      if (!mine || chat.state !== "human") {
        if (!await call.command({ action: "take", ...base })) return
        snapshot = await request<ChatView>("/api/whatsapp/chat?id=" + id, { signal: AbortSignal.timeout(20_000) })
        if (snapshot.assignee !== staff?.login || snapshot.paying) { call.setError("A conversa mudou. Confira o atendimento."); return }
      }
      setEditing({ chat: snapshot, previous, chosen })
      setAsk("order")
    } catch { call.setError("Não foi possível abrir o pedido. Confira a conversa.") }
    finally { setOpening(false) }
  }
  // A new message is on the screen beside the order, so it does not undo what was keyed in. A draft changed elsewhere does.
  const version = !editing ? chat.version : mine && chat.state === "human" && !chat.paying && JSON.stringify(chat.draft) === JSON.stringify(editing.chat.draft) ? Math.max(chat.version, editing.chat.version) : editing.chat.version
  const heard = editing?.chat.entries.at(-1)?.at ?? ""
  const mayMatch = access["orders.create"] && !chat.muted
  async function openPerson(start?: "edit") {
    if (!chat || opening) return
    setOpening(true); call.setError("")
    try {
      const { customer, others = [] } = await request<{ customer: Customer | null; others?: Customer[] }>("/api/customers", { method: "POST", body: JSON.stringify({ action: "phone", phone: phoneKey(chat.phone) }), signal: AbortSignal.timeout(20_000) })
      setPerson({ customer: customer && !others.length ? customer : undefined, shared: others.length > 0, start: customer ? others.length ? undefined : start : "edit" })
    } catch { call.setError("Não foi possível abrir o cadastro. Tente novamente.") }
    finally { setOpening(false) }
  }
  const showProfile = !chat.muted && profile
  /** Enter sends, as in WhatsApp, and Shift+Enter starts a line. Held down, it sends once. */
  function keys(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (!event.repeat) event.currentTarget.closest("form")?.requestSubmit()
  }
  const serious = chat.alerts.some(a => a.reason === chat.reason), cause = chat.state !== "agent" && !serious && chat.reason !== "Atendimento pela equipe" ? chat.reason : ""
  // Typing on a phone leaves little room, so only the warnings, the messages and the field stay.
  const spare = "[@container_(max-height:26rem)]:group-has-[textarea:focus]/thread:hidden"
  const who = whoHas(chat, staff?.login, health)
  return <div className={`grid h-full min-w-0 grid-rows-[minmax(0,1fr)] ${!chat.muted && beside ? "min-[1180px]:grid-cols-[minmax(0,1fr)_minmax(19rem,32%)]" : ""}`}>
    <div className={`group/thread flex h-full min-w-0 flex-col [container-type:size] ${showProfile ? "max-[1179px]:hidden" : ""}`}>
      <header className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-0 border-b border-solid border-rule px-3 py-1 solo:gap-x-2 solo:px-2 ${spare}`}>
        <Button className="split:hidden" onClick={back}>Voltar</Button>
        {mayMatch ? <button type="button" aria-haspopup="dialog" disabled={opening} onClick={() => void openPerson()}
          className="grid min-h-12 min-w-0 flex-[1_1_9rem] cursor-pointer content-center rounded-md border-0 bg-transparent p-0 text-left text-ink hover:underline focus-visible:outline-2 [overflow-wrap:anywhere]">
          <strong>{nameOf(chat)}</strong>{(chat.customer || chat.name) && <small className="text-muted">{phoneText(chat.phone)}</small>}
        </button> : <a className="grid min-h-12 min-w-0 flex-[1_1_9rem] content-center text-ink no-underline [overflow-wrap:anywhere]" href={"tel:" + chat.phone}>
          <strong>{nameOf(chat)}</strong>{(chat.customer || chat.name) && <small className="text-muted">{phoneText(chat.phone)}</small>}
        </a>}
        {chat.order && <Button variant="outlined" onClick={() => setOpened(chat.order!)}>Abrir pedido #{chat.order.number}</Button>}
        {!chat.muted && <Button className="max-[1179px]:hidden" aria-expanded={beside} onClick={() => setBeside(!beside)}>{beside ? "Ocultar perfil" : "Mostrar perfil"}</Button>}
        {!chat.muted && <Button className="min-[1180px]:hidden max-[480px]:flex-auto max-[480px]:px-2!" onClick={() => setProfile(true)}>Perfil e pedidos</Button>}
        {may && !chat.muted && !mine && <Button variant="contained" color="primary" className="max-[480px]:flex-auto max-[480px]:px-2!" disabled={call.blocked} onClick={takeOver}>Assumir atendimento</Button>}
        {may && chat.muted && access["messaging.automate"] && <Button variant="outlined" disabled={call.blocked} onClick={() => void call.command({ action: "unmute", ...base })}>Voltar a atender</Button>}
      </header>
      <details data-who={who.kind} className={`max-h-[60%] shrink-0 overflow-y-auto border-0 border-b border-solid border-rule px-3 ${whoFill[who.kind]} ${spare}`}>
        <summary className={summaryClass + " py-2! text-inherit!"}>
          <span className="inline-flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-3 align-middle [overflow-wrap:anywhere]">
            <span role="status" className="inline-flex items-center gap-1.5"><WhoIcon kind={who.kind} /><span>{chat.muted ? "O atendente nunca responde este contato" : who.kind === "robot" ? "Atendente virtual atendendo" : who.text}{cause && <span className={chat.state === "waiting" ? "text-danger" : ""}> · {cause}</span>}</span></span>
            {chat.since && <Wait since={chat.since} />}
            <span className="text-sm underline">Mais opções</span>
          </span>
        </summary>
        <div className="grid gap-3 pb-3 text-ink">
          {chat.state === "human" && !chat.withdrawn && !chat.muted && on && <p className="m-0">O atendente virtual volta sozinho {returnHours} horas depois da última resposta da equipe.</p>}
          {chat.withdrawn && <p className="m-0">Só volta ao atendente virtual se o cliente escrever “Autorizo o uso de IA”.</p>}
          {may && !chat.muted && chat.state !== "agent" && <div className="flex flex-wrap gap-3">
            {chat.state === "human" && chat.since && <Button variant="outlined" disabled={call.blocked} onClick={() => void call.command({ action: "settle", ...base })}>Não precisa responder</Button>}
            {chat.state === "human" && <Button variant="outlined" disabled={call.blocked} onClick={() => void call.command({ action: "release", ...base })}>Devolver à fila</Button>}
            {!chat.withdrawn && on && access["messaging.automate"] && <Button variant="outlined" disabled={call.blocked} onClick={() => void call.command({ action: "resume", ...base })}>Voltar ao atendente virtual</Button>}
          </div>}
          {access["messaging.assign"] && access["messaging.reply"] && !chat.muted && agents.length > 1 && <div className="grid gap-3">
            <ChoiceGroup label="Passar para outra pessoa" maxButtons={6} options={agents.filter(a => a !== chat.assignee).map(a => [a, a] as const)} value={login} change={setLogin} />
            <Button variant="outlined" className="justify-self-start" disabled={call.blocked || !login} onClick={() => mind("Interromper e passar", async more => { const ok = await call.command({ action: "assign", ...base, login, ...more }); if (ok) setLogin(""); return ok })}>Passar atendimento</Button>
          </div>}
          {may && !chat.muted && !health.demo && <div className="grid gap-1"><strong>Fornecedor, família ou outro contato</strong>
            <Button variant="outlined" className="justify-self-start" disabled={call.blocked} onClick={() => { call.setError(""); setAsk("mute") }}>Nunca atender este contato</Button></div>}
          {access["messaging.automate"] && !chat.muted && !health.demo && <Button variant="outlined" className="justify-self-start" disabled={call.blocked} onClick={() => { call.setError(""); setAsk("mistake") }}>Apontar erro do atendente</Button>}
          <div className="grid gap-1"><strong>Registro de atendimento</strong>
            <ol className="m-0 pl-5 text-sm [overflow-wrap:anywhere]">{chat.audit.map(a => <li key={a.id}>{at(a.at)} · {a.actor} · {a.action}</li>)}</ol></div>
          {access["customers.consent"] && access["messaging.reply"] && !health.demo && <Button color="error" className="mt-3 justify-self-start" disabled={call.blocked} onClick={() => setAsk("erase")}>Apagar conversa</Button>}
        </div>
      </details>
      <ChatAlerts alerts={chat.alerts} className="max-h-[30%] shrink-0 overflow-y-auto" />
      {call.error && !ask && !interrupt && <div className="shrink-0 [&>*]:mb-0!"><Notice severity="error">{call.error}</Notice></div>}
      <div className="relative grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)]">
      <div ref={log} role="log" aria-label="Mensagens" tabIndex={0} onScroll={scrolled} className="flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain bg-canvas px-3 pb-3">
        {(chat.more || before) && <div className="flex flex-wrap justify-center gap-2">{chat.more && <Button onClick={() => setBefore(chat.entries[0].at)}>Mensagens anteriores</Button>}{before && <Button onClick={() => { atEnd.current = true; setEnded(true); setBefore("") }}>Voltar às recentes</Button>}</div>}
        <Messages entries={chat.entries} actions={{ access, blocked: call.blocked, chatId: id, command: body => void call.command(body), resend: setAsk, editing: rewrite?.outboundId,
          edit: entry => { call.setError(""); setBefore(""); setRewrite({ outboundId: entry.outboundId, body: entry.body, limit: Math.max(rewriteLimit, entry.body.length) }) },
          discard: outboundId => mind("Interromper e assumir", more => call.command({ action: "discard", chatId: id, outboundId, ...more })) }} />
        {!chat.entries.length && <Empty>As mensagens desta conversa já foram apagadas.</Empty>}
      </div>
      {unread && <Button className="absolute! bottom-3 justify-self-center" onClick={toEnd}>Novas mensagens</Button>}
      </div>
      {said && <div className="shrink-0 [&>*]:mb-0!"><Notice severity="success" action={undo && canEdit && mine && undo.version === chat.version && !chat.cart.length ?
        <Button disabled={blocked} onClick={() => void call.restore(undo).then(ok => { if (ok) { setUndo(undefined); setSaid("Rascunho restaurado. Confira antes de enviar.") } })}>Desfazer</Button> : <Button onClick={() => setSaid("")}>Fechar</Button>}>{said}</Notice></div>}
      {/* Only once nothing here waits for the team, so nobody is left behind by a tap. */}
      {next && !chat.since && !chat.approvals && !chat.problems && !rewrite && <div className={`shrink-0 border-0 border-t border-solid border-rule px-3 py-1 ${spare}`}>
        <Button className="w-full justify-between! gap-2 py-0.5! text-left max-[480px]:px-1.5! max-[480px]:text-[.92rem]!" onClick={() => show(next.id)}><span className="min-w-0"><span className="block">Próxima conversa</span><span className="block truncate text-sm font-normal text-muted">{nameOf(next)}</span></span>{next.since && <span className="shrink-0"><Wait since={next.since} /></span>}</Button>
      </div>}
      {chat.online && <p role="status" className={`m-0 shrink-0 border-0 border-t border-solid border-rule bg-[#fff2d8] px-3 py-2 text-sm short:py-1 ${spare}`}><strong>Pedido {chat.online.code} enviado pela loja</strong> · {money(chat.online.cents / 100)} · {chat.online.paying ? "o cliente está pagando" : "espera resposta em Pedidos online"}</p>}
      {paying ? <p role="status" className={`m-0 shrink-0 border-0 border-t border-solid border-rule bg-[#fff2d8] px-3 py-2 text-sm short:py-1 ${spare}`}><strong>Esperando o pagamento de {money(paying.cents / 100)}</strong> até {timeOf(paying.until)}. O pedido entra na cozinha sozinho quando o Mercado Pago confirmar.</p> :
        (canEdit || chat.quote || chat.cart.length > 0) && <div className={`flex max-h-[45%] shrink-0 flex-wrap items-center gap-x-3 gap-y-0 overflow-y-auto border-0 border-t border-solid border-rule px-3 py-1 ${spare}`}>
          {(chat.quote || chat.cart.length > 0) && <div className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center gap-x-2"><strong>{chat.quote ? "Aguardando confirmação" : "Rascunho"}</strong><span>{draftPrice(chat, menu)}</span>{chat.quote && <span className="text-warning">até {timeOf(chat.quote.expiresAt)}</span>}</div>
            {chat.quote || chat.cart.length > 1 ? <details><summary className="flex min-h-12 cursor-pointer touch-manipulation items-center gap-2 text-ink"><span className="min-w-0 truncate">{chat.cart.join(" · ")}</span><span className="shrink-0 font-semibold text-ok underline">Ver resumo</span></summary><p className="mt-0 whitespace-pre-wrap">{chat.quote?.text ?? chat.cart.join("\n")}</p></details>
              : <div className="truncate">{chat.cart[0]}</div>}
          </div>}
          {canEdit && <Button className="ml-auto shrink-0" variant="outlined" disabled={blocked} onClick={() => void edit()}>{chat.cart.length ? "Corrigir pedido" : "Montar pedido"}</Button>}
          {(chat.quote || chat.cart.length > 0) && <DraftReading reading={chat.reading} />}
        </div>}
      {may && (why ? <p className="m-0 shrink-0 border-0 border-t border-solid border-rule p-3">{why}</p> : rewrite ? <form key="edit" onSubmit={sendRewrite} className="short:[&_label]:sr-only grid shrink-0 gap-2 border-0 border-t border-solid border-rule bg-[#fff2d8] px-3 pt-1 pb-[max(.5rem,env(safe-area-inset-bottom))]">
        <Field label="Resposta do atendente" value={rewrite.body} autoFocus input={{ maxLength: rewrite.limit, enterKeyHint: "send", readOnly: call.busy }} multiline maxRows={6} onKeyDown={keys} onChange={event => setRewrite({ ...rewrite, body: event.target.value })} />
        {replaced && <p role="alert" className="m-0 text-sm font-semibold text-danger">Esta resposta já saiu, venceu ou deu lugar a outra. Confira a conversa.</p>}
        <div className="flex flex-wrap justify-end gap-3"><Button disabled={call.busy} onClick={() => setRewrite(undefined)}>Cancelar</Button>
          {replaced ? <Button key="use" variant="outlined" onClick={() => { setBody(rewrite.body.trim().slice(0, 1000)); setRewrite(undefined) }}>Usar como minha resposta</Button>
            : <Button key="send" type="submit" variant="contained" color="primary" disabled={call.blocked || !rewrite.body.trim()}>Enviar resposta</Button>}</div>
      </form> : <form key="reply" ref={composer} onSubmit={reply} className="short:[&_label]:sr-only grid shrink-0 gap-1 border-0 border-t border-solid border-rule px-3 pt-1 pb-[max(.5rem,env(safe-area-inset-bottom))]">
        <Field label="Resposta" value={body} input={{ maxLength: 1000, enterKeyHint: "send", readOnly: call.busy }} multiline maxRows={3} onKeyDown={keys} onChange={event => setBody(event.target.value)}
          action={<div className="flex gap-2">{!!ready?.length && <Button className="max-[480px]:hidden" disabled={call.busy} onClick={() => setPicking(true)}>Respostas prontas</Button>}<Button type="submit" variant="contained" color="primary" disabled={call.blocked || !body.trim()}>Enviar</Button></div>} />
        <div className="flex items-center justify-between gap-3 empty:hidden">
          {!(mine && chat.state === "human") && !paying && <small className={"short:hidden " + spare}>Ao enviar, você assume o atendimento{chat.quote ? ", e o cliente não pode mais confirmar o resumo." : "."}</small>}
          {!!ready?.length && <Button className="ml-auto shrink-0 min-[480.02px]:hidden" disabled={call.busy} onClick={() => setPicking(true)}>Respostas prontas</Button>}
        </div>
      </form>)}
    </div>
    {!chat.muted && <aside aria-label="Perfil e pedidos" className={`min-w-0 border-0 border-solid border-rule overflow-y-auto overscroll-contain min-[1180px]:border-l ${beside ? "" : "min-[1180px]:hidden"} ${profile ? "" : "max-[1179px]:hidden"}`}>
      <div className="flex flex-wrap gap-2 border-0 border-b border-solid border-rule p-1 min-[1180px]:hidden">
        <Button className="split:hidden" onClick={back}>Voltar</Button>
        <Button className="flex-1" variant="outlined" onClick={() => setProfile(false)}>Conversa</Button>
      </div>
      <WhatsappProfile id={id} phone={chat.phone} phoneText={phoneText(chat.phone)} saved={!!chat.customer} person={mayMatch ? () => void openPerson("edit") : undefined} refresh={refresh} open={o => setOpened({ id: o.id, number: o.number })} repeat={canEdit ? edit : undefined} blocked={blocked} />
      {showProfile && call.error && <Notice severity="error">{call.error}</Notice>}
    </aside>}
    {opened && order(opened, () => setOpened(undefined), canEdit ? previous => void edit(previous) : undefined)}
    {person && <CustomerBook orders={orders} close={() => { setPerson(undefined); call.refresh() }} initial={person.customer} only={!person.shared} start={person.start} useLabel="Usar no rascunho"
      seed={{ name: person.shared ? "" : chat.name, phone: phoneKey(chat.phone), addresses: [] }}
      select={canEdit && !chat.paying ? (_, address, previous, picked) => { setPerson(undefined); void edit(previous, address && (!previous || picked) ? chatPlace({ ...address, area: address.areaId }, address.label) : undefined) } : undefined} />}
    {ask === "erase" && <Dialog title="Apagar esta conversa?" busy={call.busy} close={() => setAsk(undefined)}>
      <form onSubmit={event => { event.preventDefault(); void call.command({ action: "erase", ...base }).then(ok => { if (ok) { setAsk(undefined); back() } }) }}>
        <p>As mensagens saem do Primos e não voltam. Os pedidos ficam. No celular e na Action Connect, a conversa continua.</p>
        <Submit danger busy={call.busy} disabled={call.blocked} error={call.error} back={() => setAsk(undefined)}>Apagar para sempre</Submit>
      </form>
    </Dialog>}
    {ask === "mute" && <Dialog title="Nunca atender este contato?" busy={call.busy} close={() => setAsk(undefined)}>
      <form onSubmit={event => { event.preventDefault(); void call.command({ action: "mute", ...base, ...(paying ? { endPayment: true as const } : {}) }).then(ok => { if (ok) setAsk(undefined) }) }}>
        <p>O atendente virtual não responde mais {nameOf(chat)}. As próximas mensagens ficam só no celular e não aparecem no Primos.</p>
        {paying && <Notice severity="warning">O cliente está pagando {money(paying.cents / 100)}. O código deixa de valer.</Notice>}
        <Submit busy={call.busy} disabled={call.blocked} error={call.error} back={() => setAsk(undefined)}>Nunca atender</Submit>
      </form>
    </Dialog>}
    {ask === "mistake" && <WhatsappMistake chatId={chat.id} close={() => setAsk(undefined)} done={() => { setAsk(undefined); setSaid("Erro anotado em Desempenho."); call.refresh() }} />}
    {picking && ready && <ReadyAnswers answers={ready} asked={chat.entries.findLast(e => e.from === "customer")?.body ?? ""} room={1000 - (body.trim() ? body.trimEnd().length + 1 : 0)} close={() => setPicking(false)}
      choose={text => { setBody(body.trim() ? body.trimEnd() + "\n" + text : text); setPicking(false); requestAnimationFrame(() => composer.current?.querySelector<HTMLTextAreaElement>("textarea:not([aria-hidden])")?.focus()) }} />}
    {interrupt && paying && <Dialog title="Interromper o pagamento?" busy={call.busy} close={() => setInterrupt(undefined)}>
      <form onSubmit={event => { event.preventDefault(); void interrupt.run().then(ok => { if (ok) setInterrupt(undefined) }) }}>
        <p>O cliente está pagando {money(paying.cents / 100)}, até {timeOf(paying.until)}. O código deixa de valer, e ele não é avisado: combine outro pagamento. Se o dinheiro já entrou, o pedido segue para a cozinha.</p>
        {interrupt.body && <p className="rounded-md border border-solid border-rule p-3 whitespace-pre-wrap">{interrupt.body}</p>}
        <Submit danger busy={call.busy} disabled={call.blocked} error={call.error} back={() => setInterrupt(undefined)}>{interrupt.button}</Submit>
      </form>
    </Dialog>}
    {ask === "order" && editing && menu && <WhatsappOrder chat={editing.chat} version={version} alerts={chat.alerts} previous={editing.previous} chosen={editing.chosen}
      conversation={{ count: chat.entries.filter(e => e.from === "customer" && e.at > heard).length, content: <div className="flex flex-col gap-1"><Messages entries={chat.entries} /></div> }}
      menu={menu} canSend={on && open && !chat.withdrawn && access["messaging.automate"]} close={() => { setEditing(undefined); setAsk(undefined) }} done={(message, discarded) => {
      setUndo(discarded !== undefined ? { ...editing.chat.draft, send: "draft", chatId: id, version: discarded + 1 } : undefined)
      setEditing(undefined); setAsk(undefined); setProfile(false); setSaid(message); call.refresh()
    }} />}
    {ask && typeof ask === "object" && <Dialog title="Enviar esta mensagem de novo?" busy={call.busy} close={() => setAsk(undefined)}>
      <form onSubmit={event => { event.preventDefault(); void call.command({ action: "resend", chatId: chat.id, outboundId: ask.outboundId }).then(ok => { if (ok) setAsk(undefined) }) }}>
        <p>Confira antes no celular do restaurante. Se a mensagem estiver lá, o cliente vai receber duas.</p>
        <p className="rounded-md border border-solid border-rule p-3 whitespace-pre-wrap">{ask.body}</p>
        <Submit busy={call.busy} disabled={call.blocked} error={call.error} back={() => setAsk(undefined)}>Não está no celular, enviar</Submit>
      </form>
    </Dialog>}
  </div>
}

/** Asked again only once the typing pauses. Clearing is at once. */
const typingPause = 250
/** Conversations with real customers. The simulation of the demonstration is Messaging.tsx. */
export default function WhatsappBoard({ access, openCash, order }: { access: Access; openCash?: () => void; order: ShowOrder }) {
  const { orders } = useLive(), [tab, setTab] = useState<"chats" | "performance" | "texts">("chats"), [refresh, setRefresh] = useState(0), [selected, select] = useState<number>(), [filter, setFilter] = useState<ChatFilter>("needs")
  const [beside, setBeside] = useState(storedProfile), [text, setText] = useState(""), [query, setQuery] = useState(""), [trail, setTrail] = useState<string[]>([])
  // Every page starts where the one before it ended, so a new message neither hides nor repeats a conversation.
  const after = trail.at(-1), { data, failed, current } = useReport<WhatsappView>(query ? "/api/whatsapp/search" : `/api/whatsapp?filter=${filter}${after ? "&after=" + after : ""}`, true, refresh, orders, query ? JSON.stringify({ text: query, after }) : undefined)
  const call = useCommand(() => setRefresh(n => n + 1)), [typed] = useState<Typed>(() => new Map()), [edits] = useState<Edits>(() => new Map()), [open, setOpen] = useState<ChatRow>()
  const list = useRef<HTMLDivElement>(null), thread = useRef<HTMLDivElement>(null), panes = useRef<HTMLDivElement>(null), left = useRef<number>(undefined)
  useRoom(panes)
  const typing = text.trim(), waiting = typing !== query
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => { setQuery(typing); setTrail([]) }, typing ? typingPause : 0)
    return () => clearTimeout(timer)
  }, [typing, waiting])
  // The keyboard goes with what was opened, and comes back to the same row. On a phone each takes the whole screen.
  useEffect(() => {
    if (selected !== undefined) {
      thread.current?.focus({ preventScroll: true })
      if (matchMedia("(max-width: 799px), (max-height: 480px)").matches) thread.current?.scrollIntoView({ block: "start" })
    } else if (left.current !== undefined) {
      const row = list.current?.querySelector<HTMLElement>(`[data-chat="${left.current}"]`)
      row?.scrollIntoView({ block: "nearest" }); row?.focus({ preventScroll: true })
    }
    left.current = selected
  }, [selected])
  const show = (id: number) => { call.setError(""); setOpen(undefined); select(id) }, back = () => { call.setError(""); select(undefined) }
  const chats = current && !waiting ? data?.chats : undefined
  // The open conversation stays in the list, or answering it would make it vanish. In a search it would look like a result.
  const pinned = open && open.id === selected && chats && !query && !chats.some(c => c.id === selected) ? open : undefined
  const turn = (forward: boolean) => { setTrail(forward && data?.next ? [...trail, data.next] : trail.slice(0, -1)); list.current?.scrollTo({ top: 0 }); if (matchMedia("(max-width: 799px), (max-height: 480px)").matches) list.current?.scrollIntoView({ block: "start" }) }
  const away = selected !== undefined ? "solo:hidden" : ""
  return <section aria-label="WhatsApp">
    <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-2">
      <PageHeading className="mb-0!" title="WhatsApp" help={<HelpButton place="messaging" />} />
      {data && <Status health={data.health} access={access} call={call} />}
      {data && access["messaging.automate"] && <FilterGroup label="Mostrar" className={"order-2 " + (tab === "chats" ? away : "")}>{([["chats", "Conversas"], ["performance", "Desempenho"], ["texts", "Mensagens"]] as const).map(([id, name]) => <FilterButton key={id} pressed={tab === id} onClick={() => setTab(id)}>{name}</FilterButton>)}</FilterGroup>}
    </div>
    {failed && (chats || !data) && <Notice severity="error" action={<Button onClick={() => setRefresh(n => n + 1)}>Atualizar</Button>}>Não foi possível atualizar as conversas.</Notice>}
    {!data && !failed && <Loading page>Carregando conversas…</Loading>}
    {data && <>
      {data.health.mode !== "off" && !data.health.stopped && <AgentClosed openCash={openCash} />}
      {access["messaging.automate"] && <Activity mode={tab === "performance" ? "visible" : "hidden"}>
        <WhatsappPerformance open={id => { show(id); setTab("chats") }} />
      </Activity>}
      {tab === "texts" ? <WhatsappTexts /> : tab === "chats" && <>
      {call.error && selected === undefined && <Notice severity="error">{call.error}</Notice>}
      <Filters className={away} filter={filter} counts={data.counts} text={text} search={setText} choose={next => { setText(""); setQuery(""); setTrail([]); setFilter(next) }} />
      {/* The panes end with the screen, so the field to answer is always there and only the messages scroll. */}
      <div ref={panes} className="grid overflow-hidden rounded-lg border border-solid border-rule bg-white split:h-[max(min(24rem,var(--visible,100dvh)),calc(var(--visible,100dvh)-var(--above,16rem)-.75rem))] split:grid-cols-[minmax(17rem,27%)_minmax(0,1fr)] split:grid-rows-[minmax(0,1fr)]">
        <WhatsappList health={data.health} className={`border-0 border-solid border-rule split:border-r ${away}`} list={list} chats={chats} pinned={pinned} selected={selected} filter={filter} finding={!!typing} failed={failed} retry={() => setRefresh(n => n + 1)} clear={() => setText("")}
          open={show} page={trail.length} more={!!data.next} turn={turn} />
        {selected !== undefined ? <div ref={thread} tabIndex={-1} className="min-w-0 outline-none solo:h-[var(--visible,100dvh)] split:h-full">
          <Thread key={selected} id={selected} health={data.health} agents={data.agents} access={access} call={call} refresh={refresh} back={back} order={order} next={access["messaging.reply"] ? data.upNext.find(c => c.id !== selected) : undefined} show={show} typed={typed} edits={edits} seen={setOpen} beside={beside} setBeside={shown => { setBeside(shown); try { localStorage.setItem(profileKey, shown ? "shown" : "hidden") } catch { /* Only for this visit. */ } }} />
        </div> : !!chats?.length && <p className="m-auto p-6 solo:hidden">Escolha uma conversa.</p>}
      </div>
      </>}
    </>}
  </section>
}
