import type { Choices, Draft } from "./recipes"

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
  const keys = Object.keys(initial)
  return lines.find(line => line.productId === productId && !line.notes?.trim()
    && Object.keys(line.changes).length === keys.length && keys.every(key => line.changes[key] === initial[key]))
}

export function restoreLine(lines: Draft[], removed: RemovedLine) {
  if (lines.length >= lineLimit || lines.some(line => line.id === removed.line.id)) return lines
  const next = lines.slice()
  next.splice(removed.index, 0, removed.line)
  return next
}
