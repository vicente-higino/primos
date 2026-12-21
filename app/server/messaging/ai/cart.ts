import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import type { MenuItem } from "../../../src/catalog.ts"
import type { CartPreview, GuideCart } from "../../../src/guide.ts"
import { draftTotal, previewLine } from "../../../src/recipes.ts"
import { reviewOrder } from "../../../src/review.ts"
import { InputError } from "../../http/context.ts"
import { checkDraftStock, type Tx } from "../../stock.ts"
import type { analyze } from "./openai.ts"

export async function planCart(tx: Tx, result: ReturnType<typeof analyze>,
  menu: { version: number; items: MenuItem[] }, saved?: GuideCart) {
  function clarify(reason: string, question: string) {
    result.action = "clarify"
    result.proposal = { rows: [], warnings: [reason], question }
    return undefined
  }
  if (result.action !== "suggest") return
  const cart: GuideCart = saved ?? { menuVersion: menu.version, lines: [], notes: "", type: "Pickup",
    address: "", reference: "", areaVersion: 0, method: "" }
  const original = cart.lines
  const { items, warnings } = reviewOrder({ source: "WhatsApp", lines: original }, { ...menu, canEdit: false })
  if (warnings.length || cart.menuVersion !== menu.version)
    throw new InputError("Revise o cardápio e salve o rascunho novamente.", 409)
  const lines = [...original]
  const changes: CartPreview["changes"] = []
  for (const row of result.proposal.rows) {
    const option = row.options.find(o => o.id === row.selected)!
    const adding = result.edit === "add"
    const matches = lines.filter(line => line.productId === option.id &&
      (adding ? !line.notes && isDeepStrictEqual(line.changes, option.changes)
        : !option.removal || line.changes["-" + option.removal] === "remove"))
    if (matches.length > 1 || (!adding && !matches.length))
      return clarify(matches.length ? "Mais de uma linha corresponde ao pedido." : "Item ausente no rascunho.",
        "Qual item do pedido deseja alterar? Informe o tamanho e os detalhes.")
    const current = matches[0]
    const before = current?.quantity ?? 0
    const after = adding ? before + row.quantity : result.edit === "remove" ? 0 : row.quantity
    if (after > 99 || after === before)
      return clarify("Confira a quantidade final.", "Quantas unidades de " + option.name + " deseja ao todo?")
    const line = current ?? { id: randomUUID(), productId: option.id, name: option.name, changes: option.changes, quantity: 0 }
    const details = previewLine(line, items).parts.flatMap(p => p.instruction ? [p.instruction] : [])
    if (line.notes) details.push(line.notes)
    changes.push({ name: line.name, before, after, details: [...new Set(details)] })
    if (!after) lines.splice(lines.indexOf(line), 1)
    else if (current) lines[lines.indexOf(line)] = { ...line, quantity: after }
    else lines.push({ ...line, quantity: after })
  }
  if (lines.length > 100) throw new InputError("O rascunho comporta até 100 linhas.")
  const prepared = lines.map(line => ({ ...line, ...previewLine(line, items) }))
  if (prepared.some(line => line.missing.length))
    return clarify("Faltam opções. Complete o item no pedido guiado.", "Pode confirmar as opções do pedido?")
  await checkDraftStock(tx, prepared)
  return { cart: { ...cart, lines }, preview: { changes, before: draftTotal(original, items), after: draftTotal(lines, items) } }
}
