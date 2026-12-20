import assert from "node:assert/strict"
import test from "node:test"
import { createServer } from "node:net"
import { once } from "node:events"
import { formatSlip, escpos, sendTcp } from "../server/printing/adapters.ts"

test("paper width, copies and line spacing are applied before output", () => {
  for (const width of [58, 80]) for (const large of [false, true]) {
    const max = (width === 58 ? 32 : 48) / (large ? 2 : 1)
    const slips = formatSlip("Água sem gás\n" + "X".repeat(150), { width, large, copies: 2, spacing: 1 })
    assert.equal(slips.length, 2)
    assert.ok(slips[0].includes("Água sem gás\n\n"))
    assert.match(slips[1], /VIA 2\/2/)
    assert.ok(slips.every(s => s.split("\n").every(line => line.length <= max)))
  }
})

test("loopback printer receives ESC/POS bytes with one cut per copy and no embedded user controls", async () => {
  const device = createServer()
  const chunks: Buffer[] = []
  const finished = new Promise<void>(resolve => device.once("connection", socket => {
    socket.on("data", chunk => chunks.push(Buffer.from(chunk)))
    socket.on("end", resolve)
  }))
  device.listen(0, "127.0.0.1")
  await once(device, "listening")
  try {
    const address = device.address()
    assert.ok(address && typeof address !== "string")
    const slips = formatSlip("R$\u00a040,00 · Pão de açúcar\x1b@\x1dV\x01", { width: 80, large: false, spacing: 0, copies: 2 })
    const bytes = escpos(slips, false, true)
    assert.equal((await sendTcp("127.0.0.1", bytes, address.port)).status, "sent")
    await finished
    const packet = Buffer.concat(chunks)
    assert.deepEqual(packet, bytes)
    assert.match(packet.toString(), /R\$ 40,00 - Pao de acucar/)
    assert.equal(packet.toString().split("\x1dV\x01").length, 3)
    assert.ok(!escpos(slips, true, false).includes(Buffer.from([29,86,1])))
  } finally { device.close() }
})
