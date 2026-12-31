import type { Menu, MenuItem } from "./catalog.ts"
import type { OrderSource } from "./domain.ts"
import { itemBlocks } from "./kitchen.ts"
import { available, initialChoices, previewLine, quickGroup, type Choices, type Draft, type Part } from "./recipes.ts"
import { repeatOrder, type RepeatFlag } from "./review.ts"

/** One item of a combination. Prices are never kept: they come from today's menu every time. */
export type ShortcutLine = Omit<Draft, "id">
/** A combination offered in Novo pedido: pinned (with an id), or found in enough recent orders. */
export type Shortcut = { id?: number; name: string; lines: ShortcutLine[]; /** Recent orders with exactly this, on suggestions only. */ orders?: number }
export type MenuShortcuts = { shortcuts: Shortcut[]; /** May pin, rename, order and remove. */ canPin: boolean }
export type ShortcutCommand = { action: "pin"; name: string; lines: ShortcutLine[] }
  | { action: "rename"; id: number; name: string } | { action: "reorder"; ids: number[] } | { action: "remove"; id: number }

export const pinLimit = 6
export const pinLines = 10
/** Pins come first. Suggestions only fill what is left, so the products stay near the top. */
export const suggestionLimit = 3
export const suggestionOrders = 5

/** The same items with the same choices and notes, whatever their order. */
export function combinationKey(lines: ShortcutLine[]) {
  return JSON.stringify(lines.map(line => JSON.stringify([line.productId, line.quantity, line.notes?.trim() ?? "",
    Object.entries(line.changes).sort(([a], [b]) => a < b ? -1 : 1)])).sort())
}

/** Taps to pick these choices by hand, beyond the ones a product starts with. */
function choiceTaps(changes: Choices, initial: Choices) {
  let taps = 0
  for (const [key, value] of Object.entries(changes)) {
    if (initial[key] === value) continue
    const [, prefix, name] = /^(@[^:]+:)?(.*)$/s.exec(key)!
    // One flavour is one tap and two are one per half. Outside a combo the product itself offers Meio a meio.
    if (name === "1ª metade") taps += value === changes[(prefix ?? "") + "2ª metade"] ? 1 : prefix ? 3 : 2
    else if (name === "2ª metade") continue
    else taps += name.startsWith("+") && Number(value) > 1 ? Number(value) : 1
  }
  return taps
}

/** Taps one shortcut replaces, counted as on a wide screen, where the menu and the order show side by side. */
export function tapsSaved(lines: ShortcutLine[], items: MenuItem[]) {
  return lines.reduce((sum, line) => {
    const item = items.find(i => i.id === line.productId)
    if (!item) return sum + line.quantity
    // The menu adds a can with its flavour in one tap.
    const quick = quickGroup(item)
    return sum + line.quantity + choiceTaps(line.changes, initialChoices(item, items)) - (quick && line.changes[quick.label] ? 1 : 0)
  }, -1)
}

/** What a line differs in, by combo item: choices, then what leaves and what is added. */
export function changeBlocks(line: ShortcutLine, parts: Part[]) {
  return itemBlocks({ ...line, id: "", stations: [], parts })
    .map(block => ({ ...block, changes: block.changes.filter(text => !/^[\d.]+ (un|g|ml|porção) · /.test(text)) }))
    .filter(block => block.changes.length)
}

/** Why a product cannot be sold now, naming the combo items at fault. */
function outText(line: ShortcutLine, items: MenuItem[]) {
  const item = items.find(i => i.id === line.productId)
  const missing = (item?.availability === "active" ? item.components ?? [] : []).flatMap(c => {
    const child = items.find(i => i.id === c.productId)
    return child && available(child, items) ? [] : [child?.name ?? "um item"]
  })
  return line.name + (missing.length ? " (falta " + missing.join(", ") + ")" : "")
}

/** A combination against today's menu: what can be added, at which price, and what needs attention. */
export type ReadyShortcut = Shortcut & { key: string; ready: Draft[]; flags: RepeatFlag[]; unavailable: string[]; price: number
  /** A required choice has to be made, so the price may rise. */
  incomplete: boolean; items: { text: string; details: string }[] }

export function readyShortcut(shortcut: Shortcut, source: OrderSource, menu: Menu): ReadyShortcut {
  let next = 0
  const { items, lines, flags, subtotal } = repeatOrder({ lines: shortcut.lines.map(line => ({ ...line, id: "", stations: [] })) }, source, menu, () => String(next++))
  const views = lines.map(line => ({ line, ...previewLine(line, items) }))
  return { ...shortcut, key: shortcut.id === undefined ? combinationKey(shortcut.lines) : "pin-" + shortcut.id, ready: lines, flags, price: subtotal,
    unavailable: shortcut.lines.filter(line => !items.some(i => i.id === line.productId)).map(line => outText(line, menu.items)),
    incomplete: views.some(view => view.missing.length > 0),
    items: views.map(({ line, parts }) => ({ text: line.quantity + "× " + line.name,
      details: [...changeBlocks(line, parts).map(({ name, changes }) => (name ? name + ": " : "") + changes.join(", ")),
        line.notes?.trim() && "Obs.: " + line.notes.trim()].filter(Boolean).join(" · ") })) }
}

/** Pins in full, even when something is out. Suggestions only when every item can go out as it did. */
export function readyShortcuts(shortcuts: Shortcut[], source: OrderSource, menu: Menu) {
  return shortcuts.map(shortcut => readyShortcut(shortcut, source, menu))
    .filter(({ id, unavailable, flags, incomplete }) => id !== undefined || !unavailable.length && !flags.length && !incomplete)
}

/** Adds a combination to an order. Items already there with the same choices and note gain units; the rest get their own line. */
export function addShortcut(draft: Draft[], { ready, flags }: Pick<ReadyShortcut, "ready" | "flags">, newId: () => string) {
  const lines = draft.slice()
  const added: RepeatFlag[] = []
  let first = ""
  for (const line of ready) {
    const key = combinationKey([{ ...line, quantity: 1 }])
    const index = lines.findIndex(other => other.quantity + line.quantity <= 1000 && combinationKey([{ ...other, quantity: 1 }]) === key)
    const next = index < 0 ? { ...line, id: newId() } : { ...lines[index], quantity: lines[index].quantity + line.quantity }
    if (index < 0) lines.push(next)
    else lines[index] = next
    first ||= next.id
    const flag = flags.find(flag => flag.id === line.id)
    if (flag) added.push({ id: next.id, changes: next.changes, text: flag.text })
  }
  return { lines, flags: added, first }
}
