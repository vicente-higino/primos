import { onMenu, menuWords, readyAsk, type AnswerRow, type Ready } from "../../../src/whatsapp/answers.ts"
import type { Tx } from "../../stock.ts"
import { db } from "../../db.ts"
import type { Shelf } from "./agent.ts"

/** The last row of each answer. The older ones stay as its history. */
export async function lastAnswers(tx: Tx | typeof db = db): Promise<AnswerRow[]> {
  const rows = await tx.$queryRaw<{ id: number; answer: string; title: string; phrases: string[]; text: string; active: boolean; actor: string; createdAt: Date }[]>`SELECT DISTINCT ON (answer) id, answer, title, phrases, text, active, actor, "createdAt" FROM "WaAnswer" ORDER BY answer, id DESC`
  return rows.map(({ id, answer, createdAt, ...row }) => ({ ...row, id: answer, seen: id, at: createdAt.toISOString() })).sort((a, b) => a.title.localeCompare(b.title, "pt-BR"))
}

/** Finds the team's answers in what a customer wrote. The menu may have gained a word since they were written, so it is looked at again. */
export async function readyIn(sale: Shelf["sale"]) {
  const active = (await lastAnswers()).filter(a => a.active)
  if (!active.length) return () => null
  const menu = menuWords((await sale()).menu.items), usable: Ready[] = active.map(a => ({ ...a, phrases: a.phrases.filter(p => !onMenu(p, menu)) })).filter(a => a.phrases.length)
  return (text: string, asked = false) => readyAsk(text, usable, asked)
}
