import { InputError } from "../../http/context.ts"
import { db } from "../../db.ts"
import { answerProblem, limits, menuWords, onMenu, samePhrase, type AnswerCommand, type AnswersView, type Ready } from "../../../src/whatsapp/answers.ts"
import { answersItself, shelf } from "./agent.ts"
import { handoffReason } from "./inbox.ts"
import { lastAnswers, readyIn } from "./ready.ts"

export const answersView = async (canEdit: boolean): Promise<AnswersView> => ({ canEdit, answers: await lastAnswers() })

/** Those turned on, for whoever is answering a customer. */
export const readyAnswers = async (): Promise<Ready[]> => (await lastAnswers()).filter(a => a.active).map(({ id, title, phrases, text }) => ({ id, title, phrases, text }))

/** As customers would ask about it, for what the agent already does by itself. */
const asked = (phrase: string) => [phrase + "?", "tem " + phrase + "?", "aceita " + phrase + "?", "vocês fazem " + phrase + "?"]
const refuse = (message: string, status?: 400 | 409): never => { throw new InputError(message, status) }

/** Records an answer. Turning one off keeps it, and none is ever deleted. */
export async function saveAnswer(input: AnswerCommand, by: { actor: string; deviceId: string }) {
  const { id, active, seen } = input, title = input.title.trim(), text = input.text.replace(/\r\n?/g, "\n").trim(), phrases = [...new Set(input.phrases.map(p => p.trim().replace(/\s+/g, " ")).filter(Boolean))]
  const problem = answerProblem({ title, phrases, text })
  if (problem) refuse(problem.message)
  const menu = active ? menuWords((await shelf().sale()).menu.items) : null
  await db.$transaction(async tx => {
    // One at a time, as the other messages.
    await tx.$queryRaw`SELECT id FROM "WaState" WHERE id = 1 FOR UPDATE`
    const all = await lastAnswers(tx), last = all.find(a => a.id === id), others = all.filter(a => a.active && a.id !== id)
    if ((last?.seen ?? 0) !== seen) refuse("Outra pessoa mudou esta resposta. Confira a atual e tente de novo.", 409)
    if (menu) {
      if (others.length >= limits.active) refuse(`Use até ${limits.active} respostas ligadas.`)
      for (const phrase of phrases) {
        if (asked(phrase).some(q => handoffReason(q))) refuse(`“${phrase}” sempre passa à equipe.`)
        if (asked(phrase).some(answersItself)) refuse(`“${phrase}” o atendente já responde sozinho.`)
        if (onMenu(phrase, menu)) refuse(`“${phrase}” está no cardápio. Acrescente outra palavra.`)
        const same = others.find(a => a.phrases.some(p => samePhrase(p, phrase)))
        if (same) refuse(`“${phrase}” já está em “${same.title}”.`)
      }
    }
    await tx.waAnswer.create({ data: { answer: id, title, phrases, text, active, actor: by.actor } })
    await tx.managementEvent.create({ data: { ...by, action: !last ? "Resposta do WhatsApp criada" : last.active === active ? "Resposta do WhatsApp mudada" : active ? "Resposta do WhatsApp ligada" : "Resposta do WhatsApp desligada", target: title, detail: "" } })
  })
}

/** Who would answer this question, without sending or keeping anything. */
export async function tryQuestion(text: string): Promise<{ by: "team" | "agent" | "answer" | "none"; titles: string[] }> {
  if (handoffReason(text)) return { by: "team", titles: [] }
  if (answersItself(text)) return { by: "agent", titles: [] }
  const found = (await readyIn(shelf().sale))(text)
  return found ? { by: "answer", titles: found.found.map(a => a.title) } : { by: "none", titles: [] }
}
