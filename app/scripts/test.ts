// Runs the tests, several at a time, each on its own fresh database in a PostgreSQL of its own that is erased at the end.
//   npm test                    everything, as before a release
//   npm test -- changed         only what the changes since master need, including work not committed yet
//   npm test -- payments roles  suites whose name matches
// Add --low to keep the computer usable meanwhile: one part at a time, at low priority. It takes much longer.
// Add --list to see the choice without running it. Logs and times stay in node_modules/.tmp/tests.
import { execFileSync, spawn, type ChildProcess } from "node:child_process"
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type AddressInfo } from "node:net"
import { availableParallelism, constants, freemem, setPriority, tmpdir } from "node:os"
import { join } from "node:path"
import { appDirectory as app } from "../server/paths.ts"
import { affected, alone, packaged, separate, share, suites, type Suite } from "./testPlan.ts"

const words = process.argv.slice(2).filter(word => !word.startsWith("--")), listOnly = process.argv.includes("--list"), low = process.argv.includes("--low")
const unknown = process.argv.slice(2).filter(word => word.startsWith("--") && !["--list", "--low"].includes(word))
if (unknown.length) throw new Error("Unknown option: " + unknown.join(", "))
// Windows passes this on to the programs started from here, the database and browsers included.
if (low) setPriority(constants.priority.PRIORITY_BELOW_NORMAL)
const number = (name: string, usual: number) => Number(process.env[name] ?? usual)
/**
 * What runs at once. Browser parts, with a server and a browser each, need about 1 GB; programs are browser scripts and
 * the tests of the Windows package. Each kind has its own lanes, so the heavy ones are not left for the end.
 */
const lanes = low ? { browser: 1, program: 1, light: 1 } : { browser: number("PRIMOS_TEST_BROWSERS", 3), program: number("PRIMOS_TEST_PROGRAMS", 2), light: number("PRIMOS_TEST_LIGHT", Math.max(1, Math.min(5, Math.floor(availableParallelism() / 4)))) }
/** With less memory than this free, in MB, a lane waits before it starts another part. */
const spare = number("PRIMOS_TEST_SPARE_MB", 500)
/** With --low a single part runs at once, whatever its lane. */
const most = low ? 1 : Infinity

const everything = suites(app), names = everything.map(suite => suite.name)
let wanted: string[]
if (words[0] === "changed") {
  const git = (...args: string[]) => execFileSync("git", ["-c", "core.quotePath=false", ...args], { cwd: join(app, ".."), encoding: "utf8" }).split("\n").filter(Boolean)
  const [start] = git("merge-base", "HEAD", "master")
  const files = [...new Set([...git("diff", "--name-only", "--no-renames", start), ...git("ls-files", "--others", "--exclude-standard")])]
  const needed = affected(files, names)
  console.log(`${files.length} changed files need ${needed === "all" ? "everything" : needed.length + " of " + names.length + " suites"}.`)
  wanted = needed === "all" ? names : needed
} else {
  const asked = words.map(word => new RegExp("^(?:" + word + ")$"))
  wanted = words.length ? names.filter(name => asked.some(word => word.test(name) || word.test(name.replace(/^\w+:/, "")))) : names
  if (!wanted.length) throw new Error("No suite has this name. See npm test -- --list")
}
const chosen = everything.filter(suite => wanted.includes(suite.name))
if (listOnly || !chosen.length) {
  console.log(chosen.map(suite => suite.name).join("\n") || "Nothing to run.")
  process.exit()
}

const began = Date.now(), out = join(app, "node_modules", ".tmp", "tests"), root = mkdtempSync(join(tmpdir(), "primos testes "))
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const running = new Set<ChildProcess>()
const quiet = { stdio: "ignore", windowsHide: true } as const
const endTree = (child: ChildProcess) => { try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], quiet) } catch { /* Already gone. */ } }
const cluster = join(root, "pg")
function cleanUp() {
  for (const child of running) endTree(child)
  try { execFileSync("pg_ctl", ["-D", cluster, "-m", "immediate", "-w", "stop"], quiet) } catch { /* Not started. */ }
  try { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }) } catch { console.warn("Left behind: " + root) }
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { cleanUp(); process.exit(130) })

