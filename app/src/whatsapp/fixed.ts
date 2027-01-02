import { fixedList } from "./fixedList.ts"

/** The version that fixed this correction. One made after that is another mistake, whatever its number, such as in a new database. */
export function fixedIn(id: number, at?: string, list = fixedList): string | undefined {
  const [version, until] = list[id] ?? []
  return version && (!at || at < until!) ? version : undefined
}
