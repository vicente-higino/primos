import { sameChoices, type Choices, type Draft } from "./recipes.ts"

export type RemovedLine = { line: Draft; index: number }
export const lineLimit = 100

export function replaceLine(lines: Draft[], line: Draft): { lines: Draft[]; removed?: RemovedLine } {
  const index = lines.findIndex(current => current.id === line.id)
  if (index < 0) return { lines }
  const next = lines.slice()
  if (line.quantity === 0) {
    // Undo needs the original quantity, not the zero sent by the minus button.
    next.splice(index, 1)
    return { lines: next, removed: { line: lines[index], index } }
  }
  next[index] = line
  return { lines: next }
}

// A line that still matches a fresh addition, including any preselected quantities.
export function plainLine(lines: Draft[], productId: string, initial: Choices = {}) {
  return lines.find(line => line.productId === productId && !line.notes?.trim() && sameChoices(line.changes, initial))
}

export function restoreLine(lines: Draft[], removed: RemovedLine) {
  if (lines.length >= lineLimit || lines.some(line => line.id === removed.line.id)) return lines
  const next = lines.slice()
  next.splice(removed.index, 0, removed.line)
  return next
}

/** A single unit with the same choices and note, right below the original, to be changed on its own. */
export function duplicateLine(lines: Draft[], id: string, newId: string): Draft[] {
  const index = lines.findIndex(line => line.id === id)
  if (index < 0 || lines.length >= lineLimit) return lines
  const copy = { ...lines[index], id: newId, quantity: 1, changes: { ...lines[index].changes } }
  return [...lines.slice(0, index + 1), copy, ...lines.slice(index + 1)]
}

/** Takes one unit out of a line of several, right below it, to be changed on its own. The total stays the same. */
export function splitLine(lines: Draft[], id: string, newId: string): Draft[] {
  if ((lines.find(line => line.id === id)?.quantity ?? 0) < 2) return lines
  const next = duplicateLine(lines, id, newId)
  return next === lines ? lines : next.map(line => line.id === id ? { ...line, quantity: line.quantity - 1 } : line)
}
