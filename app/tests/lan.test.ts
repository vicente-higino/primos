import assert from "node:assert/strict"
import test from "node:test"
import { sortWays } from "../server/lan.ts"

const card = { name: "Ethernet", address: "192.168.1.100", physical: true, router: true, metric: 25 }
const vpn = { name: "sing-box", address: "172.19.0.1", physical: false, router: false, metric: 0 }
const wsl = { name: "vEthernet (WSL)", address: "172.17.240.1", physical: false, router: false, metric: 0 }
const order = (...ways: typeof card[]) => sortWays(ways).map(way => way.name)
test("the network card with a router comes before VPN and virtual adapters", () => {
  // Seen on a real PC on 2026-12-21: sing-box took the internet route with 172.19.0.1.
  assert.deepEqual(order(vpn, wsl, card), ["Ethernet", "sing-box", "vEthernet (WSL)"])
  assert.equal(order({ ...vpn, router: true, metric: 1 }, card)[0], "Ethernet")
})
test("cable and Wi-Fi together use the one Windows prefers", () => {
  assert.equal(order({ ...card, name: "Wi-Fi", address: "192.168.1.120", metric: 50 }, card)[0], "Ethernet")
})
test("a shared virtual switch still works, public addresses are never offered", () => {
  assert.equal(order({ ...vpn, name: "vEthernet (Externo)", address: "192.168.1.7", router: true }, { ...card, name: "USB", address: "192.168.42.2", router: false })[0], "vEthernet (Externo)")
  assert.deepEqual(order({ ...card, address: "203.0.113.4" }, { ...vpn, address: "100.86.230.7" }, { ...wsl, address: "169.254.1.1" }), [])
})
