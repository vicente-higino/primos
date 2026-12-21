import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { z } from "zod"
import { type WindowsQueue } from "../../src/printing.ts"

export const queueList = z.array(z.object({ Name: z.string(), DriverName: z.string(), PortName: z.string() }))
const script = [
  "$ErrorActionPreference = 'Stop'",
  "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)",
  "$queues = @(Get-Printer | Select-Object Name, DriverName, PortName)",
  "ConvertTo-Json -InputObject $queues -Compress",
].join("; ")

export function parseQueues(json: string): WindowsQueue[] {
  return usableQueues(queueList.parse(JSON.parse(json)))
}

export function usableQueues(rows: z.infer<typeof queueList>): WindowsQueue[] {
  return rows.filter(q => /^[^\p{Cc}]{1,150}$/u.test(q.Name)).map(q => ({
    name: q.Name,
    supported: !/pdf|xps|onenote|\bfax\b/i.test(q.Name + " " + q.DriverName)
      && !/^(file|portprompt|nul):?$/i.test(q.PortName),
  }))
}

async function discover() {
  if (process.platform !== "win32" || process.env.PRIMOS_TEST === "1") return []
  const { stdout } = await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
    { windowsHide: true, timeout: 10000, maxBuffer: 512 * 1024, encoding: "utf8" })
  return parseQueues(stdout)
}

let pending: Promise<WindowsQueue[]> | undefined
export function installedPrinters() {
  return pending ??= discover().finally(() => { pending = undefined })
}
