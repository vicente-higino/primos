import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { getRequestListener } from "@hono/node-server"
import { db } from "../server/db.ts"
import { signIn } from "../server/access.ts"
import { createApp } from "../server/http/app.ts"
import { manage, roleByName } from "../server/manager.ts"
import { agentsSeen, waits } from "../server/printing/agents.ts"
import { processOne } from "../server/printing/worker.ts"
import type { PrintPanel } from "../src/printing.ts"
import { isolated, manager, setup } from "./operations.ts"

// Windows PowerShell cannot load its own modules with the path that PowerShell 7 leaves to what it starts.
delete process.env.PSModulePath

test("agents enroll once, print each slip once, report failures and lose access when removed", { skip: !isolated }, async () => {
  const app = createApp({ demo: true, tls: false, checkDatabase: async () => null })
  const server = createServer(getRequestListener(app.fetch, { overrideGlobalObjects: false }))
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address !== "string")
  const origin = "http://127.0.0.1:" + address.port
  const folder = mkdtempSync(join(tmpdir(), "primos agente é "))
  let agentProcess: ReturnType<typeof spawn> | undefined
  type Headers = Record<string, string>
  const post = (path: string, headers: Headers, body: unknown) =>
    fetch(origin + "/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
  async function staff(login: string, secret: string): Promise<Headers> {
    const session = await signIn(null, login, secret, null)
    assert.ok(session && "deviceToken" in session)
    return { authorization: "Bearer " + session.deviceToken, "x-staff-session": session.token }
  }
  try {
    const boss = await staff(manager.login, await setup())
    const { secret } = await manage({ action: "add", login: "cook", roleId: await roleByName("Cozinha") }, "terminal")
    const cook = await staff("cook", secret!)
    const install = { action: "install", id: null, name: "Balcão", server: origin }
    assert.equal((await post("printers/agents", cook, install)).status, 403)
    assert.equal((await post("printers/agents", {}, install)).status, 401)
    for (const bad of ["http://a'; calc", "ftp://a", "http://a/b", "http://u:p@a", "http://$(calc)", ""])
      assert.equal((await post("printers/agents", boss, { ...install, server: bad })).status, 400, bad)
    const generate = async (id: number | null = null, startup?: string) => {
      const response = await post("printers/agents", boss, { ...install, id, startup })
      assert.equal(response.status, 200)
      const { installer } = await response.json() as { installer: string }
      assert.ok(!installer.includes("@@"))
      assert.ok(installer.includes("$startup = '" + (startup ?? "login") + "'"))
      return { installer, code: installer.match(/"code":"([\w-]{43})"/)![1] }
    }
    const panel = async () => (await (await fetch(origin + "/api/printers", { headers: boss })).json()) as PrintPanel
    const enroll = (code: string) => post("print-agent/enroll", {}, { code })

    // An expired code never enrolls. A valid one enrolls once, even with simultaneous requests.
    const first = await generate()
    assert.equal((await post("printers/agents", boss, { ...install, name: "balcão" })).status, 409)
    const { id } = (await panel()).agents[0]
    assert.deepEqual((await panel()).agents, [{ id, name: "Balcão", installed: false, online: false, queues: [] }])
    await db.printAgent.update({ where: { id }, data: { codeExpiresAt: new Date(0) } })
    assert.equal((await enroll(first.code)).status, 403)
    const { code } = await generate(id)
    assert.equal((await enroll(first.code)).status, 403)
    const attempts = await Promise.all(Array.from({ length: 5 }, () => enroll(code)))
    assert.deepEqual(attempts.map(r => r.status).sort(), [201, 403, 403, 403, 403])
    const { token } = await attempts.find(r => r.status === 201)!.json() as { token: string }
    const agent = { authorization: "Bearer " + token }
    for (const path of ["queue", "printers", "orders"])
      assert.equal((await fetch(origin + "/api/" + path, { headers: agent })).status, 401)
    assert.equal((await post("print-agent/poll", { authorization: "Bearer " + randomUUID() }, {})).status, 401)
    assert.ok(!JSON.stringify([await panel(), await db.managementEvent.findMany()]).includes(token))

    // The printer picker accepts only queues this computer reported.
    waits.poll = 100
    const call = async (path: string, body: unknown = {}) => (await post("print-agent/" + path, agent, body)).json()
    assert.deepEqual(await call("poll", { queues: [{ Name: "Térmica", DriverName: "Generic", PortName: "USB001" },
      { Name: "Microsoft Print to PDF", DriverName: "Microsoft Print To PDF", PortName: "PORTPROMPT:" }] }), { job: null })
    assert.deepEqual((await panel()).agents[0], { id, name: "Balcão", installed: true, online: true, info: { version: 1, startup: "login" },
      queues: [{ name: "Térmica", supported: true }, { name: "Microsoft Print to PDF", supported: false }] })
    const info = { version: 2, startup: "boot", spooler: false }
    for (const bad of [{ version: 0 }, { startup: "admin" }, { spooler: 0 }, { extra: "" }])
      assert.equal((await post("print-agent/poll", agent, { info: { ...info, ...bad } })).status, 400)
    await call("poll", { info })
    assert.deepEqual((await panel()).agents[0].info, info)
    const alerts = async () => (await (await fetch(origin + "/api/printers/alerts", { headers: boss })).json()) as { issues: string[] }
    assert.match((await alerts()).issues.join(), /serviço de impressão/)
    await call("poll", { info: { ...info, spooler: true } })
    assert.deepEqual((await alerts()).issues, [])
    const { id: printerId, version, ...settings } = await db.printer.findUniqueOrThrow({ where: { id: 1 } })
    const save = (target: string) => post("printers", boss, { action: "save", id: printerId, version, settings: { ...settings, target } })
    for (const target of ["agent:" + id + ":Outra", "agent:999:Térmica", "agent:" + id + ":Microsoft Print to PDF", "agent:0:Térmica"])
      assert.equal((await save(target)).status, 400, target)
    const target = "agent:" + id + ":Térmica"
    assert.equal((await save(target)).status, 200)

    const slip = (to = target) => db.printJob.create({ data: { printerId, kind: "test", target: to, event: randomUUID(), label: "Teste", content: "Feijão" } })
    const status = async (job: { id: number }) => (await db.printJob.findUniqueOrThrow({ where: { id: job.id } })).status
    waits.poll = 5000
    waits.take = 600

    // The offer carries no slip, and only one take gets it.
    const printed = await slip()
    const waiting = call("poll")
    await new Promise(resolve => setTimeout(resolve, 200))
    const working = processOne()
    const { job } = await waiting
    assert.match(job, /^[0-9a-f-]{36}$/)
    const takes = await Promise.all([call("jobs/" + job + "/take"), call("jobs/" + job + "/take")])
    assert.deepEqual(takes.filter(t => t.payload).map(t => JSON.parse(t.payload)), [{ queue: "Térmica", slips: ["Feijão"], styles: ["n"], large: false }])
    assert.equal(await status(printed), "sending")
    assert.deepEqual(await call("jobs/" + job + "/result", { result: "sent" }), { ok: true })
    await working
    assert.equal(await status(printed), "sent")
    assert.deepEqual(await call("jobs/" + job + "/result", { result: "sent" }), { ok: false })

    // Nobody took the slip: safe to retry. Taken without an answer: a person checks the paper.
    const ignored = await slip()
    const offered = call("poll")
    await processOne()
    const { job: lost } = await offered
    assert.equal(await status(ignored), "retry")
    assert.deepEqual(await call("jobs/" + lost + "/take"), { payload: null })
    waits.print = 300
    await db.printJob.update({ where: { id: ignored.id }, data: { availableAt: new Date() } })
    const again = processOne()
    const { job: silent } = await call("poll")
    assert.ok((await call("jobs/" + silent + "/take")).payload)
    await again
    assert.equal(await status(ignored), "uncertain")
    waits.print = 45_000
    waits.take = 8000

    // The real installer and agent, when Windows PowerShell is available. Only the last step, the print, is replaced.
    if (process.platform === "win32") {
      const { installer } = await generate(id)
      const setupFile = join(folder, "Primos & Impressora.cmd")
      writeFileSync(setupFile, installer)
      const env = { ...process.env, PRIMOS_AGENT_DIR: folder }
      const installing = spawn(process.env.ComSpec!, ["/d", "/s", "/c", `""${setupFile}""`],
        { env, windowsHide: true, windowsVerbatimArguments: true })
      let output = ""
      installing.stdout.on("data", chunk => { output += chunk })
      installing.stderr.on("data", chunk => { output += chunk })
      await once(installing, "close")
      assert.match(output, /Pronto\./, output)
      assert.equal((await post("print-agent/poll", agent, {})).status, 401, "reinstalling replaces the old credential")
      const config = readFileSync(join(folder, "config.json"), "utf8")
      const row = await db.printAgent.findUniqueOrThrow({ where: { id } })
      assert.ok(row.tokenHash && !config.includes(row.tokenHash) && /"token":\s+"[0-9a-f]{200,}"/i.test(config))
      copyFileSync(join(folder, "imprimir.ps1"), join(folder, "real.ps1"))
      writeFileSync(join(folder, "imprimir.ps1"), "\ufeff[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)\r\n"
        + "[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'saida.json'), [Console]::In.ReadToEnd())\r\nexit 0\r\n")
      agentProcess = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "RemoteSigned", "-File", join(folder, "agente.ps1")],
        { windowsHide: true, stdio: "ignore" })
      for (let i = 0; i < 100 && !(await panel()).agents[0].online; i++) await new Promise(resolve => setTimeout(resolve, 200))
      assert.equal((await panel()).agents[0].online, true)
      assert.equal((await panel()).agents[0].info?.startup, "login")
      assert.equal((await panel()).agents[0].info?.version, 2)
      const real = await slip()
      await processOne()
      assert.equal(await status(real), "sent")
      assert.deepEqual(JSON.parse(readFileSync(join(folder, "saida.json"), "utf8")), { queue: "Térmica", slips: ["Feijão"], styles: ["n"], large: false })
      // The server goes away and returns, as after an update or a power cut. The agent finds it again by itself.
      const { port } = address
      server.closeAllConnections()
      await new Promise(done => server.close(done))
      const meanwhile = await slip()
      waits.take = 500
      await processOne()
      waits.take = 8000
      assert.equal(await status(meanwhile), "retry", "nobody took it, so it may be sent again")
      rmSync(join(folder, "saida.json"))
      server.listen(port, "127.0.0.1")
      await once(server, "listening")
      await db.printJob.update({ where: { id: meanwhile.id }, data: { availableAt: new Date() } })
      const seen = agentsSeen().get(id)!
      for (let i = 0; i < 100 && agentsSeen().get(id) === seen; i++) await new Promise(resolve => setTimeout(resolve, 200))
      await processOne()
      assert.equal(await status(meanwhile), "sent")
      assert.ok(readFileSync(join(folder, "saida.json"), "utf8").includes("Feijão"))

      // That computer loses power with the slip in its hands. A person checks the paper, and the restarted agent prints nothing.
      writeFileSync(join(folder, "imprimir.ps1"), "\ufeff[IO.File]::AppendAllText((Join-Path $PSScriptRoot 'vezes.txt'), 'x')\r\nStart-Sleep 60\r\n")
      const start = () => spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "RemoteSigned", "-File", join(folder, "agente.ps1")], { windowsHide: true, stdio: "ignore" })
      const times = () => existsSync(join(folder, "vezes.txt")) ? readFileSync(join(folder, "vezes.txt"), "utf8") : ""
      const held = await slip()
      waits.print = 8000
      const working = processOne()
      for (let i = 0; i < 100 && !times(); i++) await new Promise(resolve => setTimeout(resolve, 100))
      spawnSync("taskkill.exe", ["/PID", String(agentProcess.pid), "/T", "/F"], { stdio: "ignore" })
      const cut = agentsSeen().get(id)!
      agentProcess = start()
      await working
      waits.print = 45_000
      assert.equal(await status(held), "uncertain")
      for (let i = 0; i < 100 && agentsSeen().get(id) === cut; i++) await new Promise(resolve => setTimeout(resolve, 200))
      assert.equal(await processOne(), false, "an uncertain slip is never sent again by itself")
      assert.equal(times(), "x")
      // A script that breaks before printing is safe to send again. After it starts printing, a person checks the paper.
      for (const [lines, expected] of [["throw 'x'", "retry"], ["exit 4", "retry"], ["[Console]::Out.WriteLine('printing')\r\nthrow 'x'", "uncertain"]]) {
        writeFileSync(join(folder, "imprimir.ps1"), "\ufeff" + lines + "\r\n")
        const broken = await slip()
        await processOne()
        assert.equal(await status(broken), expected, lines)
        await db.printJob.update({ where: { id: broken.id }, data: { status: "dismissed" } })
      }
      // The real print script refuses a queue this Windows does not have, before anything is spooled.
      copyFileSync(join(folder, "real.ps1"), join(folder, "imprimir.ps1"))
      const missing = await slip()
      await processOne()
      const refused = await db.printJob.findUniqueOrThrow({ where: { id: missing.id } })
      assert.equal(refused.status, "retry")
      assert.match(refused.note, /incompatível no outro computador/)
      await db.printJob.update({ where: { id: missing.id }, data: { status: "dismissed" } })
      assert.ok(!readFileSync(join(folder, "agente.log"), "utf8").includes("Feij"))

      // Exercise machine protection and the boot agent with no changes to Windows startup or physical printers.
      agentProcess.kill()
      await once(agentProcess, "close")
      const boot = join(folder, "boot")
      env.PRIMOS_AGENT_DIR = boot
      writeFileSync(setupFile, (await generate(id, "boot")).installer)
      const installed = spawn(process.env.ComSpec!, ["/d", "/s", "/c", `""${setupFile}""`],
        { env, windowsHide: true, windowsVerbatimArguments: true })
      let bootOutput = ""
      installed.stdout.on("data", chunk => { bootOutput += chunk })
      installed.stderr.on("data", chunk => { bootOutput += chunk })
      await once(installed, "close")
      assert.match(bootOutput, /Pronto\./, bootOutput)
      const protectedConfig = JSON.parse(readFileSync(join(boot, "config.json"), "utf8").replace(/^\ufeff/, ""))
      assert.ok(protectedConfig.startup === "boot" && protectedConfig.token.length > 100)
      writeFileSync(join(boot, "imprimir.ps1"), "exit 0\r\n")
      agentProcess = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "RemoteSigned", "-File", join(boot, "agente.ps1")],
        { env, windowsHide: true, stdio: "ignore" })
      for (let i = 0; i < 100 && !(await panel()).agents[0].online; i++) await new Promise(resolve => setTimeout(resolve, 200))
      assert.equal((await panel()).agents[0].info?.startup, "boot")
      const beforeLogin = await slip()
      await processOne()
      assert.equal(await status(beforeLogin), "sent")
    }

    // Removal cuts access at once. Its printer reports a confirmed failure and can still be paused.
    assert.equal((await post("printers/agents", cook, { action: "remove", id })).status, 403)
    assert.equal((await post("printers/agents", boss, { action: "remove", id })).status, 200)
    assert.equal((await post("printers/agents", boss, { action: "remove", id })).status, 409)
    assert.equal((await post("print-agent/poll", agent, {})).status, 401)
    const orphan = await slip()
    await processOne()
    assert.equal(await status(orphan), "retry")
    const current = await db.printer.findUniqueOrThrow({ where: { id: 1 } })
    assert.equal((await post("printers", boss, { action: "save", id: 1, version: current.version, settings: { ...settings, target, enabled: false } })).status, 200)
    const actions = (await db.managementEvent.findMany()).map(e => e.action)
    for (const action of ["Instalador de impressão gerado", "Computador de impressão conectado", "Computador de impressão removido"])
      assert.ok(actions.includes(action), action)
  } finally {
    agentProcess?.kill()
    server.closeAllConnections()
    server.close()
    await db.$disconnect()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
