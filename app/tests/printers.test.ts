import assert from "node:assert/strict"
import test from "node:test"
import { createServer, type AddressInfo } from "node:net"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { once } from "node:events"
import { parseQueues } from "../server/printing/discovery.ts"
import { paperReadings, validTarget } from "../server/printing/adapters.ts"
import { equipmentWarnings } from "../src/printing.ts"
import { escpos, sendTcp, windowsOutcome } from "../server/printing/adapters.ts"
import { big, formatSlip, pair, plain, rule, strong } from "../server/printing/layout.ts"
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

test("only opted-in printers report paper and only a valid roll status lets a slip through", async () => {
  assert.ok(validTarget("tcp:paper:192.168.1.5"))
  for (const ip of ["127.0.0.1", "192.168.1.5:80", "8.8.8.8", "paper:10.1.1.1"]) assert.ok(!validTarget("tcp:paper:" + ip))
  const host = "127.0.0.1"
  const printer = { id: 1, name: "Copa", enabled: true, target: "tcp:paper:" + host }
  for (const [reply, state, status] of [
    [[0x12], "present", "sent"], [[0x1e], "low", "sent"], [[0x72], "empty", "failed"], [[0x7e], "empty", "failed"],
    [[0x16], "unknown", "failed"], [[0x12, 0x72], "unknown", "failed"], [[], "unknown", "failed"], [[0x12], "present", "uncertain"],
  ] as const) {
    const bytes: number[] = []
    const device = createServer(socket => {
      socket.on("error", () => {})
      socket.on("data", data => {
        bytes.push(...data)
        if (bytes.length === 3 && reply.length) socket.write(Buffer.from(reply))
        if (bytes.length > 3 && status === "uncertain") socket.resetAndDestroy()
      })
    }).listen(0, host)
    await once(device, "listening")
    const slip = Buffer.from("Pedido")
    try {
      const result = await sendTcp(host, slip, (device.address() as AddressInfo).port, true)
      assert.equal(result.status, status)
      assert.equal(result.paper, state)
      assert.deepEqual(bytes, [16, 4, 4, ...status === "failed" ? [] : slip])
      const paper = paperReadings([printer, { ...printer, id: 2, enabled: false }, { ...printer, id: 3, target: "tcp:" + host }])
      assert.deepEqual(Object.keys(paper), ["1"])
      assert.equal(paper[1].state, state)
      assert.deepEqual(paperReadings([printer], Date.parse(paper[1].at) + 90_000), {})
      assert.equal(equipmentWarnings([printer], [], paper).length, state === "present" ? 0 : 1)
    } finally { device.close() }
  }
})

test("one warning per disconnected computer even when it serves several printers", () => {
  const printer = { id: 1, name: "Copa", enabled: true, target: "agent:3:A" }
  const agent = { id: 3, name: "Caixa", installed: true, online: false, queues: [] }
  assert.equal(equipmentWarnings([printer, { ...printer, id: 2, target: "agent:3:B" }], [agent], {}).length, 1)
  assert.deepEqual(equipmentWarnings([{ ...printer, enabled: false }], [agent], {}), [])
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
    assert.ok(slips[0].text.includes("Água sem gás\n\n"))
    assert.match(slips[1].text, /VIA 2\/2/)
    assert.ok(slips.every(s => s.text.split("\n").length === s.styles.length && s.text.split("\n").every(line => line.length <= max)))
  }
})

test("the number is largest, items are bold and the rest keeps the chosen size", () => {
  const bytes = (large: boolean) => escpos(formatSlip([big("#1042"), strong("1x Pizza"), "Sem milho"].join("\n"), { width: 80, large, spacing: 0, copies: 1 }), large, false).toString("latin1")
  const bold = (text: string) => "\x1bE\x01" + text + "\n\x1bE\x00"
  assert.equal(bytes(false), "\x1b@\x1d!\x00\x1d!\x11" + bold("#1042") + "\x1d!\x00" + bold("1x Pizza") + "Sem milho\n\n\n\n")
  assert.equal(bytes(true), "\x1b@\x1d!\x11\x1d!\x22" + bold("#1042") + "\x1d!\x11" + bold("1x Pizza") + "Sem milho\n\n\n\n")
})

