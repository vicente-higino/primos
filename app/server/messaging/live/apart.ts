import { request, type RequestOptions } from "node:https"
import { Readable } from "node:stream"

/**
 * `fetch` for the calls to the model, which must run side by side. Node's own `fetch` puts simultaneous requests with a
 * body on one HTTP/2 connection and sends each only after the answer of the one before (seen in Node 26.4), so one
 * customer waited for the answers of the others. Here each call has a connection of its own, over HTTP/1.1. It is not kept
 * open: a call on a connection the other side has just closed is lost, and may have been charged.
 *
 * Only for what `askModel` sends: a text body, plain headers and no redirects.
 */
export function callApart(options: Pick<RequestOptions, "ca"> = {}): typeof fetch {
  return (address, { method, headers, body, signal } = {}) => new Promise<Response>((resolve, reject) => {
    if (typeof body !== "string") throw new TypeError("Só texto")
    const call = request(String(address), { ...options, method, headers: Object.fromEntries(new Headers(headers)), signal: signal ?? undefined, agent: false }, answer => {
      const status = answer.statusCode!
      if (status >= 300 && status < 400) { answer.destroy(); return reject(new TypeError("Redirecionamento recusado")) }
      const found = new Headers()
      for (let i = 0; i < answer.rawHeaders.length; i += 2) found.append(answer.rawHeaders[i], answer.rawHeaders[i + 1])
      if (status === 204) { answer.resume(); return resolve(new Response(null, { status, headers: found })) }
      resolve(new Response(Readable.toWeb(answer) as ReadableStream<Uint8Array>, { status, headers: found }))
    })
    call.on("error", reject)
    call.end(body)
  })
}
