import { agentTarget, privateIPv4 } from "../../src/printing.ts"
import { sendToAgent } from "./agents.ts"
import { qrImage, qrRows } from "./qr.ts"
import { spawn } from "node:child_process"
import { createConnection } from "node:net"
import { fileURLToPath } from "node:url"
import type { Printer } from "../../generated/prisma/client.ts"

export type Outcome = { status: "captured" | "sent" | "failed" | "uncertain"; note: string; output?: string }
const unknown: Outcome = { status: "uncertain", note: "Confirme no papel antes de repetir." }
const failed = (note: string): Outcome => ({ status: "failed", note })
const sent: Outcome = { status: "sent", note: "Envio concluído. Papel não confirmado." }

export function validTarget(value: string): boolean {
  const remote = agentTarget(value)
  if (remote) return validTarget("windows:" + remote.queue)
  return value === "virtual" || (value.startsWith("tcp:") && privateIPv4(value.slice(4))) ||
    (/^windows:[^\p{Cc}]{1,150}$/u.test(value) && !/pdf|xps|onenote|\bfax\b/i.test(value))
}

/** Letters every ESC/POS printer has, whatever its code page. */
export function plain(text: string) {
  return text.replace(/(\d)(?=[¼-¾⅐-⅞])/g, "$1 ").normalize("NFKD").replace(/\p{M}/gu, "").replace(/⁄/g, "/")
    .replace(/[·•−‐-―]/g, "-").replace(/×/g, "x").replace(/°/g, "o").replace(/[‘’‚′]/g, "'").replace(/[“”„″«»]/g, '"').replace(/€/g, "EUR")
    .replace(/[^ -~\n]/g, "?")
}

export function formatSlip(content: string, printer: Pick<Printer, "width" | "large" | "spacing" | "copies"> & { target?: string }) {
  const columns = (printer.width === 58 ? 32 : 48) / (printer.large ? 2 : 1)
  const lines: string[] = []
  // Keep LF for our layout. Strip ESC/POS commands, control characters and bidirectional overrides from free text.
  for (const raw of content.normalize("NFC").split("\n")) {
    const clean = raw.replace(/[\p{Cc}\p{Cf}\p{Zs}]/gu, " ").trimEnd()
    // Before wrapping: "½" takes three columns as "1/2".
    let line = printer.target?.startsWith("tcp:") ? plain(clean) : clean
    while (line.length > columns) {
      const end = line.lastIndexOf(" ", columns)
      const cut = end < columns / 2 ? columns : end
      lines.push(line.slice(0, cut))
      line = line.slice(cut).trimStart()
    }
    if (line) lines.push(line)
  }
  const body = lines.join("\n".repeat(1 + printer.spacing))
  return Array.from({ length: printer.copies }, (_, i) => printer.copies > 1 ? "VIA " + (i + 1) + "/" + printer.copies + "\n" + body : body)
}

/** The order number, alone on its line. windows.ps1 has the same rule. Short enough for three times the size on 58 mm. */
const bigLine = /^#[\w-]{1,9}$/

// Basic ESC/POS profile. Use the invariant character set across firmware code pages.
export function escpos(slips: string[], large: boolean, cut: boolean, qr?: string | null) {
  const code = qr ? qrImage(qr) : Buffer.alloc(0)
  const size = (n: number) => Buffer.from([29, 33, n]), usual = large ? 17 : 0
  return Buffer.concat(slips.flatMap(text => [
    Buffer.from([27, 64]), size(usual),
    ...plain(text).split("\n").flatMap(line => bigLine.test(line)
      ? [size(usual + 17), Buffer.from(line + "\n", "ascii"), size(usual)] : [Buffer.from(line + "\n", "ascii")]),
    code, Buffer.from("\n\n\n"),
    Buffer.from(cut ? [29, 86, 1] : []),
  ]))
}

export function sendTcp(host: string, bytes: Buffer, port = 9100): Promise<Outcome> {
  return new Promise(resolve => {
    const socket = createConnection({ host, port })
    let writing = false
    const timer = setTimeout(() => finish(writing ? unknown : failed("Impressora sem resposta.")), 6000)
    function finish(result: Outcome) {
      clearTimeout(timer)
      socket.destroy()
      resolve(result)
    }
    socket.once("error", () => finish(writing ? unknown : failed("Sem conexão com a impressora.")))
    socket.once("connect", () => {
      writing = true
      socket.end(bytes, () => finish(sent))
    })
  })
}

/** The script says "printing" right before the first slip leaves. Without it nothing went out, however it ended. */
export function windowsOutcome(code: number | null, output: string): Outcome {
  if (code === 0) return sent
  if (output.includes("printing")) return unknown
  return failed(code === 2 ? "Fila ou papel incompatível no Windows." : code === 3 ? "Impressora desligada ou desconectada."
    : code === 4 ? "Impressora pausada, sem papel, aberta ou com erro." : "O Windows não conseguiu começar a impressão.")
}

function windows(queue: string, slips: string[], large: boolean, qr?: string[]): Promise<Outcome> {
  return new Promise(resolve => {
    const script = fileURLToPath(new URL("./windows.ps1", import.meta.url))
    // Windows blocks every script unless told otherwise, so the policy cannot be left to the computer.
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned", "-File", script],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] })
    let output = ""
    child.stdout.setEncoding("utf8").on("data", chunk => { output += chunk })
    const timer = setTimeout(() => { child.kill(); resolve(unknown) }, 30000)
    child.once("error", () => { clearTimeout(timer); resolve(failed("Serviço Windows indisponível.")) })
    child.once("close", code => {
      clearTimeout(timer)
      resolve(windowsOutcome(code, output))
    })
    child.stdin.on("error", () => { /* use the process result */ })
    child.stdin.end(JSON.stringify({ queue, slips, large, qr }))
  })
}

/** What the screen shows of a slip. */
export const slipText = (slips: string[], qr?: string | null) => slips.map(slip => slip + (qr ? "\n[QR code] " + qr : "")).join("\n---\n")

export async function sendToPrinter(printer: Printer, content: string, qr?: string | null): Promise<Outcome> {
  const remote = agentTarget(printer.target)
  if (!validTarget(printer.target) || (printer.target !== "virtual" && !remote && process.env.PRIMOS_TEST === "1")) return failed("Destino não autorizado no servidor.")
  const slips = formatSlip(content, printer)
  if (printer.target === "virtual") {
    switch (printer.simulation) {
      case "offline": return failed("Simulação · desconectada.")
      case "paper": return failed("Simulação · sem papel.")
      case "failure": return failed("Simulação · falha antes do envio.")
      case "unknown": return unknown
      default: return { status: "captured", note: "Impressora virtual · sem papel físico.", output: slipText(slips, qr) }
    }
  }
  const code = qr ? qrRows(qr) : undefined
  if (remote) return sendToAgent(remote.id, { queue: remote.queue, slips, large: printer.large, qr: code })
  if (printer.target.startsWith("windows:")) {
    if (process.platform !== "win32") return failed("A fila exige um servidor Windows.")
    return windows(printer.target.slice(8), slips, printer.large, code)
  }
  return sendTcp(printer.target.slice(4), escpos(slips, printer.large, printer.cut, qr))
}
