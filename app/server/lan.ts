import { execFile } from "node:child_process"
import { join } from "node:path"
import { promisify } from "node:util"
import { z } from "zod"
import { privateIPv4 } from "../src/printing.ts"

/** One address of this computer. router: this adapter has a way out. Lower metric: preferred by Windows. */
export const wayShape = z.object({ name: z.string(), address: z.string(), physical: z.boolean(), router: z.boolean(), metric: z.number() })
export type Way = z.infer<typeof wayShape>

/**
 * Private addresses of this computer, the most likely one for the restaurant network first. VPNs, WSL and similar programs
 * add addresses of their own, and a VPN even takes over the route to the internet, so a real network card comes first.
 */
export function sortWays(ways: Way[]) {
  const rank = ({ physical, router }: Way) => router && physical ? 0 : router ? 1 : physical ? 2 : 3
  return ways.filter(way => privateIPv4(way.address)).sort((a, b) => rank(a) - rank(b) || a.metric - b.metric)
}

const script = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$cards = @(Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | ForEach-Object ifIndex)
$routes = @{}
Get-NetRoute -DestinationPrefix '0.0.0.0/0' -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object NextHop -ne '0.0.0.0' | ForEach-Object {
  $routes[[int]$_.ifIndex] = [int]$_.RouteMetric + [int]$_.InterfaceMetric }
$ways = @(Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred | ForEach-Object {
  $index = [int]$_.InterfaceIndex
  @{ name = [string]$_.InterfaceAlias; address = $_.IPAddress; physical = $cards -contains $index; router = $routes.ContainsKey($index); metric = [int]$routes[$index] }
})
ConvertTo-Json -InputObject $ways -Compress`

/** Empty when this computer has no network, or Windows does not answer. */
export async function lanWays() {
  try {
    const { stdout } = await promisify(execFile)(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 20_000, encoding: "utf8" })
    return sortWays(z.array(wayShape).parse(JSON.parse(stdout)))
  } catch (error) {
    console.error("Network address:", error instanceof Error ? error.message.slice(0, 200) : error)
    return []
  }
}