const given = new Set<number>()
const isFree = (port: number) => new Promise<boolean>(done => {
  const probe = createServer().once("error", () => done(false)).listen(port, "127.0.0.1", () => probe.close(() => done(true)))
})
/** The first free port from here, never given twice. The offsets are other ports the same test derives from it. */
async function port(from: number, offsets: number[] = []) {
  for (let each = from; ; each++) {
    const all = [each, ...offsets.map(offset => each + offset)]
    if (all.some(one => given.has(one)) || !(await Promise.all(all.map(isFree))).every(Boolean)) continue
    for (const one of all) given.add(one)
    return each
  }
}
const databasePort = await new Promise<number>(done => {
  const probe = createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address() as AddressInfo; probe.close(() => done(port)) })
})
const url = (name: string) => `postgresql://postgres@127.0.0.1:${databasePort}/${name}`
const base: NodeJS.ProcessEnv = { ...process.env, PRIMOS_TEST: "1", CHECKPOINT_DISABLE: "1", API_TLS_CERT_PATH: "", API_TLS_KEY_PATH: "", PRIMOS_SHIFT: "" }

type Task = { name: string; seconds: number; lane: keyof typeof lanes; args: string[]; env?: NodeJS.ProcessEnv; database?: boolean; after?: "package"; /** Runs by itself after the others. */ alone?: boolean }
type Result = { name: string; ok: boolean; seconds: number; again?: boolean }
let copies = 0
async function run(task: Task, label = task.name): Promise<Result> {
  const file = label.replace(/\W+/g, "_"), home = join(root, "homes", file), start = Date.now()
  const env: NodeJS.ProcessEnv = { ...base, ...task.env, PRIMOS_HOME: home, API_PORT: String(await port(36100)) }
  mkdirSync(home, { recursive: true })
  if (task.database !== false) {
    const name = `verify_${++copies}`
    await command("psql", ["-X", "-q", "-d", url("postgres"), "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE ${name} TEMPLATE verify_template`])
    env.DATABASE_URL = url(name)
  }
  const code = await command(process.execPath, task.args, env, file, 15 * 60_000).then(() => 0, () => 1)
  return { name: label, ok: code === 0, seconds: Math.round((Date.now() - start) / 1000) }
}
function command(program: string, args: string[], env = base, log = "prepare", limit = 5 * 60_000) {
  return new Promise<void>((done, fail) => {
    const file = createWriteStream(join(out, log + ".log"), { flags: "a" })
    const child = spawn(program, args, { cwd: app, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
    running.add(child)
    child.stdout.pipe(file, { end: false })
    child.stderr.pipe(file, { end: false })
    const timer = setTimeout(() => { file.write("\nStopped: it took too long.\n"); endTree(child) }, limit)
    child.once("error", fail)
    child.once("close", code => {
      clearTimeout(timer)
      running.delete(child)
      file.end()
      if (code === 0) done()
      else fail(new Error(`${program} ${args.join(" ")} ended with ${code}. See ${join(out, log + ".log")}`))
    })
  })
}

const playwright = (config: string, project: string | null, files: string[], ...more: string[]) =>
  ["node_modules/@playwright/test/cli.js", "test", "--config", config, "--trace", "off", "--reporter", "list", ...(project ? ["--project=" + project] : []), ...more, ...files]
async function tasks() {
  const list: Task[] = [], prefixed = (prefix: string) => chosen.filter(suite => suite.name.startsWith(prefix))
  const total = (part: Suite[]) => part.reduce((sum, suite) => sum + suite.seconds, 12)
  for (const project of ["desktop", "phone"]) {
    // Each part has a server, a database and a browser, so more parts cost memory.
    const live = async (name: string, part: Suite[]): Promise<Task> => ({ name, seconds: total(part), lane: "browser", env: { PRIMOS_LIVE_PORT: String(await port(5310)), PRIMOS_LIVE_BUILT: "1" },
      args: playwright("playwright.live.config.ts", project, part.map(suite => `tests/live/${suite.name.slice(5)}.spec.ts`)) })
    const own = prefixed("live:").filter(suite => alone.includes(suite.name))
    for (const [i, part] of share(prefixed("live:").filter(suite => !own.includes(suite)), 4).entries()) list.push(await live(`live ${project} ${i + 1}`, part))
    for (const suite of own) list.push({ ...await live(`${suite.name} ${project}`, [suite]), alone: true })
    const store = prefixed("store:")
    if (store.length) list.push({ name: "store " + project, seconds: total(store), lane: "browser", env: { PRIMOS_STORE_UNLIMITED: "1", PRIMOS_STORE_TEST_PORT: String(await port(5480, [30_000, 20_000, 25_000])) },
      args: playwright("playwright.store.config.ts", project, store.map(suite => `tests/store/${suite.name.slice(6)}.spec.ts`)) })
  }
  for (const { name, seconds } of chosen) {
    const test = `tests/${name}.integration.ts`
    if (/^(live|store):/.test(name)) continue
    if (name === "unit") list.push({ name, seconds, lane: "light", database: false, args: ["--test", ...readdirSync(join(app, "tests")).filter(file => file.endsWith(".test.ts")).map(file => "tests/" + file)] })
    else if (name === "fixtures") list.push({ name, seconds, lane: "browser", database: false, args: playwright("playwright.config.ts", null, [], low ? "--workers=1" : "--workers=4") })
    else if (name === "shift") list.push({ name, seconds, lane: "browser", env: { PRIMOS_SHIFT: "1", PRIMOS_LIVE_PORT: String(await port(5310)), PRIMOS_LIVE_BUILT: "1" }, args: playwright("playwright.live.config.ts", "desktop", []) })
    else if (name.startsWith("script:")) list.push({ name, seconds, lane: "program", args: [`tests/${name.slice(7)}.browser.ts`] })
    else if (packaged.includes(name)) list.push({ name, seconds, lane: "program", database: false, after: "package", args: ["--test", test] })
    else if (separate.includes(name)) {
      // Counted from the source, and the run fails below if a scenario matched nothing.
      const scenarios = [...readFileSync(join(app, test), "utf8").matchAll(/^test\("([^"]+)"/gm)].map(found => found[1])
      if (!scenarios.length) throw new Error("No scenarios found in " + test)
      for (const [i, scenario] of scenarios.entries())
        list.push({ name: `${name} ${i + 1}`, seconds: 5, lane: "light", args: ["--test", "--test-name-pattern", "^" + scenario.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", test] })
    } else list.push({ name, seconds, lane: "light", alone: alone.includes(name), args: ["--test", test] })
  }
  return list.sort((a, b) => b.seconds - a.seconds)
}

const results: Result[] = []
let failed = false
function report(result: Result) {
  results.push(result)
  console.log(`${result.ok ? "ok  " : "FAIL"} ${result.name} ${result.seconds}s`)
}
try {
  const all = await tasks(), list = all.filter(task => !task.alone), last = all.filter(task => task.alone)
  const needsPackage = list.some(task => task.after)
  console.log(`${list.length + last.length} parts, ${Math.min(most, Object.values(lanes).reduce((sum, count) => sum + count))} at a time, ${Math.round(freemem() / 1e9)} GB of memory free`)
  const steps: (() => Promise<void>)[] = [
    async () => {
      await command("initdb", ["-D", cluster, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--locale=C"])
      // Not piped: PostgreSQL would keep the pipe open.
      execFileSync("pg_ctl", ["-D", cluster, "-o", `-p ${databasePort} -c listen_addresses=127.0.0.1 -c max_connections=400 -c fsync=off -c full_page_writes=off -c synchronous_commit=off`, "-l", join(out, "postgres.log"), "-w", "start"], quiet)
      await command("psql", ["-X", "-q", "-d", url("postgres"), "-c", "CREATE DATABASE verify_template"])
      await command(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { ...base, DATABASE_URL: url("verify_template") })
    },
    ...(["tsconfig.app.json", "tsconfig.server.json", "tsconfig.node.json"].map(config => () => command(process.execPath, ["node_modules/typescript/bin/tsc", "-p", config], base, config))),
    () => command(process.execPath, ["node_modules/oxlint/bin/oxlint"], base, "lint"),
    () => command(process.execPath, ["node_modules/vite/bin/vite.js", "build"], base, "build"),
    () => command(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--config", "vite.store.config.ts"], base, "build-store"),
  ]
  if (low) for (const step of steps) await step()
  else await Promise.all(steps.map(step => step()))
  console.log(`Prepared in ${Math.round((Date.now() - began) / 1000)}s`)

  const used = { browser: 0, program: 0, light: 0 }
  let open = 0, started = 0, packageReady = !needsPackage
  if (needsPackage) list.unshift({ name: "build package", seconds: 60, lane: "program", database: false, args: ["scripts/package.ts"] })
  await new Promise<void>((done, fail) => {
    const tick = () => {
      if (!list.length && !open) { clearInterval(timer); return done() }
      if (open >= most || open && (Date.now() - started < 500 || freemem() / 1e6 < spare)) return
      const at = list.findIndex(task => used[task.lane] < lanes[task.lane] && (!task.after || packageReady))
      if (at < 0) return
      const [task] = list.splice(at, 1)
      used[task.lane]++; open++; started = Date.now()
      run(task).then(result => {
        used[task.lane]--; open--
        report(result)
        if (task.name === "build package") {
          if (result.ok) packageReady = true
          else for (let i = list.length; i--;) if (list[i].after) report({ name: list.splice(i, 1)[0].name, ok: false, seconds: 0 })
        }
      }).catch(error => { clearInterval(timer); fail(error) })
    }
    const timer = setInterval(tick, 200)
  })
  for (const task of last) report(await run(task))

  // A second try alone tells a defect from a test that suffers when others run beside it. It never hides the first result.
  const everyTask = new Map((await tasks()).map(task => [task.name, task]))
  for (const result of results.filter(each => !each.ok)) {
    const task = everyTask.get(result.name)
    const retried = task && !(task.after && !packageReady) ? await run(task, result.name + " again") : undefined
    if (retried?.ok) result.again = true
    else failed = true
  }
} catch (error) {
  failed = true
  console.error(error instanceof Error ? error.message : error)
} finally { cleanUp() }

const seconds = Math.round((Date.now() - began) / 1000), unsteady = results.filter(result => result.again)
// A suite whose tests were all skipped would look like a pass.
const skipped = results.filter(({ name, ok }) => {
  const log = join(out, name.replace(/\W+/g, "_") + ".log"), text = ok && existsSync(log) ? readFileSync(log, "utf8") : ""
  return /^\S* ?pass 0$/m.test(text) || (/^\S* ?skipped [1-9]/m.test(text) && !/^\S* ?pass [1-9]/m.test(text)) || /^\s+0 passed/m.test(text)
})
if (skipped.length) { failed = true; console.log("Ran nothing: " + skipped.map(result => result.name).join(", ")) }
for (const result of results.filter(each => !each.ok && !each.again)) console.log("Failed twice: " + result.name)
if (unsteady.length) console.log("UNSTEADY, failed and then passed alone. Read the first log and fix the cause: " + unsteady.map(result => result.name).join(", "))
writeFileSync(join(out, "results.json"), JSON.stringify({ at: new Date(began).toISOString(), seconds, lanes, results }, null, 2))
console.log(`${failed ? "FAILED" : "Passed"} in ${Math.floor(seconds / 60)} min ${seconds % 60} s. Logs: ${out}`)
process.exitCode = failed ? 1 : 0
