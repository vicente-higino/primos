import type { ServerResponse } from "node:http"
import type { Track } from "../../src/store/model.ts"
import { changes } from "../live.ts"
import { byToken, isOpen, project } from "./track.ts"

/** Open tracking pages. Each receives only its own order, and only when what it shows changed. */
type Follower = { token: string; visitor: string; last: string }
const followers = new Map<ServerResponse, Follower>()
const everyone = 500, perVisitor = 6
let waiting: NodeJS.Timeout | undefined, running = false

const send = (response: ServerResponse, data: string) => { if (!response.write(data)) response.destroy() }
export function follow(response: ServerResponse, token: string, visitor: string, now: Track) {
  // Gone while the order was being read.
  if (response.destroyed) return true
  if (followers.size >= everyone || [...followers.values()].filter(f => f.visitor === visitor).length >= perVisitor) return false
  response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no", "x-content-type-options": "nosniff" })
  const last = JSON.stringify(now)
  followers.set(response, { token, visitor, last })
  response.once("close", () => followers.delete(response))
  send(response, "data: " + last + "\n\n")
  return true
}
async function tell() {
  if (running) { schedule(); return }
  running = true
  try {
    for (const [response, follower] of followers) {
      const row = await byToken(follower.token)
      if (!row) { response.end(); continue }
      const next = JSON.stringify(await project(row))
      if (next !== follower.last && followers.has(response)) { follower.last = next; send(response, "data: " + next + "\n\n") }
      if (!isOpen(row)) response.end()
    }
  } catch { /* The next change, or the page's own check, tries again. */ } finally { running = false }
}
/** Many changes in a row are read once. */
function schedule() { waiting ??= setTimeout(() => { waiting = undefined; void tell() }, 250).unref() }
changes.addEventListener("changed", () => { if (followers.size) schedule() })
setInterval(() => { for (const response of followers.keys()) send(response, ": \n\n") }, 20_000).unref()
export const closeFollowers = () => { for (const response of followers.keys()) response.end(); followers.clear() }
