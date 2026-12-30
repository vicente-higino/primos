import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react"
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
import { accessFrom, type Access } from "../permissions"
import { Notice } from "../Shell"
import { summaryClass } from "../styles"
import { money } from "../ticketLabels"
import { ChoiceGroup, Empty, Field, Loading, PageHeading } from "../ui"
import { useReport } from "../useReport"
import AgentClosed from "./AgentClosed"
import { at, nameOf, phoneText } from "./labels"
import WhatsappList, { Filters, Wait } from "./WhatsappList"
import WhatsappOrder from "./WhatsappOrder"
import WhatsappPerformance from "./WhatsappPerformance"
import WhatsappTexts from "./WhatsappTexts"
import { chatStates, newId, outboundStates, returnHours, whatsappWarnings, type WhatsappOrder as Sent, type ChatRow, type ChatView, type Entry, type OutboundState, type WhatsappCommand, type WhatsappHealth, type ChatFilter, type WhatsappView, type ChatPlace } from "./model"
import { chatPlace } from "./places"

/** Shows an order opened from a conversation. `repeat` puts it in the draft of that conversation instead of a separate order. */
type ShowOrder = (opened: { id: string; number: string }, close: () => void, repeat?: (order: RestaurantOrder) => void) => ReactNode
/** What was typed and not sent yet, by conversation. The id goes with it, so a second try after a lost answer sends nothing twice. */
type Typed = Map<number, { body: string; id: string }>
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
const tones: Partial<Record<OutboundState, string>> = { failed: "text-danger", uncertain: "text-danger", approval: "text-warning" }

/** Whether the profile stays beside the conversation, on this screen. */
const profileKey = "primos-whatsapp-profile"
const readOnly = accessFrom([])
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

function Status({ health, access, call }: { health: WhatsappHealth; access: Access; call: Call }) {
  const [asking, setAsking] = useState(false), warnings = whatsappWarnings(health)
  const mode = health.mode === "on" ? "Responde sozinho" : "A equipe aprova cada resposta"
  if (health.mode === "off") return <Notice severity="info">Atendente virtual desligado. {health.demo ? "Esta base é de demonstração." : "Responda pelo celular."}</Notice>
  return <section aria-label="Situação do atendente" className="mb-4 grid gap-3">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-solid border-rule bg-white p-3">
      <div role="status" className="min-w-0 [overflow-wrap:anywhere]">
        <strong className={health.stopped ? "text-danger" : warnings.length ? "text-warning" : "text-ok"}>{health.stopped ? "Atendente parado" : "Atendente ligado"}</strong>
        <p className="text-sm">{health.stopped ? `Por ${health.stopped.by} em ${at(health.stopped.at)}` : `${mode} · ${health.everyone ? "Todos os clientes" : "Só números escolhidos"}`}</p>
      </div>
      {health.stopped ? access["messaging.automate"] && <Button variant="contained" color="primary" disabled={call.blocked} onClick={() => void call.stop(false)}>Retomar atendente</Button>
        : (access["messaging.reply"] || access["messaging.automate"]) && <Button variant="outlined" color="error" disabled={call.blocked} onClick={() => setAsking(true)}>Parar atendente</Button>}
    </div>
    {warnings.length > 0 && <Notice severity="warning">{warnings.join(" · ")}</Notice>}
    {asking && <Dialog title="Parar o atendente do WhatsApp?" busy={call.busy} close={() => setAsking(false)}>
      <form onSubmit={event => { event.preventDefault(); void call.stop(true).then(ok => { if (ok) setAsking(false) }) }}>
        <p>Nenhuma resposta sai mais do Primos. As conversas em andamento passam para a equipe, que continua pelo celular. Os pedidos já feitos não mudam.</p>
        <Submit danger busy={call.busy} disabled={call.blocked} error={call.error} back={() => setAsking(false)}>Parar agora</Submit>
      </form>
    </Dialog>}
  </section>
}

