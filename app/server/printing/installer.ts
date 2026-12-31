import { readFileSync } from "node:fs"
import { agentVersion, type AgentInfo } from "../../src/printing.ts"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n").trimEnd()

/** One .cmd file for the other computer. The caller validates server and code: both land inside a script. */
export function installer(server: string, code: string, startup: AgentInfo["startup"] = "login") {
  const agent = read("../../agent/agente.ps1").replace("@@VERSION@@", String(agentVersion))
  const printer = read("./windows.ps1")
  // Either would end the script's literal block early.
  if (/^'@/m.test(agent + "\n" + printer)) throw new Error("Agent scripts cannot contain a here-string terminator")
  return read("../../agent/instalar.cmd")
    .replace("@@STARTUP@@", startup)
    .replace("@@SERVER@@", () => server).replace("@@CODE@@", () => code)
    .replace("@@AGENT@@", () => agent).replace("@@PRINTER@@", () => printer)
    .replaceAll("\n", "\r\n") + "\r\n"
}
