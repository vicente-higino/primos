import { agentTarget, privateIPv4 } from "../../src/printing.ts"
import { sendToAgent } from "./agents.ts"
import { formatSlip, plain, type Slip } from "./layout.ts"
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

// Basic ESC/POS profile. Use the invariant character set across firmware code pages.
export function escpos(slips: Slip[], large: boolean, cut: boolean, qr?: string | null) {
  const code = qr ? qrImage(qr) : Buffer.alloc(0), usual = large ? 17 : 0
  const size = (n: number) => [29, 33, n], bold = (on: number) => [27, 69, on]
  const line = (text: string, style: string) => {
    const bytes = [...Buffer.from(plain(text) + "\n", "ascii")]
    return style === "B" ? [...size(usual + 17), ...bold(1), ...bytes, ...bold(0), ...size(usual)] : style === "b" ? [...bold(1), ...bytes, ...bold(0)] : bytes
  }
  return Buffer.concat(slips.flatMap(({ text, styles }) => [
    Buffer.from([27, 64, ...size(usual), ...text.split("\n").flatMap((row, i) => line(row, styles[i]))]),
    code, Buffer.from("\n\n\n"),
    Buffer.from(cut ? [29, 86, 1] : []),
  ]))
}

export function sendTcp(host: string, bytes: Buffer, port = 9100): Promise<Outcome> {
  return new Promise(resolve => {
    const socket = createConnection({ host, port })
    let writing = false, settled: NodeJS.Timeout | undefined
    const timer = setTimeout(() => finish(writing ? unknown : failed("Impressora sem resposta.")), 6000)
    function finish(result: Outcome) {
      clearTimeout(timer)
      clearTimeout(settled)
      socket.destroy()
      resolve(result)
    }
    socket.once("error", () => finish(writing ? unknown : failed("Sem conexão com a impressora.")))
    socket.once("connect", () => {
      writing = true
      // The network accepting the bytes is not the printer accepting them: one that drops the connection right after says so
      // now. Most printers close when they have read everything; the others are given a moment.
      socket.end(bytes, () => {
        if (!bytes.length) return finish(sent)
        settled = setTimeout(() => finish(sent), 1000)
        socket.once("close", () => finish(sent)).resume()
      })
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

/** What windows.ps1 reads. An agent installed before the styles existed prints the same lines without them. */
const forWindows = (slips: Slip[]) => ({ slips: slips.map(s => s.text), styles: slips.map(s => s.styles) })

function windows(queue: string, slips: Slip[], large: boolean, qr?: string[]): Promise<Outcome> {
  return new Promise(resolve => {
    const script = fileURLToPath(new URL("./windows.ps1", import.meta.url))
    // Windows blocks every script unless told otherwise, so the policy cannot be left to the computer.
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned", "-File", script],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] })
    let output = ""
    child.stdout.setEncoding("utf8").on("data", chunk => { output += chunk })
    // Once it is gone, what it said tells whether anything was sent. Without an end there is no way to know.
    const timer = setTimeout(() => { child.kill(); setTimeout(() => resolve(unknown), 5000).unref() }, 30000)
    child.once("error", () => { clearTimeout(timer); resolve(failed("Serviço Windows indisponível.")) })
    child.once("close", code => {
      clearTimeout(timer)
      resolve(windowsOutcome(code, output))
    })
    child.stdin.on("error", () => { /* use the process result */ })
    child.stdin.end(JSON.stringify({ queue, ...forWindows(slips), large, qr }))
  })
}

/** What the screen shows of a slip. */
export const slipText = (slips: Slip[], qr?: string | null) => slips.map(slip => slip.text + (qr ? "\n[QR code] " + qr : "")).join("\n---\n")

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
  if (remote) return sendToAgent(remote.id, { queue: remote.queue, ...forWindows(slips), large: printer.large, qr: code })
  if (printer.target.startsWith("windows:")) {
    if (process.platform !== "win32") return failed("A fila exige um servidor Windows.")
    return windows(printer.target.slice(8), slips, printer.large, code)
  }
  return sendTcp(printer.target.slice(4), escpos(slips, printer.large, printer.cut, qr))
}
