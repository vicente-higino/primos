import { spawn } from "node:child_process"
import { createConnection, isIPv4 } from "node:net"
import { fileURLToPath } from "node:url"
import type { Printer } from "../../generated/prisma/client.ts"

export type Outcome = { status: "captured" | "sent" | "failed" | "uncertain"; note: string; output?: string }
const unknown: Outcome = { status: "uncertain", note: "Confirme no papel antes de repetir." }
const failed = (note: string): Outcome => ({ status: "failed", note })
const sent: Outcome = { status: "sent", note: "Envio concluído. Papel não confirmado." }

// Only the server operator can expose physical queues. No hosts, command lines or raw bytes supplied by browsers.
export function targets() {
  const allowed = ["virtual"]
  if (process.env.PRIMOS_TEST === "1" || !process.env.PRIMOS_PRINT_TARGETS) return allowed
  try {
    const values: unknown = JSON.parse(process.env.PRIMOS_PRINT_TARGETS)
    if (Array.isArray(values)) for (const entry of values) {
      if (typeof entry !== "string") continue
      if (entry.startsWith("tcp:") && isIPv4(entry.slice(4)) &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.slice(4))) allowed.push(entry)
      if (process.platform === "win32" && /^windows:[^\r\n]{1,150}$/.test(entry)
        && !/print to pdf|xps document writer|onenote|fax/i.test(entry)) allowed.push(entry)
    }
  } catch { /* malformed settings never enable physical printing */ }
  return [...new Set(allowed)]
}

export function formatSlip(content: string, printer: Pick<Printer, "width" | "large" | "spacing" | "copies">) {
  const columns = (printer.width === 58 ? 32 : 48) / (printer.large ? 2 : 1)
  const lines: string[] = []
  // Keep LF for our layout. Strip ESC/POS commands, control characters and bidirectional overrides from free text.
  for (const raw of content.normalize("NFC").split("\n")) {
    let line = raw.replace(/[\p{Cc}\p{Cf}\p{Zs}]/gu, " ").trimEnd()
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

// Basic ESC/POS profile. Use the invariant character set across firmware code pages.
export function escpos(slips: string[], large: boolean, cut: boolean) {
  return Buffer.concat(slips.flatMap(text => [
    Buffer.from([27, 64, 29, 33, large ? 17 : 0]),
    Buffer.from(text.normalize("NFD").replace(/\p{M}/gu, "").replace(/·/g, "-").replace(/º/g, "o")
      .replace(/ª/g, "a").replace(/[^ -~\n]/g, "?") + "\n\n\n\n", "ascii"),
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

function windows(queue: string, slips: string[], large: boolean): Promise<Outcome> {
  return new Promise(resolve => {
    const script = fileURLToPath(new URL("./windows.ps1", import.meta.url))
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", script],
      { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] })
    const timer = setTimeout(() => { child.kill(); resolve(unknown) }, 30000)
    child.once("error", () => { clearTimeout(timer); resolve(failed("Serviço Windows indisponível.")) })
    child.once("close", code => {
      clearTimeout(timer)
      resolve(code === 0 ? sent : code === 2 ? failed("Fila ou papel incompatível no Windows.") : unknown)
    })
    child.stdin.on("error", () => { /* use the process result */ })
    child.stdin.end(JSON.stringify({ queue, slips, large }))
  })
}

export async function sendToPrinter(printer: Printer, content: string): Promise<Outcome> {
  if (!targets().includes(printer.target)) return failed("Destino não autorizado no servidor.")
  const slips = formatSlip(content, printer)
  if (printer.target === "virtual") {
    switch (printer.simulation) {
      case "offline": return failed("Simulação · desconectada.")
      case "paper": return failed("Simulação · sem papel.")
      case "failure": return failed("Simulação · falha antes do envio.")
      case "unknown": return unknown
      default: return { status: "captured", note: "Impressora virtual · sem papel físico.", output: slips.join("\n---\n") }
    }
  }
  if (printer.target.startsWith("windows:")) return windows(printer.target.slice(8), slips, printer.large)
  return sendTcp(printer.target.slice(4), escpos(slips, printer.large, printer.cut))
}
