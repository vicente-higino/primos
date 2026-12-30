import { normalize } from "../search.ts"
import { textProblem } from "./messages.ts"

/*
 * Answers the team writes for common questions, such as parking (owner request, 2026-12-30). A question is recognised without
 * the model: every word of it has to be in one of the answer's phrases or be of the kind any question has. Anything else in
 * the message leaves it to be read as always, so an answer never comes in place of an order.
 */
export type Ready = { id: string; title: string; phrases: string[]; text: string }
export type AnswerRow = Ready & { active: boolean; /** Id of its last change. */ seen: number; actor: string; at: string }
export type AnswersView = { canEdit: boolean; answers: AnswerRow[] }
export type AnswerCommand = Ready & { active: boolean; seen: number }
export const limits = { active: 30, title: 40, phrases: 12, phrase: 40, text: 500 } as const

const set = (words: string) => new Set(words.split(" "))
/** "Vagas" and "vaga" are the same word. */
const stem = (word: string) => word.length > 3 ? word.replace(/s$/, "") : word
const wordsOf = (text: string) => normalize(text).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).map(stem)
/** What any question may have around its subject. Without "não": a denial is never answered as if it were the question. */
const around = new Set([...set("oi oie ola opa bom boa dia tarde noite tudo bem por favor pf pfv e eh a o as os um uma uns umas de do da dos das no na nos nas em pra para pro ao com que se me diz fala saber gostaria queria quero sobre mais ou eu a gente voces vcs vc voce ai la aqui dai loja restaurante lanchonete pizzaria estabelecimento lugar tem tinha teria ha existe possui possuem faz fazem fazer aceita aceitam pode posso podemos da dar consigo ter como qual quais onde quando quanto quantos custa e esta sao funciona obrigado obrigada pessoa pessoas algum alguma alguns algumas ainda tambem moco moca amigo amiga")].map(stem))
const days = new Set([...set("hoje amanha segunda terca quarta quinta sexta sabado domingo feira feriado semana fim manha hora horas agora")].map(stem))
const free = (word: string) => around.has(word) || days.has(word) || /^\d{1,3}h?$/.test(word)
const asks = /[?？]|\b(tem|teria|ha|existe|possui|possuem|aceitam?|faz|fazem|posso|podemos|como|qual|quais|onde|quanto|saber)\b/

const subject = (phrase: string) => wordsOf(phrase).filter(w => !around.has(w))
/** Every word a customer orders with. A phrase made only of them would take an order for a question. */
export const menuWords = (items: { name: string; category: string; removable: string[]; extras: { label: string }[]; groups: { options: { label: string }[] }[] }[]) =>
  new Set(items.flatMap(i => [i.name, i.category, ...i.removable, ...i.extras.map(e => e.label), ...i.groups.flatMap(g => g.options.map(o => o.label))]).flatMap(wordsOf))
export const onMenu = (phrase: string, menu: Set<string>) => subject(phrase).filter(w => !days.has(w)).every(w => menu.has(w))
/** The same phrase, however it was written. */
export const samePhrase = (a: string, b: string) => subject(a).sort().join(" ") === subject(b).sort().join(" ")

function one(text: string, answers: Ready[], asked: boolean): Ready | null {
  // In the middle of an order a lone word may be a name or a street.
  if (asked && !asks.test(normalize(text))) return null
  const said = wordsOf(text), found: { answer: Ready; size: number }[] = []
  for (const answer of answers) {
    const own = new Set(answer.phrases.flatMap(wordsOf))
    if (!said.length || !said.every(w => own.has(w) || free(w))) continue
    const size = Math.max(0, ...answer.phrases.map(subject).filter(words => words.length && words.every(w => said.includes(w))).map(words => words.length))
    if (size) found.push({ answer, size })
  }
  const best = Math.max(0, ...found.map(f => f.size)), top = found.filter(f => f.size === best)
  return top.length === 1 ? top[0].answer : null
}
/** The answers to what was asked, and what else the message says. Null when nothing in it is one of the questions. */
export function readyAsk(text: string, answers: Ready[], asked = false): { found: Ready[]; rest: string } | null {
  if (!answers.length || text.length > 400) return null
  const whole = one(text, answers, asked)
  if (whole) return { found: [whole], rest: "" }
  // "Tem estacionamento e aceita reserva?" is two questions, only when each half is one by itself.
  const halves = text.split(/\s*[?!.,\n]+\s*(?:e\s+)?|\s+e\s+/i).filter(part => wordsOf(part).some(w => !around.has(w))), both = halves.map(h => one(h + "?", answers, asked))
  if (halves.length > 1 && /[?？]/.test(text) && both.every(Boolean)) return { found: [...new Set(both as Ready[])], rest: "" }
  const parts = text.split(/(?<=[.!?])\s+|\n+/).filter(part => part.trim()), each = parts.map(part => one(part, answers, asked))
  if (!each.some(Boolean)) return null
  return { found: [...new Set(each.filter(a => a !== null))], rest: parts.filter((part, i) => !each[i] && wordsOf(part).some(w => !around.has(w))).join("\n") }
}

/** Why an answer cannot be used, or an empty string. The server also compares it with the menu and with the other answers. */
export function answerProblem({ title, phrases, text }: Pick<Ready, "title" | "phrases" | "text">): { field: "title" | "phrases" | "text"; message: string } | null {
  if (!title.trim() || title.trim().length > limits.title || /\p{Cc}/u.test(title)) return { field: "title", message: `Escreva o assunto, com até ${limits.title} caracteres.` }
  if (!phrases.length) return { field: "phrases", message: "Escreva ao menos uma palavra que o cliente usa." }
  if (phrases.length > limits.phrases) return { field: "phrases", message: `Use até ${limits.phrases} linhas.` }
  for (const phrase of phrases) {
    if (phrase.length > limits.phrase || /\p{Cc}/u.test(phrase)) return { field: "phrases", message: `Use até ${limits.phrase} caracteres em cada linha.` }
    if (subject(phrase).filter(w => !days.has(w)).join("").length < 3) return { field: "phrases", message: `“${phrase}” serve para qualquer pergunta. Diga o assunto.` }
  }
  if (!text.trim()) return { field: "text", message: "Escreva a resposta." }
  if (text.trim().length > limits.text) return { field: "text", message: `Use até ${limits.text} caracteres.` }
  if (/[?？]\s*$/.test(text)) return { field: "text", message: "Não termine com uma pergunta: o atendente não entende a resposta do cliente." }
  // The same rules of the other messages, by parts, since this one may be longer.
  for (let i = 0; i < text.length; i += 200) { const problem = textProblem("greeting", text.slice(i, i + 300)); if (problem) return { field: "text", message: problem } }
  return null
}
