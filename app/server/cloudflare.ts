import { z } from "zod"

// The owner's Cloudflare account, reached with the token saved in Gestão → Integrações.
const cloudflare = process.env.PRIMOS_CLOUDFLARE_URL ?? "https://api.cloudflare.com/client/v4"
/** Comment on every DNS record Primos makes. Records without it belong to someone else and are never changed. */
export const mark = "Primos: servidor do restaurante"

/** A problem the operator can act on. Its message goes to the screen. */
export class NetworkError extends Error {
  /** Cloudflare's answer, when that was the problem. */
  status?: number
  constructor(message: string, status?: number) { super(message); this.status = status }
}

export const recordShape = z.object({ id: z.string(), type: z.string(), content: z.string().optional(), comment: z.string().nullish(), proxied: z.boolean().optional() })
export async function cloud<T>(token: string, path: string, shape: z.ZodType<T>, method = "GET", body?: object,
  denied = "A Cloudflare recusou o token. Confira o token e as permissões dele.",
  { refused = "", timeout = 20_000 } = {}): Promise<T> {
  let response
  try {
    response = await fetch(cloudflare + path, { method, signal: AbortSignal.timeout(timeout), body: body instanceof FormData ? body : body && JSON.stringify(body),
      headers: { authorization: "Bearer " + token, ...(body instanceof FormData ? {} : { "content-type": "application/json" }) } })
  } catch { throw new NetworkError("Sem resposta da Cloudflare. Confira a internet.") }
  // Cloudflare also answers 400 to a malformed token, but only for a read is that the likely reason.
  if ([401, 403].includes(response.status) || (response.status === 400 && method === "GET")) throw new NetworkError(denied, response.status)
  if (!response.ok) throw new NetworkError(refused ? `${refused} (erro ${response.status}).` : "A Cloudflare não aceitou a alteração do domínio (erro " + response.status + "). Confira os registros deste nome.", response.status)
  // Some deletions are answered with nothing.
  const text = await response.text()
  return z.object({ result: shape }).parse(text ? JSON.parse(text) : { result: null }).result
}

const zoneShape = z.array(z.object({ id: z.string(), name: z.string(), account: z.object({ id: z.string() }) }))
export async function findZone(token: string, host: string) {
  const parts = host.split(".")
  for (let i = 0; i < parts.length - 1; i++) {
    const [zone] = await cloud(token, "/zones?name=" + parts.slice(i).join("."), zoneShape)
    if (zone) return { id: zone.id, name: zone.name, account: zone.account.id, records: "/zones/" + zone.id + "/dns_records" }
  }
  throw new NetworkError("O token não dá acesso a este domínio.")
}

/** Points a name somewhere. A record someone else made, such as the restaurant's website, is never changed. */
export async function pointName(token: string, records: string, host: string, record: { type: "A" | "CNAME"; content: string; ttl: number; proxied: boolean }) {
  const found = await cloud(token, records + "?name=" + host, z.array(recordShape))
  const used = found.filter(item => ["A", "AAAA", "CNAME"].includes(item.type))
  const same = (item: typeof used[number]) => item.type === record.type && item.content === record.content && !!item.proxied === record.proxied
  if (used.length === 1 && same(used[0])) return
  const own = used.find(item => item.comment === mark)
  if (used.some(item => item !== own)) throw new NetworkError(`${host} já é usado na Cloudflare. Escolha outro nome.`)
  await cloud(token, records + (own ? "/" + own.id : ""), recordShape, own ? "PUT" : "POST", { ...record, name: host, comment: mark })
}

/** Removes records Primos made for a name. With `content`, only the one still pointing there: the name may have a new use. */
export async function removeOwn(token: string, records: string, type: string, name: string, content?: string) {
  for (const old of await cloud(token, records + "?type=" + type + "&name=" + name, z.array(recordShape)))
    if (old.comment === mark && (content === undefined || old.content === content)) await cloud(token, records + "/" + old.id, z.unknown(), "DELETE")
}
