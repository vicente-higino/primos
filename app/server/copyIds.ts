import { randomUUID } from "node:crypto"

/**
 * IDs that records from another copy of Primos get here. One with the same name takes the ID already in use here, so
 * orders and links keep pointing at it. Otherwise it keeps its own, unless another record of the copy took that one.
 */
export function adoptIds<T extends { id: string }>(incoming: T[], here: T[], nameOf: (record: T) => string) {
  const names = new Map(here.map(record => [nameOf(record), record.id]))
  const ids = new Map<string, string>()
  const taken = new Set<string>()
  for (const record of incoming) {
    const id = names.get(nameOf(record))
    if (id === undefined || taken.has(id)) continue
    ids.set(record.id, id)
    taken.add(id)
  }
  for (const record of incoming) {
    if (ids.has(record.id)) continue
    const id = taken.has(record.id) ? randomUUID() : record.id
    ids.set(record.id, id)
    taken.add(id)
  }
  return ids
}
