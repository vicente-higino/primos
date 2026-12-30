import type { Ref } from "react"
import Button from "@mui/material/Button"
import { useLive } from "../live"
import SearchField from "../SearchField"
import { Notice } from "../Shell"
import { Empty, FilterButton, FilterGroup, Loading } from "../ui"
import { at, nameOf } from "./labels"
import { allergyReason, chatFilters, seriousReasons, waitOf, type ChatCounts, type ChatFilter, type ChatRow } from "./model"

const waitTones = { new: "bg-chip text-ink", long: "bg-[#fff2d8] text-warning shadow-[inset_0_0_0_1px_currentColor]", late: "bg-danger text-white" }
/** How long the customer waits for the team. The fill changes with the colour, so it is seen without telling colours apart. */
export function Wait({ since }: { since: string }) {
  const { clock } = useLive(), { text, level } = waitOf(since, clock)
  return <span data-wait={level} className={`inline-block rounded px-2 py-0.5 text-sm font-semibold ${waitTones[level]}`}>{level === "late" && <b aria-hidden className="mr-1">!</b>}{text}</span>
}

/** Who has the conversation. */
function handler(chat: ChatRow, me: string | undefined) {
  if (chat.muted) return "Nunca atendido"
  if (chat.assignee) return chat.assignee === me ? "Com você" : "Com " + chat.assignee
  return { agent: "Atendente virtual", human: "Com a equipe", waiting: "Ninguém assumiu" }[chat.state]
}

function Row({ chat, selected, open }: { chat: ChatRow; selected: boolean; open: () => void }) {
  const { staff } = useLive()
  // Taken, a chat keeps what whoever opens it must not miss.
  const reason = chat.muted ? "" : chat.state === "waiting" ? chat.reason || "Espera a equipe" : chat.state === "human" && seriousReasons.includes(chat.reason) ? chat.reason : ""
  const why = [chat.approvals > 0 && "Resposta para aprovar", chat.problems > 0 && "Envio para conferir", reason].filter(Boolean), allergy = reason === allergyReason
  return <li><button type="button" data-chat={chat.id} onClick={open} aria-pressed={selected}
    className="grid w-full cursor-pointer gap-1 border-0 border-b border-solid border-rule bg-white px-4 py-3 text-left text-ink hover:bg-chip focus-visible:outline-2 focus-visible:-outline-offset-2 aria-pressed:bg-pressed aria-pressed:text-white [overflow-wrap:anywhere]">
    <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><strong>{nameOf(chat)}</strong>{chat.since ? <Wait since={chat.since} /> : chat.last && <small className="text-inherit!">{at(chat.last.at)}</small>}</span>
    {why.length > 0 && <span className={`font-semibold ${selected ? "" : "text-danger"} ${allergy ? "justify-self-start rounded px-2 py-0.5 shadow-[inset_0_0_0_1px_currentColor]" : ""}`}>{why.join(" · ")}</span>}
    {chat.last && <span className="truncate">{chat.last.mine ? "Restaurante: " : ""}{chat.last.text}</span>}
    <small className={selected ? "text-inherit!" : "text-muted"}>{[handler(chat, staff?.login), chat.since && chat.last && at(chat.last.at)].filter(Boolean).join(" · ")}</small>
  </button></li>
}

const nobody: Record<ChatFilter, string> = { needs: "Ninguém espera a equipe agora.", mine: "Nenhuma conversa com você.", approval: "Nenhuma resposta para aprovar.", problems: "Nenhum envio para conferir.", all: "Nenhuma conversa ainda." }

export function Filters({ filter, counts, text, search, choose, className = "" }: { filter: ChatFilter; counts: ChatCounts; text: string; search: (text: string) => void; choose: (filter: ChatFilter) => void; className?: string }) {
  return <div className={`mb-2 flex flex-wrap gap-2 ${className}`}>
    {/* A search looks at every conversation, so no filter is on during it. Tapping one ends it. */}
    <FilterGroup label="Conversas">{(Object.keys(chatFilters) as ChatFilter[]).filter(id => counts[id] || filter === id || (id !== "approval" && id !== "problems")).map(id =>
      <FilterButton key={id} pressed={!text.trim() && filter === id} count={counts[id]} onClick={() => choose(id)}>{chatFilters[id]}</FilterButton>)}</FilterGroup>
    <SearchField className="flex-[1_1_16rem]" label="Buscar conversa" placeholder="Nome, telefone ou nº do pedido" value={text} update={value => search(value.slice(0, 80))} />
  </div>
}

/** One page of conversations. `chats` is missing while another page, filter or search loads. */
export default function WhatsappList({ chats, pinned, selected, filter, finding, failed, retry, clear, open, page, more, turn, list, className = "" }: {
  chats?: ChatRow[]; /** The open conversation, when it is not in this page. */ pinned?: ChatRow; selected?: number; filter: ChatFilter; finding: boolean; failed: boolean; retry: () => void; clear: () => void
  open: (id: number) => void; /** From 0. */ page: number; more: boolean; turn: (forward: boolean) => void; list: Ref<HTMLDivElement>; className?: string
}) {
  const none = !!chats && !chats.length
  return <div ref={list} className={`min-w-0 split:overflow-y-auto split:overscroll-contain ${className}`}>
    {finding && chats && !none && <p role="status" className="m-0 border-0 border-b border-solid border-rule px-4 py-2 text-sm text-muted">{more || page ? "Resultados · página " + (page + 1) : chats.length === 1 ? "1 conversa encontrada" : chats.length + " conversas encontradas"}</p>}
    <ul aria-label="Lista de conversas" className="m-0 list-none p-0">
      {pinned && <Row chat={pinned} selected open={() => open(pinned.id)} />}
      {chats?.map(chat => <Row key={chat.id} chat={chat} selected={chat.id === selected} open={() => open(chat.id)} />)}
    </ul>
    {!chats && (failed ? <Notice severity="error" action={<Button onClick={retry}>Tentar de novo</Button>}>{finding ? "Não foi possível buscar." : "Não foi possível abrir a lista."}</Notice> : <Loading>{finding ? "Buscando…" : "Carregando conversas…"}</Loading>)}
    {none && (finding ? <div className="px-4 pb-6 text-center"><Empty>Nenhuma conversa encontrada.</Empty><Button variant="outlined" onClick={clear}>Limpar busca</Button></div> : !pinned && <Empty>{page ? "Nada mais nesta página." : nobody[filter]}</Empty>)}
    {chats && (page > 0 || more) && <nav aria-label="Páginas de conversas" className="flex flex-wrap items-center justify-between gap-3 p-2">
      {page > 0 && <Button onClick={() => turn(false)}>Página anterior</Button>}
      {more && <Button className="ml-auto" onClick={() => turn(true)}>Próxima página</Button>}
    </nav>}
  </div>
}
