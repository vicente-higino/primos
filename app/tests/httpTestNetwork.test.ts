import assert from "node:assert/strict"
import { test } from "node:test"
import { httpTestNetwork } from "../server/httpTestNetwork.ts"

const lan = { host: "192.168.1.25", loopback: false, tls: false }
const local = { host: "127.0.0.1", loopback: true, tls: false }
const card = (address: string) => ({
  address, family: "IPv4" as const, internal: false, cidr: address + "/24",
  netmask: "255.255.255.0", mac: "00:00:00:00:00:00",
})
const cards = { ethernet: [card(lan.host)], wifi: [card("10.0.0.2")] }

test("LAN HTTP requires explicit opt-in and cannot silently replace TLS", () => {
  for (const flag of [undefined, "0", "true"]) {
    assert.throws(() => httpTestNetwork({ ...lan, flag }, cards), /requires trusted TLS/)
  }
  assert.equal(httpTestNetwork({ ...lan, tls: true }, cards), undefined)
  assert.throws(() => httpTestNetwork({ ...lan, tls: true, flag: "1" }, cards), /TLS files/)
  assert.equal(httpTestNetwork({ ...local, flag: "1" }, cards), undefined)
})

test("HTTP test traffic stays on one private subnet", () => {
  const options = { ...lan, flag: "1" }
  const network = httpTestNetwork(options, cards)
  assert.equal(network?.address, lan.host)
  assert.equal(network?.allowedPeers.check("192.168.1.55"), true)
  assert.equal(network?.allowedPeers.check("192.168.2.55"), false)
  const auto = { ...options, host: "0.0.0.0" }
  assert.throws(() => httpTestNetwork(auto, cards), /API_HOST/)
  assert.throws(() => httpTestNetwork(auto, { wan: [card("203.0.113.1")] }), /API_HOST/)
  assert.equal(httpTestNetwork(auto, { ethernet: cards.ethernet })?.address, lan.host)
})

test("phone launcher still requires loopback and a specific interface", () => {
  assert.equal(httpTestNetwork({ ...local, phoneAddress: lan.host }, cards)?.address, lan.host)
  assert.throws(() => httpTestNetwork({ ...lan, phoneAddress: lan.host }, cards), /loopback/)
  assert.throws(() => httpTestNetwork({ ...local, phoneAddress: "0.0.0.0" }, cards), /loopback/)
})
