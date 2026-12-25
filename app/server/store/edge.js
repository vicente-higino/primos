/*
 * Runs in the owner's Cloudflare account, in front of the store's tunnel. copy.ts installs it; nothing here runs on this
 * computer. The restaurant always answers first. Only when it does not, visitors get the last public copy of the page, the
 * menu and the photos, marked as such. Orders, accounts and payments have a route without this program, so they never pass here.
 */
const patience = 10_000

/** Where the copy of an address is kept, or null for what must come from the restaurant. */
export function keyOf(path) {
  if (path === "/api/store/menu" || path.startsWith("/api/store/images/") || path.startsWith("/loja/") || path === "/manifest.webmanifest") return path
  if (path.startsWith("/api/") || ["/sw.js", "/robots.txt", "/sitemap.xml"].includes(path)) return null
  // One page for every address, as in the store's own service worker.
  return "/"
}

async function copyOf(request, env) {
  const url = new URL(request.url), key = keyOf(url.pathname)
  if (!key) return null
  if (url.protocol === "http:") { url.protocol = "https:"; return new Response(null, { status: 308, headers: { location: url.href, "cache-control": "no-store" } }) }
  const { value, metadata } = await env.COPY.getWithMetadata(key, "stream")
  if (!value) return null
  const file = key.startsWith("/loja/assets/"), headers = { ...JSON.parse(env.HEADERS), "content-type": metadata.type, "cache-control": file ? "public, max-age=31536000, immutable" : "no-store", ...(file ? {} : { "x-store-kept": "1" }) }
  // The page says 503, so a search engine that comes now keeps what it knew. Browsers show it all the same.
  return new Response(request.method === "HEAD" ? null : value, key === "/" ? { status: 503, headers: { ...headers, "retry-after": "600" } } : { headers })
}

export default {
  async fetch(request, env) {
    if (!["GET", "HEAD"].includes(request.method)) return fetch(request)
    // Waits only for the answer to begin: a photo may take its time after that.
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), patience)
    let answer
    try { answer = await fetch(request, { signal: stop.signal }) } catch { /* Answered by the copy. */ } finally { clearTimeout(timer) }
    if (answer && answer.status < 500) return answer
    return await copyOf(request, env).catch(() => null) ?? answer ?? new Response("Sem resposta do restaurante. Tente de novo em instantes.", { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } })
  },
}
