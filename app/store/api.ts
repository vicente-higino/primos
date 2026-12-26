import { unfold } from "../src/store/fold.ts"
import type { EventKind, StoreView } from "../src/store/model.ts"

export class ApiError extends Error {
  status: number; code: string
  constructor(message: string, status: number, code: string) { super(message); this.status = status; this.code = code }
}
/** Inside Gestão the page is only a preview: nothing is sent and the photos come from there. */
export const preview = location.pathname.startsWith("/loja/")
/** The Totem uses these pages inside the staff's app, whose build has another address. Decided when each is built. */
export const totem = import.meta.env.BASE_URL !== "/loja/"
/** No addresses of its own, nothing kept in the browser, and photos that came another way. */
export const embedded = preview || totem
export const previewPictures = new Map<string, string>()
export const pictureUrl = (id: string, width: number) => embedded ? previewPictures.get(id) ?? "" : `/api/store/images/${id}?w=${width}`

export async function api<T>(path: string, body?: unknown, headers: Record<string, string> = {}, timeout = 20_000): Promise<T> {
  if (preview) throw new ApiError("Esta é só uma prévia. Nada é enviado.", 0, "preview")
  let response, text
  try {
    response = await fetch("/api/store/" + path, { method: body === undefined ? "GET" : "POST", headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) })
    text = await response.text()
  } catch { throw new ApiError("Sem resposta do restaurante. Confira sua conexão.", 0, "offline") }
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { /* A page from the connection in between, not from the restaurant. */ }
  if (!response.ok) throw new ApiError(data?.error ?? "Não foi possível falar com o restaurante. Tente de novo.", data ? response.status : 0, data?.code ?? "offline")
  return data as T
}
export type Loaded = { view: StoreView; kept: boolean }
export async function loadMenu(): Promise<Loaded> {
  let response
  try { response = await fetch("/api/store/menu", { signal: AbortSignal.timeout(20_000) }) } catch { throw new ApiError("Sem conexão com o restaurante.", 0, "offline") }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new ApiError(data?.error ?? "Sem conexão com o restaurante.", data ? response.status : 0, data?.code ?? "offline")
  return { view: unfold(data), kept: response.headers.get("x-store-kept") === "1" }
}

const session = (key: string) => { try { return sessionStorage.getItem(key) } catch { return null } }
/** The link that brought this visit, if any. Forgotten when the tab closes. */
export const campaign = () => session("loja-link") ?? ""
export function noteCampaign() {
  const code = new URLSearchParams(location.search).get("m")
  if (code && /^[a-z0-9]{1,16}$/.test(code)) try { sessionStorage.setItem("loja-link", code) } catch { /* Counted without the link. */ }
}
/** Adds one to a counter. No visitor id goes with it, and a failure is nobody's problem. */
export function tally(kind: EventKind, key = "", once = false) {
  if (embedded) return
  const mark = "loja-visto-" + kind + key
  if (once) { if (session(mark)) return; try { sessionStorage.setItem(mark, "1") } catch { /* Counted again on reload. */ } }
  void fetch("/api/store/count", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, key: key.slice(0, 60), link: campaign() }), keepalive: true }).catch(() => {})
}