function Bubble({ entry, access, call, chatId, resend }: { entry: Entry; access: Access; call: Call; chatId: number; resend: (entry: Entry & { from: "agent" | "staff" }) => void }) {
  const theirs = entry.from === "customer", sent = entry.from === "agent" || entry.from === "staff" ? entry : undefined
  const author = { customer: "Cliente", phone: "Equipe · Celular", agent: "Atendente virtual", staff: "Equipe" + (sent?.actor ? " · " + sent.actor : "") }[entry.from]
  return <div className={`grid max-w-[min(90%,38rem)] gap-1 rounded-lg border border-solid px-3 py-2 [overflow-wrap:anywhere] ${theirs ? "self-start border-rule bg-white" : "self-end border-transparent bg-[#e5f4e9]"}`}>
    <small>{author} · {at(entry.at)}</small>
    <p className="m-0 whitespace-pre-wrap">{entry.body}</p>
    {sent?.buttons && <ul aria-label="Botões da mensagem" className="m-0 flex list-none flex-wrap gap-1.5 p-0">{sent.buttons.map(title => <li key={title} className="rounded-md border border-solid border-rule bg-white px-2 py-1 text-sm">{title}</li>)}</ul>}
    {"location" in entry && entry.location && <a className="inline-flex min-h-12 items-center font-semibold text-ok underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${entry.location.lat},${entry.location.lng}`}>Abrir no mapa</a>}
    {sent && <small className={tones[sent.state] ?? ""}><b>{outboundStates[sent.state]}</b>{sent.problem && " · " + sent.problem}</small>}
    {sent?.state === "approval" && access["messaging.reply"] && <div className="mt-1 flex flex-wrap gap-4">
      {access["orders.create"] && <Button variant="contained" color="primary" disabled={call.blocked} onClick={() => void call.command({ action: "approve", chatId, outboundId: sent.outboundId })}>Enviar resposta</Button>}
      <Button color="error" disabled={call.blocked} onClick={() => void call.command({ action: "discard", chatId, outboundId: sent.outboundId })}>Descartar e assumir</Button>
    </div>}
    {sent?.canResolve && access["messaging.reply"] && access["messaging.recover"] && <div className="mt-1 flex flex-wrap gap-4">
      <Button variant="outlined" disabled={call.blocked} onClick={() => void call.command({ action: "arrived", chatId, outboundId: sent.outboundId })}>Chegou no celular</Button>
      <Button disabled={call.blocked} onClick={() => resend(sent)}>Enviar de novo</Button>
    </div>}
  </div>
}

function Thread({ id, health, agents, access, call, refresh, back, order, beside, setBeside, typed, seen }: { id: number; health: WhatsappHealth; agents: string[]; access: Access; call: Call; refresh: number; back: () => void; order: ShowOrder; beside: boolean; setBeside: (shown: boolean) => void; typed: Typed; /** Tells the list how the conversation is now. */ seen: (chat: ChatRow) => void }) {
  const { orders, staff, clock, menu } = useLive(), [before, setBefore] = useState(""), [body, setText] = useState(() => typed.get(id)?.body ?? ""), [login, setLogin] = useState(""), [said, setSaid] = useState(""), [ask, setAsk] = useState<"erase" | "mute" | "order" | (Entry & { from: "agent" | "staff" })>()
  const [profile, setProfile] = useState(false), [editing, setEditing] = useState<{ chat: ChatView; previous?: RestaurantOrder; chosen?: ChatPlace }>()
  const [person, setPerson] = useState<{ customer?: Customer; shared: boolean; start?: "edit" }>()
  const [opened, setOpened] = useState<{ id: string; number: string }>()
  const [undo, setUndo] = useState<Sent>(), [opening, setOpening] = useState(false)
  const { data: chat, failed, gone } = useReport<ChatView>(`/api/whatsapp/chat?id=${id}${before ? "&before=" + encodeURIComponent(before) : ""}`, true, refresh, orders)
  const log = useRef<HTMLDivElement>(null), last = chat?.entries.at(-1)?.id
  // Whoever is reading further up stays there. The newest message is one tap away.
  const atEnd = useRef(true), [ended, setEnded] = useState(true), [read, setRead] = useState<string>(), unread = !before && !ended && !!last && read !== last
  useEffect(() => { if (log.current && !before && atEnd.current) log.current.scrollTop = log.current.scrollHeight }, [last, before, profile])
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
  const setBody = (text: string) => { setText(text); if (text) typed.set(id, { body: text, id: "" }); else typed.delete(id) }
  if (gone) return <div className="grid justify-items-start gap-3 p-4"><Notice severity="info">Esta conversa não existe mais. Ela foi apagada ou passou do prazo de guarda.</Notice><Button variant="outlined" onClick={back}>Voltar às conversas</Button></div>
  if (!chat) return failed ? <div className="grid justify-items-start gap-3 p-4"><Notice severity="error" action={<Button onClick={call.refresh}>Tentar de novo</Button>}>Não foi possível abrir a conversa.</Notice><Button variant="outlined" onClick={back}>Voltar às conversas</Button></div> : <Loading>Abrindo a conversa…</Loading>
  const mine = chat.assignee === staff?.login, others = !!chat.assignee && !mine, may = access["messaging.reply"] && (!others || access["messaging.assign"]), on = health.mode !== "off" && !health.stopped
  const open = !!chat.openUntil && Date.parse(chat.openUntil) > clock, base = { chatId: chat.id, version: chat.version }
  const why = chat.muted ? "Responda pelo celular. As mensagens deste contato não ficam no Primos." : !on ? "Responda pelo celular: o envio pelo Primos está parado." : !open ? "Passaram 24 horas da última mensagem do cliente. O WhatsApp não aceita esta resposta." : ""
  async function reply(event: FormEvent) {
    event.preventDefault()
    if (!body.trim() || call.blocked) return
    // Kept until the server answers, so a second tap after a lost answer sends nothing twice.
    const key = typed.get(id)?.id || newId()
    typed.set(id, { body, id: key })
    if (await call.command({ action: "reply", chatId: chat!.id, id: key, body })) { setBody(""); toEnd() }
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
  return <div className={chat.muted ? "min-w-0" : `grid min-w-0 content-start ${beside ? "min-[1180px]:grid-cols-[minmax(0,1fr)_minmax(19rem,35%)]" : ""}`}>
    {!chat.muted && <div className="flex flex-wrap gap-2 border-0 border-b border-solid border-rule p-2 min-[1180px]:hidden">
      <Button className="min-[800px]:hidden" onClick={back}>Voltar</Button>
      <Button className="flex-1" aria-pressed={!profile} variant={!profile ? "contained" : "text"} onClick={() => setProfile(false)}>Conversa</Button>
      <Button className="flex-1" aria-pressed={profile} variant={profile ? "contained" : "text"} onClick={() => setProfile(true)}>Perfil e pedidos</Button>
    </div>}
    <div className={`grid min-w-0 content-start ${showProfile ? "max-[1179px]:hidden" : ""}`}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-0 border-b border-solid border-rule px-3 py-2">
        {chat.muted && <Button className="min-[800px]:hidden" onClick={back}>Voltar</Button>}
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-[#e5f4e9] text-lg font-bold text-ok">{(chat.customer || chat.name).trim().charAt(0).toUpperCase() || "#"}</span>
        {mayMatch ? <button type="button" aria-haspopup="dialog" disabled={opening} onClick={() => void openPerson()}
          className="grid min-h-12 min-w-0 flex-[1_1_9rem] cursor-pointer content-center rounded-md border-0 bg-transparent p-0 text-left text-ink hover:underline focus-visible:outline-2 [overflow-wrap:anywhere]">
          <strong>{nameOf(chat)}</strong>{(chat.customer || chat.name) && <small className="text-muted">{phoneText(chat.phone)}</small>}
        </button> : <a className="grid min-h-12 min-w-0 flex-[1_1_9rem] content-center text-ink no-underline [overflow-wrap:anywhere]" href={"tel:" + chat.phone}>
          <strong>{nameOf(chat)}</strong>{(chat.customer || chat.name) && <small className="text-muted">{phoneText(chat.phone)}</small>}
        </a>}
        {!chat.muted && <Button className="max-[1179px]:hidden" aria-expanded={beside} onClick={() => setBeside(!beside)}>{beside ? "Ocultar perfil" : "Mostrar perfil"}</Button>}
        {chat.order && <Button variant="outlined" onClick={() => setOpened(chat.order!)}>Abrir pedido #{chat.order.number}</Button>}
        {may && !chat.muted && !mine && <Button variant="contained" color="primary" disabled={call.blocked} onClick={() => void call.command({ action: "take", ...base })}>Assumir atendimento</Button>}
        {chat.since && <Wait since={chat.since} />}
        <details className="min-w-0 open:basis-full">
          <summary className={summaryClass}>{chat.muted ? "O atendente nunca responde este contato" : mine ? "Com você" : chatStates[chat.state] + (chat.assignee ? " · " + chat.assignee : "")}
            {chat.reason && chat.state === "waiting" && <span role="status" className="text-danger"> · {chat.reason}</span>}
          </summary>
          <div className="flex flex-wrap items-center gap-3 pb-2">
            {chat.reason && chat.state !== "waiting" && <p>{chat.reason}</p>}
            {chat.state === "human" && !chat.withdrawn && !chat.muted && on && <p>O atendente virtual volta sozinho {returnHours} horas depois da última resposta da equipe.</p>}
            {chat.withdrawn && <p>Só volta ao atendente virtual se o cliente escrever “Autorizo o uso de IA”.</p>}
            {may && !chat.muted && chat.state === "human" && <Button disabled={call.blocked} onClick={() => void call.command({ action: "release", ...base })}>Devolver à fila</Button>}
            {may && !chat.muted && chat.state !== "agent" && !chat.withdrawn && on && access["messaging.automate"] && <Button variant="outlined" disabled={call.blocked} onClick={() => void call.command({ action: "resume", ...base })}>Voltar ao atendente virtual</Button>}
          </div>
        </details>
        {may && chat.muted && access["messaging.automate"] && <Button variant="outlined" disabled={call.blocked} onClick={() => void call.command({ action: "unmute", ...base })}>Voltar a atender</Button>}
      </header>
      {call.error && !ask && <Notice severity="error">{call.error}</Notice>}
      {(chat.more || before) && <div className="flex flex-wrap justify-center gap-2 bg-canvas">{chat.more && <Button onClick={() => setBefore(chat.entries[0].at)}>Mensagens anteriores</Button>}{before && <Button onClick={() => { atEnd.current = true; setEnded(true); setBefore("") }}>Voltar às recentes</Button>}</div>}
      <div className="relative grid">
      <div ref={log} role="log" aria-label="Mensagens" tabIndex={0} onScroll={scrolled} className="flex h-[clamp(13rem,40dvh,32rem)] flex-col gap-3 overflow-y-auto border-0 border-y border-solid border-rule bg-canvas p-3">
        {chat.entries.map(entry => <Bubble key={entry.id} entry={entry} access={access} call={call} chatId={chat.id} resend={setAsk} />)}
        {!chat.entries.length && <Empty>As mensagens desta conversa já foram apagadas.</Empty>}
      </div>
      {unread && <Button className="absolute! bottom-3 justify-self-center" onClick={toEnd}>Novas mensagens</Button>}
      </div>
      {said && <Notice severity="success" action={undo && canEdit && mine && undo.version === chat.version && !chat.cart.length ?
        <Button disabled={blocked} onClick={() => void call.restore(undo).then(ok => { if (ok) { setUndo(undefined); setSaid("Rascunho restaurado. Confira antes de enviar.") } })}>Desfazer</Button> : undefined}>{said}</Notice>}
      {chat.paying ? <p role="status" className="p-3"><strong>Esperando o pagamento de {money(chat.paying.cents / 100)}</strong> até {at(chat.paying.until)}. O pedido entra na cozinha sozinho quando o Mercado Pago confirmar.</p> :
        (canEdit || chat.quote || chat.cart.length > 0) && <div className="flex flex-wrap items-center gap-3 border-0 border-b border-solid border-rule p-3">
          {(chat.quote || chat.cart.length > 0) && <div className="min-w-0 flex-[1_1_14rem] [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center gap-2">
              <strong>{chat.quote ? "Aguardando confirmação" : "Rascunho"}</strong>
              <span className="rounded bg-[#fff2d8] px-2 py-1 text-xs font-semibold text-warning">{chat.quote ? "Até " + at(chat.quote.expiresAt) : "Não confirmado"}</span>
              <strong className="ml-auto text-sm">{draftPrice(chat, menu)}</strong>
            </div>
            <p className="my-1 text-sm">{chat.cart.slice(0, 2).join(" · ")}{chat.cart.length > 2 && "…"}</p>
            <small>{[chat.draft.type && (chat.draft.type === "Delivery" ? "Entrega" : "Retirada"), chat.methods.find(m => m.id === chat.draft.method)?.name].filter(Boolean).join(" · ")}</small>
            {(chat.quote || chat.cart.length > 2) && <details><summary className={summaryClass}>Ver resumo</summary><p className="whitespace-pre-wrap">{chat.quote?.text ?? chat.cart.join("\n")}</p></details>}
          </div>}
          {canEdit && <Button className="ml-auto" variant="contained" color="primary" disabled={blocked} onClick={() => void edit()}>{chat.cart.length ? "Corrigir pedido" : "Montar pedido"}</Button>}
        </div>}
      {may && (why ? <p className="m-0 p-3">{why}</p> : <form onSubmit={reply} className="grid gap-3 p-3">
        <Field label="Resposta" value={body} input={{ maxLength: 1000, enterKeyHint: "send", readOnly: call.busy }} multiline maxRows={5} onKeyDown={keys} onChange={event => setBody(event.target.value)}
          action={<Button type="submit" variant="contained" color="primary" disabled={call.blocked || !body.trim()}>Enviar</Button>} />
        {chat.state !== "human" && <small>Ao enviar, você assume o atendimento.</small>}
      </form>)}
      <div className="border-0 border-t border-solid border-rule px-3">
        {access["messaging.assign"] && access["messaging.reply"] && !chat.muted && agents.length > 1 && <details>
          <summary className={summaryClass}>Passar para outra pessoa</summary>
          <div className="grid gap-3 pb-3"><ChoiceGroup label="Quem atende" maxButtons={6} options={agents.filter(a => a !== chat.assignee).map(a => [a, a] as const)} value={login} change={setLogin} />
            <Button variant="outlined" className="justify-self-start" disabled={call.blocked || !login} onClick={() => void call.command({ action: "assign", ...base, login }).then(ok => { if (ok) setLogin("") })}>Passar atendimento</Button></div>
        </details>}
        {may && !chat.muted && !health.demo && <details>
          <summary className={summaryClass}>Fornecedor, família ou outro contato</summary>
          <Button variant="outlined" className="mb-3" disabled={call.blocked} onClick={() => setAsk("mute")}>Nunca atender este contato</Button>
        </details>}
        <details>
          <summary className={summaryClass}>Registro de atendimento</summary>
          <ol className="mt-0 pb-3 pl-5 [overflow-wrap:anywhere]">{chat.audit.map(a => <li key={a.id}>{at(a.at)} · {a.actor} · {a.action}</li>)}</ol>
          {access["customers.consent"] && access["messaging.reply"] && !health.demo && <Button color="error" className="mb-3" disabled={call.blocked} onClick={() => setAsk("erase")}>Apagar conversa</Button>}
        </details>
      </div>
    </div>
    {!chat.muted && <aside aria-label="Perfil e pedidos" className={`min-w-0 border-0 border-solid border-rule min-[1180px]:max-h-[max(36rem,80dvh)] min-[1180px]:overflow-y-auto min-[1180px]:border-l ${beside ? "" : "min-[1180px]:hidden"} ${profile ? "" : "max-[1179px]:hidden"}`}>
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
      <form onSubmit={event => { event.preventDefault(); void call.command({ action: "mute", ...base }).then(ok => { if (ok) setAsk(undefined) }) }}>
        <p>O atendente virtual não responde mais {nameOf(chat)}. As próximas mensagens ficam só no celular e não aparecem no Primos.</p>
        <Submit busy={call.busy} disabled={call.blocked} error={call.error} back={() => setAsk(undefined)}>Nunca atender</Submit>
      </form>
    </Dialog>}
    {ask === "order" && editing && menu && <WhatsappOrder chat={editing.chat} version={version} previous={editing.previous} chosen={editing.chosen}
      conversation={{ count: chat.entries.filter(e => e.from === "customer" && e.at > heard).length, content: <div className="flex flex-col gap-3">{chat.entries.map(entry => <Bubble key={entry.id} entry={entry} access={readOnly} call={call} chatId={chat.id} resend={setAsk} />)}</div> }}
      menu={menu} canSend={on && open && !chat.withdrawn && access["messaging.automate"]} close={() => { setEditing(undefined); setAsk(undefined) }} done={(message, discarded) => {
      setUndo(discarded !== undefined ? { ...editing.chat.draft, send: "draft", chatId: id, version: discarded + 1 } : undefined)
      setEditing(undefined); setAsk(undefined); setProfile(false); setSaid(message); call.refresh()
    }} />}
    {ask && ask !== "erase" && ask !== "mute" && ask !== "order" && <Dialog title="Enviar esta mensagem de novo?" busy={call.busy} close={() => setAsk(undefined)}>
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
  const call = useCommand(() => setRefresh(n => n + 1)), [typed] = useState<Typed>(() => new Map()), [open, setOpen] = useState<ChatRow>()
  const list = useRef<HTMLDivElement>(null), thread = useRef<HTMLDivElement>(null), left = useRef<number>(undefined)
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
      if (matchMedia("(max-width: 799px)").matches) thread.current?.scrollIntoView({ block: "start" })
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
  const turn = (forward: boolean) => { setTrail(forward && data?.next ? [...trail, data.next] : trail.slice(0, -1)); list.current?.scrollTo({ top: 0 }); if (matchMedia("(max-width: 799px)").matches) list.current?.scrollIntoView({ block: "start" }) }
  const away = selected !== undefined ? "max-[799px]:hidden" : ""
  return <section aria-label="WhatsApp">
    <PageHeading title="WhatsApp" help={<HelpButton place="messaging" />} />
    {failed && (chats || !data) && <Notice severity="error" action={<Button onClick={() => setRefresh(n => n + 1)}>Atualizar</Button>}>Não foi possível atualizar as conversas.</Notice>}
    {!data && !failed && <Loading page>Carregando conversas…</Loading>}
    {data && <>
      <Status health={data.health} access={access} call={call} />
      {data.health.mode !== "off" && !data.health.stopped && <AgentClosed openCash={openCash} />}
      {access["messaging.automate"] && <ChoiceGroup label="Mostrar" className={"mb-4 " + (tab === "chats" ? away : "")} options={[["chats", "Conversas"], ["performance", "Desempenho"], ["texts", "Mensagens"]]} value={tab} change={setTab} />}
      {tab === "texts" ? <WhatsappTexts /> : tab === "performance" ? <WhatsappPerformance open={id => { show(id); setTab("chats") }} /> : <>
      {call.error && selected === undefined && <Notice severity="error">{call.error}</Notice>}
      <Filters className={away} filter={filter} counts={data.counts} text={text} search={setText} choose={next => { setText(""); setQuery(""); setTrail([]); setFilter(next) }} />
      <div className="grid overflow-hidden rounded-lg border border-solid border-rule bg-white min-[800px]:grid-cols-[minmax(17rem,27%)_minmax(0,1fr)]">
        <WhatsappList className={`border-0 border-solid border-rule min-[800px]:border-r ${away}`} list={list} chats={chats} pinned={pinned} selected={selected} filter={filter} finding={!!typing} failed={failed} retry={() => setRefresh(n => n + 1)} clear={() => setText("")}
          open={show} page={trail.length} more={!!data.next} turn={turn} />
        {selected !== undefined ? <div ref={thread} tabIndex={-1} className="min-w-0 outline-none max-[799px]:min-h-dvh">
          <Thread key={selected} id={selected} health={data.health} agents={data.agents} access={access} call={call} refresh={refresh} back={back} order={order} typed={typed} seen={setOpen} beside={beside} setBeside={shown => { setBeside(shown); try { localStorage.setItem(profileKey, shown ? "shown" : "hidden") } catch { /* Only for this visit. */ } }} />
        </div> : !!chats?.length && <p className="m-auto p-6 max-[799px]:hidden">Escolha uma conversa.</p>}
      </div>
      </>}
    </>}
  </section>
}
