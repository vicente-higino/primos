// Prepares the administrator rehearsals from the built package (npm run package). Needs Inno Setup 6, not an administrator.
// Usage: node tests/updates-prepare.ts [port]. Makes PrimosTeste setups signed with a key made for this run, serves them, and
// prints the command that runs both in an administrator window. Keep it open until they finish; Ctrl+C removes the files.
import { execFile } from "node:child_process"
import { generateKeyPairSync } from "node:crypto"
import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { promisify } from "node:util"
import { packFiles } from "../scripts/pack.ts"
import { appDirectory, version } from "../server/paths.ts"

const run = promisify(execFile)
const port = Number(process.argv[2] ?? 8199)
const source = join(appDirectory, "data", "package", version), target = join(appDirectory, "data", "updates-test"), www = join(target, "www")
if (!existsSync(join(source, "manifest.json"))) throw new Error("Rode npm run package antes.")
const compiler = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, join(process.env.LOCALAPPDATA ?? "", "Programs")]
  .map(place => join(place ?? "", "Inno Setup 6", "ISCC.exe")).find(existsSync)
if (!compiler) throw new Error("Instale o Inno Setup 6.")

rmSync(target, { recursive: true, force: true })
mkdirSync(www, { recursive: true })
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
const { n, e } = publicKey.export({ format: "jwk" })
const base64 = (part = "") => Buffer.from(part, "base64url").toString("base64")
const keyFile = join(target, "release-key.xml")
writeFileSync(keyFile, `<RSAKeyValue><Modulus>${base64(n)}</Modulus><Exponent>${base64(e)}</Exponent></RSAKeyValue>\n`)

// 0.3.0 is the start, 0.3.1 a good update with a migration, 0.3.2 one with a migration and a server that cannot start.
await Promise.all(["0.3.0", "0.3.1", "0.3.2"].map(async each => {
  const folder = join(target, "package", each), app = join(folder, "app")
  mkdirSync(app, { recursive: true })
  // Links instead of copies: the setup reads through them.
  const place = (from: string, to: string, own: string[]) => {
    for (const item of readdirSync(from, { withFileTypes: true }))
      if (own.includes(item.name)) continue
      else if (item.isDirectory()) symlinkSync(join(from, item.name), join(to, item.name), "junction")
      else cpSync(join(from, item.name), join(to, item.name))
  }
  place(source, folder, ["app", "release-key.xml"])
  place(join(source, "app"), app, ["server", "prisma"])
  for (const own of ["server", "prisma"]) cpSync(join(source, "app", own), join(app, own), { recursive: true })
  cpSync(keyFile, join(folder, "release-key.xml"))
  writeFileSync(join(app, "package.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(app, "package.json"), "utf8")), version: each }))
  for (const later of ["0.3.1", "0.3.2"].filter(later => later <= each)) {
    const migration = join(app, "prisma", "migrations", "2999123100" + later.replaceAll(".", "") + "_probe")
    mkdirSync(migration)
    writeFileSync(join(migration, "migration.sql"), `CREATE TABLE "Probe${later.replaceAll(".", "")}" (id int);`)
  }
  if (each === "0.3.2") writeFileSync(join(app, "server", "service.ts"), "process.exit(1)")
  const output = join(target, each)
  mkdirSync(output)
  await packFiles(folder, join(output, "PrimosTeste-Files-" + each), 1)
  await run(compiler, ["/Q", "/DName=PrimosTeste", "/DPack=none", "/DVersion=" + each, "/DSource=" + folder, "/O" + output, join(appDirectory, "installer", "primos.iss")])
  await run(process.execPath, [join(appDirectory, "scripts", "release.ts"), join(output, `PrimosTeste-Setup-${each}.exe`)],
    { env: { ...process.env, RELEASE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }) as string, PRIMOS_RELEASE_KEY: keyFile } })
  console.log("Pronto: " + each)
}))

createServer((request, response) => {
  const name = (request.url ?? "").slice(1)
  if (!readdirSync(www).includes(name)) return void response.writeHead(404).end()
  const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? "")
  if (range) response.writeHead(206)
  createReadStream(join(www, name), range ? { start: Number(range[1]), end: Number(range[2]) } : {}).on("error", () => response.destroy()).pipe(response)
}).listen(port, "127.0.0.1", () => {
  const tests = join(appDirectory, "tests"), setup = (each: string) => join(target, each, `PrimosTeste-Setup-${each}.exe`)
  const both = join(target, "testar.ps1")
  // With a byte order mark, or Windows PowerShell 5.1 misreads accents in a path.
  writeFileSync(both, `\uFEFF& "${join(tests, "installer.ps1")}" "${setup("0.3.0")}" "${setup("0.3.1")}" "${join(target, "installer.txt")}"\r\n`
    + `& "${join(tests, "updates.ps1")}" "${target}" "${join(target, "package", "0.3.0")}" ${port} "${join(target, "updates.txt")}"\r\n`)
  console.log(`\nEm um PowerShell de administrador:\n\npowershell -ExecutionPolicy Bypass -File "${both}"\n\nOs resultados, installer.txt e updates.txt em ${target}, terminam em PASS. Ctrl+C aqui apaga os arquivos.`)
})
process.once("SIGINT", () => { rmSync(target, { recursive: true, force: true }); process.exit() })
