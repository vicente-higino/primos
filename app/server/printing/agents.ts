import { randomUUID } from "node:crypto"
import type { AgentInfo } from "../../src/printing.ts"
import type { Outcome } from "./adapters.ts"

// Computers with a USB printer hold a request open and receive only a job number. The slip leaves the
// server when the agent takes that job, so an offer nobody took is a confirmed failure and safe to retry.
// After the slip was taken, silence means the paper has to be checked.
export type AgentResult = "sent" | "incompatible" | "offline" | "attention" | "unavailable" | "uncertain"
/** `qr`: rows of 0 and 1. An agent installed before it existed prints the slip without the code. */
type Slip = { queue: string; slips: string[]; /** As in layout.ts, one text for each slip. */ styles?: string[]; large: boolean; qr?: string[] }
type Job = { id: string; slip: Slip; taken: boolean; finish: (outcome: Outcome) => void }
type Line = { seen: number; freed: number; jobs: Job[]; info?: AgentInfo; wake?: (job: string | null) => void }

export const waits = { poll: 20_000, online: 35_000, take: 8_000, queue: 40_000, print: 45_000 }
const lines = new Map<number, Line>()
let closed = false

const outcomes: Record<AgentResult, Outcome> = {
  sent: { status: "sent", note: "Envio concluído. Papel não confirmado." },
  incompatible: { status: "failed", note: "Fila ou papel incompatível no outro computador." },
  offline: { status: "failed", note: "Impressora desligada ou desconectada." },
  attention: { status: "failed", note: "Impressora pausada, sem papel, aberta ou com erro." },
  unavailable: { status: "failed", note: "O Windows do outro computador não conseguiu começar a impressão." },
  uncertain: { status: "uncertain", note: "Confirme no papel antes de repetir." },
}
const unreachable: Outcome = { status: "failed", note: "Computador da impressora desligado ou sem conexão." }

export function agentOnline(id: number) {
  const line = lines.get(id)
  return !!line && (!!line.wake || Date.now() - line.seen < waits.online)
}

/** Last contact of each computer since the server started. */
export const agentsSeen = () => new Map([...lines].map(([id, line]) => [id, line.seen]))
export const agentInfo = (id: number) => lines.get(id)?.info

export function sendToAgent(agent: number, slip: Slip): Promise<Outcome> {
  const line = lines.get(agent)
  if (closed || !line || !agentOnline(agent)) return Promise.resolve(unreachable)
  return new Promise(resolve => {
    // Elapsed time, which goes on when somebody changes the computer's clock.
    const started = performance.now()
    let takenAt = 0
    const job: Job = { id: randomUUID(), slip, taken: false, finish }
    const timer = setInterval(() => {
      const now = performance.now()
      if (job.taken) {
        takenAt ||= now
        if (now - takenAt > waits.print) finish(outcomes.uncertain)
        return
      }
      // Another printer on the same computer may be busy. Start counting when the agent is free again.
      const busy = line!.jobs.some(j => j.taken)
      if (now - started > waits.queue || (!busy && now - Math.max(started, line!.freed) > waits.take)) finish(unreachable)
    }, 250)
    function finish(outcome: Outcome) {
      clearInterval(timer)
      const index = line!.jobs.indexOf(job)
      if (index >= 0) line!.jobs.splice(index, 1)
      if (job.taken) line!.freed = performance.now()
      resolve(outcome)
    }
    line.jobs.push(job)
    line.wake?.(line.jobs.find(j => !j.taken)!.id)
  })
}

/** Waits for the next job. A newer request from the same agent replaces the older one. */
export function nextJob(agent: number, signal: AbortSignal, info?: AgentInfo): Promise<string | null> {
  let line = lines.get(agent)
  if (!line) lines.set(agent, line = { seen: 0, freed: 0, jobs: [] })
  // Every installer before the first versioned one ran at sign-in and sent queues only.
  line.info = info ?? { version: 1, startup: "login" }
  line.seen = Date.now()
  line.wake?.(null)
  const ready = line.jobs.find(j => !j.taken)
  if (closed || ready || signal.aborted) return Promise.resolve(ready?.id ?? null)
  const current = line
  return new Promise(resolve => {
    const timer = setTimeout(() => wake(null), waits.poll)
    const abort = () => wake(null)
    function wake(job: string | null) {
      clearTimeout(timer)
      signal.removeEventListener("abort", abort)
      if (current.wake === wake) current.wake = undefined
      if (!signal.aborted) current.seen = Date.now()
      resolve(job)
    }
    signal.addEventListener("abort", abort)
    current.wake = wake
  })
}

/** Hands the slip over once. A repeated or late request gets nothing, so a job is never printed twice. */
export function takeJob(agent: number, id: string) {
  const line = lines.get(agent)
  const job = line?.jobs.find(j => j.id === id && !j.taken)
  if (!line || !job) return null
  line.seen = Date.now()
  job.taken = true
  return job.slip
}

export function finishJob(agent: number, id: string, result: AgentResult) {
  const line = lines.get(agent)
  if (line) line.seen = Date.now()
  const job = line?.jobs.find(j => j.id === id && j.taken)
  job?.finish(outcomes[result])
  return !!job
}

/** Revoked or reinstalled: stop offering jobs to whoever holds the old credential. */
export function dropAgent(id: number) {
  const line = lines.get(id)
  if (!line) return
  lines.delete(id)
  line.wake?.(null)
  for (const job of [...line.jobs]) if (!job.taken) job.finish(unreachable)
}

export const openAgents = () => { closed = false }
export function closeAgents() {
  closed = true
  for (const line of lines.values()) line.wake?.(null)
}
