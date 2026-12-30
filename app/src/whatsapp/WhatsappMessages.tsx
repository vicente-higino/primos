import Button from "@mui/material/Button"
import type { Access } from "../permissions"
import { dayOf, timeOf } from "./labels"
import { WhoIcon } from "./WhatsappWho"
import { allergyReason, outboundStates, type ChatAlert, type Entry, type OutboundState, type WhatsappCommand } from "./model"

export type SentEntry = Entry & { from: "agent" | "staff" }
/** What can be done about a message. Without it, the conversation is only read. */
type Actions = { access: Access; blocked: boolean; chatId: number; command: (body: WhatsappCommand) => void; discard: (outboundId: number) => void; edit: (entry: SentEntry) => void; /** Being changed, so it is not sent as it was by mistake. */ editing?: number; resend: (entry: SentEntry) => void }
const tones: Partial<Record<OutboundState, string>> = { failed: "text-danger", uncertain: "text-danger", approval: "text-warning" }
const authorOf = (entry: Entry) => ({ customer: "Cliente", phone: "Equipe · Celular", agent: "Atendente virtual", staff: "Equipe" + (entry.from === "staff" && entry.actor ? " · " + entry.actor : "") })[entry.from]

function Bubble({ entry, first, actions }: { entry: Entry; /** Of whoever wrote it, one after the other. */ first: boolean; actions?: Actions }) {
  const theirs = entry.from === "customer", sent = entry.from === "agent" || entry.from === "staff" ? entry : undefined, author = authorOf(entry)
  return <div className={`grid max-w-[min(90%,38rem)] gap-1 rounded-lg border border-solid px-3 py-2 [overflow-wrap:anywhere] ${first ? "mt-2" : ""} ${theirs ? "self-start border-rule bg-white" : `self-end border-transparent ${entry.from === "agent" ? "bg-[#e6f0f7]" : "bg-[#e5f4e9]"}`}`}>
    {first ? <small className={`flex items-center gap-1 font-semibold ${entry.from === "agent" ? "text-info" : ""}`}>{entry.from === "agent" && <WhoIcon kind="robot" className="size-4" />}{author}</small> : <span className="sr-only">{author}</span>}
    <p className="m-0 whitespace-pre-wrap">{entry.body}</p>
    {sent?.buttons && <ul aria-label="Botões da mensagem" className="m-0 flex list-none flex-wrap gap-1.5 p-0">{sent.buttons.map(title => <li key={title} className="rounded-md border border-solid border-rule bg-white px-2 py-1 text-sm">{title}</li>)}</ul>}
    {"location" in entry && entry.location && <a className="inline-flex min-h-12 items-center font-semibold text-ok underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${entry.location.lat},${entry.location.lng}`}>Abrir no mapa</a>}
    <small className={`justify-self-end text-right ${sent && tones[sent.state] || "text-muted"}`}>{timeOf(entry.at)}{sent && <> · <span className={tones[sent.state] ? "font-bold" : ""}>{outboundStates[sent.state]}</span>{sent.problem && " · " + sent.problem}</>}</small>
    {sent?.state === "approval" && actions?.editing === sent.outboundId ? <strong className="text-sm text-warning">Em edição</strong> : actions && sent?.state === "approval" && actions.access["messaging.reply"] && <div className="mt-1 flex flex-wrap gap-4">
      {actions.access["orders.create"] && <Button variant="contained" color="primary" disabled={actions.blocked} onClick={() => actions.command({ action: "approve", chatId: actions.chatId, outboundId: sent.outboundId })}>Enviar resposta</Button>}
      {actions.access["orders.create"] && sent.mayEdit && <Button variant="outlined" disabled={actions.blocked} onClick={() => actions.edit(sent)}>Mudar resposta</Button>}
      <Button color="error" disabled={actions.blocked} onClick={() => actions.discard(sent.outboundId)}>Descartar e assumir</Button>
    </div>}
    {actions && sent?.canResolve && actions.access["messaging.reply"] && actions.access["messaging.recover"] && <div className="mt-1 flex flex-wrap gap-4">
      <Button variant="outlined" disabled={actions.blocked} onClick={() => actions.command({ action: "arrived", chatId: actions.chatId, outboundId: sent.outboundId })}>Chegou no celular</Button>
      <Button disabled={actions.blocked} onClick={() => actions.resend(sent)}>Enviar de novo</Button>
    </div>}
  </div>
}

/** The messages in order, with the day once and the author once for whatever they wrote in a row. */
export function Messages({ entries, actions }: { entries: Entry[]; actions?: Actions }) {
  return entries.map((entry, i) => {
    const before = entries[i - 1], day = !before || dayOf(before.at) !== dayOf(entry.at)
    return <div key={entry.id} className="contents">
      {day && <p className="m-0 mt-2 self-center rounded bg-chip px-2 py-0.5 text-sm text-muted">{dayOf(entry.at)}</p>}
      <Bubble entry={entry} first={day || authorOf(before) !== authorOf(entry)} actions={actions} />
    </div>
  })
}

/** What the customer warned about, in their own words, wherever they are served or their order is made. */
export function ChatAlerts({ alerts, className = "" }: { alerts: ChatAlert[]; className?: string }) {
  if (!alerts.length) return null
  return <div role="status" aria-label="Avisos do cliente" className={`grid ${className}`}>{alerts.map(({ reason, messages }) =>
    <p key={reason} className={`m-0 px-3 py-2 text-sm short:py-1 [overflow-wrap:anywhere] ${reason === allergyReason ? "bg-danger text-white" : "bg-[#fff2d8] text-ink"}`}>
      <strong>{reason}</strong>{messages.map(m => <span key={m.at + m.text} className="block whitespace-pre-wrap short:ml-1 short:inline">{timeOf(m.at)} · “{m.text}”</span>)}
    </p>)}</div>
}
