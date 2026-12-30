import assert from "node:assert/strict"
import test from "node:test"
import { createServer } from "node:net"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { once } from "node:events"
import { parseQueues } from "../server/printing/discovery.ts"
import { validTarget } from "../server/printing/adapters.ts"
import { formatSlip, escpos, plain, sendTcp, windowsOutcome } from "../server/printing/adapters.ts"
import decodeQR from "qr/decode.js"

test("only literal private IPv4 destinations and safe Windows queue names are accepted", () => {
  for (const ip of ["192.168.1.5", "172.16.0.1", "172.31.1.2", "10.2.3.4"]) assert.ok(validTarget("tcp:" + ip))
  for (const value of ["172.15.0.1", "172.32.1.2", "192.168.2.256", "10.0.0.01", "10.1.1.1:80", "10.0.0.1\n",
    "localhost", "127.0.0.1", "::1", "169.254.169.254", "8.8.8.8"]) assert.equal(validTarget("tcp:" + value), false)
  assert.equal(validTarget("windows:Caixa\n"), false)
  const queues = parseQueues(JSON.stringify([
    { Name: "Balcão", PortName: "USB001", DriverName: "Thermal" },
    { Name: "Salvar", PortName: "USB002", DriverName: "Microsoft Print to PDF" },
    { Name: "Arquivo", PortName: "FILE:", DriverName: "Generic" },
  ]))
  assert.deepEqual(queues, [{ name: "Balcão", supported: true }, { name: "Salvar", supported: false },
    { name: "Arquivo", supported: false }])
})

test("checking connectivity sends no print data", async () => {
  const device = createServer()
  device.listen(0, "127.0.0.1")
  await once(device, "listening")
  try {
    const address = device.address()
    assert.ok(address && typeof address !== "string")
    const incoming = once(device, "connection")
    assert.equal((await sendTcp("127.0.0.1", Buffer.alloc(0), address.port)).status, "sent")
    const [socket] = await incoming
    socket.resume()
    await once(socket, "end")
    assert.equal(socket.bytesRead, 0)
  } finally { device.close() }
})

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

test("the order number alone on its line is larger, and the rest keeps the chosen size", () => {
  const bytes = (large: boolean) => escpos(["PRIMOS\n#1042\nOBS: #1042 trocar"], large, false).toString("latin1")
  assert.equal(bytes(false), "\x1b@\x1d!\x00PRIMOS\n\x1d!\x11#1042\n\x1d!\x00OBS: #1042 trocar\n\n\n\n")
  assert.equal(bytes(true), "\x1b@\x1d!\x11PRIMOS\n\x1d!\x22#1042\n\x1d!\x11OBS: #1042 trocar\n\n\n\n")
})

test("network printers get readable text instead of question marks", () => {
  assert.equal(plain("½ salsicha + 1½ linguiça — “sem” cebola… 1º · 2× −R$ 5"), '1/2 salsicha + 1 1/2 linguica - "sem" cebola... 1o - 2x -R$ 5')
  const settings = { width: 58, large: false, spacing: 0, copies: 1 }, text = "½ calabresa + ½ quatro queijos especial"
  const [network] = formatSlip(text, { ...settings, target: "tcp:192.168.1.50" })
  assert.ok(network.startsWith("1/2 calabresa"))
  assert.ok(network.split("\n").every(line => line.length <= 32))
  assert.ok(formatSlip(text, { ...settings, target: "windows:Caixa" })[0].startsWith("½ calabresa"))
})

test("a Windows slip is repeated only when nothing went to the printer", () => {
  assert.equal(windowsOutcome(0, "printing\r\n").status, "sent")
  for (const code of [1, null, 2, 3, 4]) assert.equal(windowsOutcome(code, "").status, "failed")
  for (const code of [1, null]) assert.equal(windowsOutcome(code, "printing\r\n").status, "uncertain")
})

test("the Windows script stops before printing on a missing, stopped or blocked printer", { skip: process.platform !== "win32" }, () => {
  const script = fileURLToPath(new URL("../server/printing/windows.ps1", import.meta.url)), env = { ...process.env, PSModulePath: undefined }
  const run = (...args: string[]) => {
    const { status, stdout } = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", ...args],
      { env, windowsHide: true, encoding: "utf8", timeout: 30_000, input: JSON.stringify({ queue: "Primos teste", slips: ["x"], large: false }) })
    assert.ok(!stdout.includes("printing"))
    return status
  }
  // Stands in for the list of printers of this Windows.
  const listing = (body: string) => run("-ExecutionPolicy", "RemoteSigned", "-Command", `function Get-Printer { ${body} }; & '${script}'; exit $LASTEXITCODE`)
  const queue = (state: string) => `[pscustomobject]@{ Name = 'Primos teste'; DriverName = 'Generic'; PortName = 'USB001'; PrinterStatus = '${state}' }`
  assert.equal(listing(""), 2)
  assert.equal(listing(queue("Offline")), 3)
  for (const state of ["Paused", "PaperOut", "Printing, DoorOpen"]) assert.equal(listing(queue(state)), 4, state)
  assert.equal(listing(queue("Normal")), 2, "goes on to the queue itself, which does not exist")
  assert.equal(listing("throw 'spooler'"), 1)
  assert.equal(run("-ExecutionPolicy", "Restricted", "-File", script), 1)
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
    const slips = formatSlip("R$\u00a040,00 · 1× Pão de açúcar\x1b@\x1dV\x01", { width: 80, large: false, spacing: 0, copies: 2 })
    const bytes = escpos(slips, false, true)
    assert.equal((await sendTcp("127.0.0.1", bytes, address.port)).status, "sent")
    await finished
    const packet = Buffer.concat(chunks)
    assert.deepEqual(packet, bytes)
    assert.match(packet.toString(), /R\$ 40,00 - 1x Pao de acucar/)
    assert.equal(packet.toString().split("\x1dV\x01").length, 3)
    assert.ok(!escpos(slips, true, false).includes(Buffer.from([29,86,1])))
  } finally { device.close() }
})

test("a QR code goes to the printer as an image a phone can read, once per copy", () => {
  const address = "https://loja.exemplo.test/?tipo=retirada&m=abc234"
  const bytes = escpos(["Um", "Dois"], true, true, address), start = Buffer.from([29, 118, 48, 0])
  assert.equal(bytes.toString("latin1").split(start.toString("latin1")).length, 3)
  const at = bytes.indexOf(start), width = bytes.readUInt16LE(at + 4), height = bytes.readUInt16LE(at + 6)
  assert.ok(width * 8 <= 384, "fits 58 mm paper"); assert.ok(height >= 180 && height <= 240)
  const data = new Uint8Array(width * 8 * height * 4).fill(255)
  for (let y = 0; y < height; y++) for (let x = 0; x < width * 8; x++) if (bytes[at + 8 + y * width + (x >> 3)] & 128 >> (x & 7)) data.fill(0, (y * width * 8 + x) * 4, (y * width * 8 + x) * 4 + 3)
  assert.equal(decodeQR({ width: width * 8, height, data }), address)
  assert.deepEqual(escpos(["Um"], false, true, null), escpos(["Um"], false, true))
})