test("values reach the right edge, long lines keep their place and sections are ruled once", () => {
  const paper = { width: 58, large: false, spacing: 0, copies: 1 }
  const lay = (lines: string[], more = {}) => { const [slip] = formatSlip(lines.join("\n"), { ...paper, ...more }); return { rows: slip.text.split("\n"), styles: slip.styles } }
  assert.deepEqual(lay([rule, pair("Total", "R$\u00a040,00"), rule, rule, "Fim"]).rows, ["Total" + " ".repeat(19) + "R$ 40,00", "-".repeat(32), "Fim"])
  assert.deepEqual(lay([strong("12x Combo Família com dois X-Burgers"), "    Sem maionese da casa e sem cebola", "  OBS: cortar ao meio e mandar separado"]), {
    rows: ["12x Combo Família com dois", "    X-Burgers", "    Sem maionese da casa e sem", "    cebola", "  OBS: cortar ao meio e mandar", "       separado"], styles: "bbnnnn" })
  // A value that does not fit beside its label goes below it, still at the edge.
  assert.deepEqual(lay([pair("Nesta via · Cartão de crédito · Balcão", "R$ 1.040,00")]).rows, ["Nesta via · Cartão de crédito ·", "Balcão" + " ".repeat(15) + "R$ 1.040,00"])
  // A name too long for the largest letters is bold instead of broken.
  assert.equal(lay([big("Mesa 4"), big("Maria Aparecida da Silva")]).styles, "Bb")
  // Text typed by people cannot choose a style or send commands to the printer.
  assert.deepEqual(lay(["OBS: \u0001a\x1b@b"]), { rows: ["OBS:  a @b"], styles: "n" })
  assert.deepEqual(lay(["Um", "Dois"], { copies: 2, spacing: 1 }), { rows: ["VIA 1/2", "Um", "", "Dois"], styles: "nnnn" })
})

test("network printers get readable text instead of question marks", () => {
  assert.equal(plain("½ salsicha + 1½ linguiça — “sem” cebola… 1º · 2× −R$ 5"), '1/2 salsicha + 1 1/2 linguica - "sem" cebola... 1o - 2x -R$ 5')
  const settings = { width: 58, large: false, spacing: 0, copies: 1 }, text = "½ calabresa + ½ quatro queijos especial"
  const [network] = formatSlip(text, { ...settings, target: "tcp:192.168.1.50" })
  assert.ok(network.text.startsWith("1/2 calabresa"))
  assert.ok(network.text.split("\n").every(line => line.length <= 32))
  assert.ok(formatSlip(text, { ...settings, target: "windows:Caixa" })[0].text.startsWith("½ calabresa"))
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
  const bytes = escpos([{ text: "Um", styles: "n" }, { text: "Dois", styles: "n" }], true, true, address), start = Buffer.from([29, 118, 48, 0])
  assert.equal(bytes.toString("latin1").split(start.toString("latin1")).length, 3)
  const at = bytes.indexOf(start), width = bytes.readUInt16LE(at + 4), height = bytes.readUInt16LE(at + 6)
  assert.ok(width * 8 <= 384, "fits 58 mm paper"); assert.ok(height >= 180 && height <= 240)
  const data = new Uint8Array(width * 8 * height * 4).fill(255)
  for (let y = 0; y < height; y++) for (let x = 0; x < width * 8; x++) if (bytes[at + 8 + y * width + (x >> 3)] & 128 >> (x & 7)) data.fill(0, (y * width * 8 + x) * 4, (y * width * 8 + x) * 4 + 3)
  assert.equal(decodeQR({ width: width * 8, height, data }), address)
  assert.deepEqual(escpos([{ text: "Um", styles: "n" }], false, true, null), escpos([{ text: "Um", styles: "n" }], false, true))
})

test("a network printer that is off or silent is a confirmed failure, and one cut while writing is not", async () => {
  const slip = Buffer.alloc(20_000_000, 65)
  const probe = createServer().listen(0, "127.0.0.1"); await once(probe, "listening")
  const { port } = probe.address() as AddressInfo
  await new Promise(done => probe.close(done))
  assert.equal((await sendTcp("127.0.0.1", slip, port)).status, "failed", "nothing was sent, so it may be tried again")
  const cut = createServer(socket => { socket.on("error", () => {}); socket.once("data", () => socket.resetAndDestroy()) }).listen(0, "127.0.0.1"); await once(cut, "listening")
  try { assert.equal((await sendTcp("127.0.0.1", slip, (cut.address() as AddressInfo).port)).status, "uncertain", "part of it may be on paper") } finally { cut.close() }
})
