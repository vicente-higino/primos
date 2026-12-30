import { requestId } from "./api.ts"

/*
 * Ids of forms sent without an answer. The same content sent again keeps its id, so the server records it once. They
 * outlive a closed form or a page opened again, for some minutes: after that the same content is taken as something new.
 * Only a digest of the content is kept, never the content.
 */
const key = "primos-attempts", lasts = 10 * 60_000
type Saved = Record<string, { id: string; at: number }>
let memory: Saved = {}

/** Two 32-bit halves. It only has to tell one person's recent forms apart. */
function digest(text: string) {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36) + text.length.toString(36)
}

function read(now: number): Saved {
  try { memory = JSON.parse(sessionStorage.getItem(key) ?? "{}") as Saved } catch { /* Storage blocked: this page's own memory is what there is. */ }
  return Object.fromEntries(Object.entries(memory).filter(([, saved]) => typeof saved?.id === "string" && now - saved.at < lasts && saved.at <= now))
}
function write(saved: Saved) {
  memory = saved
  try { sessionStorage.setItem(key, JSON.stringify(saved)) } catch { /* As above. */ }
}

/** The id for sending this content: the earlier one when its answer never came. */
export function attemptId(content: string, now = Date.now()) {
  const saved = read(now), name = digest(content), id = saved[name]?.id ?? requestId()
  write({ ...saved, [name]: { id, at: saved[name]?.at ?? now } })
  return id
}

/** The server answered that it is recorded. The same content from now on is a new record. */
export function attemptDone(content: string, now = Date.now()) {
  const { [digest(content)]: _, ...rest } = read(now)
  write(rest)
}
