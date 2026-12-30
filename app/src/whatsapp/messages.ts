/** What the team may see and change of what the agent says (owner request, 2026-12-30). Read by the server and by the screen. */
export const moments = { start: "Início", hours: "Horário e entrega", items: "Itens", address: "Endereço", payment: "Pagamento", order: "Pedido", team: "Passar à equipe", notices: "Avisos" } as const
export type Moment = keyof typeof moments

/** Each `{part}` is filled in by the server and has to stay in the text. */
type Editable = { moment: Moment; when: string; text: string; parts?: Record<string, /** Only for the preview. */ string> }
const texts = {
  greeting: { moment: "start", when: "Cliente cumprimenta, sem pedir nada", text: "Oi! O que vai ser hoje? Pode escrever tudo de uma vez: os itens, se é entrega ou retirada e a forma de pagamento." },
  greetingAgain: { moment: "start", when: "Cliente cumprimenta de novo", text: "Pode mandar o seu pedido quando quiser." },
  consentThanks: { moment: "start", when: "Cliente autoriza o uso de IA", text: "Obrigado! O que vai ser hoje?" },
  closedUntil: { moment: "hours", when: "Restaurante fechado, com horário para abrir", text: "Estamos fechados agora. Abrimos {quando}.", parts: { quando: "às 18h" } },
  closedLater: { moment: "hours", when: "Restaurante fechado, sem horário para abrir", text: "Estamos fechados agora. Mande a mensagem de novo quando abrirmos." },
  noPromo: { moment: "items", when: "Cliente pergunta por promoção e não há nenhuma", text: "Não temos promoção no momento." },
  discarded: { moment: "order", when: "Cliente desiste antes de confirmar", text: "Tudo bem, descartei o que tinha anotado. Nenhum pedido foi feito." },
  nothingNoted: { moment: "order", when: "Cliente desiste sem ter pedido nada", text: "Tudo bem! Não tenho nenhum pedido anotado por aqui. Se você já pediu de outro jeito, a equipe pode ajudar." },
  noOrder: { moment: "order", when: "Cliente pergunta de um pedido que não existe", text: "Não encontrei pedido em andamento feito por aqui. Quer fazer um? Se já pediu de outro jeito, a equipe pode ajudar." },
  corrected: { moment: "order", when: "Equipe corrige o pedido e manda ao cliente", text: "A equipe ajustou o seu pedido." },
  orderedEnd: { moment: "order", when: "Final da mensagem de pedido confirmado", text: "Para mudar ou cancelar, fale com a equipe." },
  handoff: { moment: "team", when: "Cliente pede uma pessoa, reclama ou quer cancelar", text: "Certo, vou chamar alguém da equipe. A resposta vem por aqui mesmo." },
  refused: { moment: "team", when: "Cliente não autoriza o uso de IA", text: "Sem problema. Alguém da equipe responde por aqui." },
  lost: { moment: "team", when: "Atendente não entende o cliente", text: "Para não errar o seu pedido, vou chamar alguém da equipe." },
  trouble: { moment: "team", when: "Falha no atendente", text: "Não consegui continuar por aqui. Vou chamar alguém da equipe." },
  file: { moment: "team", when: "Cliente manda foto ou arquivo", text: "Recebi o arquivo, mas não consigo abrir por aqui. Vou chamar alguém da equipe." },
  large: { moment: "team", when: "Pedido muito grande", text: "Para um pedido desse tamanho, quem combina é a equipe. Já estou chamando." },
  borderline: { moment: "team", when: "Endereço no limite de duas áreas", text: "Esse endereço fica no limite entre duas áreas de entrega. Vou chamar alguém da equipe para confirmar a taxa." },
  audio: { moment: "start", when: "Cliente manda áudio", text: "Ainda não consigo ouvir áudio. Pode escrever o pedido, por favor?" },
  ready: { moment: "notices", when: "Pedido pronto para retirar", text: "Seu pedido #{numero} está pronto para retirar!", parts: { numero: "1234" } },
  departed: { moment: "notices", when: "Pedido saiu para entrega", text: "Seu pedido #{numero} saiu para entrega!", parts: { numero: "1234" } },
} satisfies Record<string, Editable>
export type EditableKey = keyof typeof texts
export const editable: Record<EditableKey, Editable> = texts
export const editableKeys = Object.keys(texts) as EditableKey[]

/** Said when the agent introduces itself. Empty leaves it without a name. */
export const names = { agentName: "Nome do atendente", restaurantName: "Nome do restaurante" } as const
export type NameKey = keyof typeof names
export type TextKey = EditableKey | NameKey
export const textKeys = [...Object.keys(names), ...editableKeys] as [TextKey, ...TextKey[]]
export const isName = (key: TextKey): key is NameKey => key in names

export const textMax = 300, nameMax = 40
/** Text the agent reads back from its own messages to know what it had said. */
const reserved = /Não encontrei "|dá para (acrescentar|tirar)|Confira o seu pedido:|Escreva os itens e as quantidades\.$|Qual item do pedido você quer mudar\?$/
/** Why a text cannot be used, or an empty string. An empty name, or an empty text, is the original. */
export function textProblem(key: TextKey, value: string): string {
  const text = value.trim()
  if (!text) return ""
  const max = isName(key) ? nameMax : textMax
  if (text.length > max) return `Use até ${max} caracteres.`
  if (/\p{Cc}/u.test(isName(key) ? text : text.replace(/\n/g, ""))) return "Retire os caracteres especiais."
  const parts = isName(key) ? [] : Object.keys(editable[key].parts ?? {})
  for (const part of parts) if (!text.includes(`{${part}}`)) return `Mantenha {${part}} no texto.`
  if (/[{}]/.test(parts.reduce((rest, part) => rest.replaceAll(`{${part}}`, ""), text))) return parts.length ? `Use chaves só em ${parts.map(p => `{${p}}`).join(" e ")}.` : "Retire as chaves."
  if (/R\$/i.test(text)) return "Não escreva preços. O atendente usa os do cardápio."
  if (text.includes("·")) return "Troque o ponto “·” por vírgula."
  return reserved.test(text) ? "Este trecho é de outra mensagem do atendente. Escreva de outro jeito." : ""
}
export const fill = (text: string, parts: Record<string, string> = {}) => text.replace(/\{(\w+)\}/g, (whole, part: string) => parts[part] ?? whole)

export type TextChange = { id: number; /** Empty went back to the original. */ text: string; actor: string; at: string }
export type TextRow = { key: string; moment: Moment; when: string; /** As the customer reads it, with fictional data. */ sample: string; /** Only of those the team may change. */ edit?: EditableKey }
export type TextsView = {
  /** False on a demonstration. */ canEdit: boolean
  rows: TextRow[]
  /** What the team wrote. A key without a change is not here. The first of each history is the one in use. */
  changes: Partial<Record<TextKey, TextChange[]>>
}
/** `seen` is the id of the last change on the screen, or 0. */
export type TextCommand = { key: TextKey; text: string; seen: number }
