import assert from "node:assert/strict"
import { webcrypto } from "node:crypto"
import { createSecureServer, type Http2ServerRequest, type Http2ServerResponse } from "node:http2"
import type { AddressInfo } from "node:net"
import test, { type TestContext } from "node:test"
import * as x509 from "@peculiar/x509"
import { callApart } from "../server/messaging/live/apart.ts"

/** Offers HTTP/2 first, as the provider does. */
async function provider(t: TestContext, answer: (path: string, body: string, request: Http2ServerRequest, response: Http2ServerResponse) => void) {
  x509.cryptoProvider.set(webcrypto as Crypto)
  const algorithm = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" }, keys = await webcrypto.subtle.generateKey(algorithm, true, ["sign", "verify"]) as CryptoKeyPair
  const made = await x509.X509CertificateGenerator.createSelfSigned({ serialNumber: "01", name: "CN=localhost", keys, signingAlgorithm: algorithm, notBefore: new Date(Date.now() - 86_400_000), notAfter: new Date(Date.now() + 86_400_000),
    extensions: [new x509.BasicConstraintsExtension(true, 0, true), new x509.SubjectAlternativeNameExtension([{ type: "dns", value: "localhost" }])] })
  const cert = made.toString("pem"), key = x509.PemConverter.encode(await webcrypto.subtle.exportKey("pkcs8", keys.privateKey), "PRIVATE KEY")
  const server = createSecureServer({ cert, key, allowHTTP1: true }, async (request, response) => {
    let body = ""
    try { for await (const chunk of request) body += chunk } catch { return }
    answer(request.url, body, request, response)
  })
  await new Promise<void>(done => server.listen(0, "localhost", done))
  t.after(() => new Promise<void>(done => { server.close(() => done()); (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.() }))
  return { url: `https://localhost:${(server.address() as AddressInfo).port}`, ask: callApart({ ca: cert }) }
}
const post = (body: string, signal = AbortSignal.timeout(5_000)) => ({ method: "POST", redirect: "error" as const, headers: { authorization: "Bearer ficticia", "content-type": "application/json" }, body, signal })

test("calls to the model run side by side, also after earlier ones", async t => {
  let open = 0, most = 0
  const { url, ask } = await provider(t, (_, body, request, response) => {
    assert.equal(request.headers.authorization, "Bearer ficticia")
    most = Math.max(most, ++open)
    setTimeout(() => { open--; response.end(body) }, 300)
  })
  for (let round = 0; round < 2; round++) {
    most = 0
    const said = await Promise.all(["a", "é", "c", "d"].map(async letter => (await ask(url, post(JSON.stringify({ letter })))).json()))
    assert.deepEqual(said, ["a", "é", "c", "d"].map(letter => ({ letter })), "each call gets its own answer")
    assert.equal(most, 4, "all four were being answered at once")
  }
})
test("a refusal keeps its status, a redirect is refused and a silence ends on time", async t => {
  const { url, ask } = await provider(t, (path, _, __, response) => {
    if (path === "/429") { response.writeHead(429, { "content-type": "application/json" }); response.end('{"error":{"code":"x"}}') }
    else if (path === "/302") { response.writeHead(302, { location: "/429" }); response.end() }
    else if (path === "/meio") { response.writeHead(200); response.write('{"a":') }
  })
  const refused = await ask(url + "/429", post("{}"))
  assert.deepEqual([refused.ok, refused.status, refused.headers.get("content-type"), await refused.json()], [false, 429, "application/json", { error: { code: "x" } }])
  await assert.rejects(ask(url + "/302", post("{}")))
  await assert.rejects(ask(url + "/nada", post("{}", AbortSignal.timeout(200))))
  const half = await ask(url + "/meio", post("{}", AbortSignal.timeout(400)))
  await assert.rejects(half.text(), "an answer that stops halfway ends too")
  await assert.rejects(callApart()(url + "/429", post("{}")), "a certificate nobody trusts is refused")
})
