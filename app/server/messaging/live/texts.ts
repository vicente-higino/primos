import { InputError } from "../../http/context.ts"
import { db } from "../../db.ts"
import { editable, fill, isName, names, textKeys, textProblem, type EditableKey, type NameKey, type TextCommand, type TextKey } from "../../../src/whatsapp/messages.ts"

/*
 * What the team wrote in place of the agent's own sentences. Each change is another row of WaText and none is ever altered,
 * so the last row of a key is the one in use. They are read again before each step, as the settings are.
 */
let written: Partial<Record<TextKey, string>> = {}

/** Reads what is in use now. A text this version would not accept leaves the original in its place. */
export async function loadTexts() {
  const rows = await db.$queryRaw<{ key: string; text: string }[]>`SELECT DISTINCT ON (key) key, text FROM "WaText" ORDER BY key, id DESC`
  written = Object.fromEntries(rows.filter(({ key, text }) => text && textKeys.includes(key as TextKey) && !textProblem(key as TextKey, text)).map(({ key, text }) => [key, text]))
}

export const said = (key: EditableKey, parts?: Record<string, string>) => fill(written[key] ?? editable[key].text, parts)
export const nameOf = (key: NameKey) => written[key] ?? ""

/** Records a new text. An empty one, or one equal to the original, goes back to it. */
export async function saveText({ key, text, seen }: TextCommand, by: { actor: string; deviceId: string }) {
  const value = text.replace(/\r\n?/g, "\n").trim(), problem = textProblem(key, value)
  if (problem) throw new InputError(problem)
  const next = !isName(key) && value === editable[key].text ? "" : value
  await db.$transaction(async tx => {
    // One at a time, so nobody replaces a change they have not seen.
    await tx.$queryRaw`SELECT id FROM "WaState" WHERE id = 1 FOR UPDATE`
    const last = await tx.waText.findFirst({ where: { key }, orderBy: { id: "desc" } })
    if ((last?.text ?? "") === next) return
    if ((last?.id ?? 0) !== seen) throw new InputError("Outra pessoa mudou este texto. Confira o atual e tente de novo.", 409)
    await tx.waText.create({ data: { key, text: next, actor: by.actor } })
    await tx.managementEvent.create({ data: { ...by, action: next ? "Texto do WhatsApp mudado" : "Texto do WhatsApp de volta ao original", target: isName(key) ? names[key] : editable[key].when, detail: "" } })
  })
  await loadTexts()
}
