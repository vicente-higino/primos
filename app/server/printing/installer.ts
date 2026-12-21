import { readFileSync } from "node:fs"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n").trimEnd()

/** One .cmd file for the other computer. The caller validates server and code: both land inside a script. */
export function installer(server: string, code: string) {
  const agent = read("../../agent/agente.ps1")
  const printer = read("./windows.ps1")
  // Either would end the script's literal block early.
  if (/^'@/m.test(agent + "\n" + printer)) throw new Error("Agent scripts cannot contain a here-string terminator")
  return read("../../agent/instalar.cmd")
    .replace("@@SERVER@@", () => server).replace("@@CODE@@", () => code)
    .replace("@@AGENT@@", () => agent).replace("@@PRINTER@@", () => printer)
    .replaceAll("\n", "\r\n") + "\r\n"
}
