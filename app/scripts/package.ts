// Builds the self-contained Windows folder in data/package/<version>. Usage: npm run package
// With --installer (npm run installer) it also builds data/package/Primos-Setup-<version>.exe with Inno Setup 6, and
// Primos-Files-<version>.bin and .idx, from which installed copies download only what changed.
// It carries this computer's Node.js and the PostgreSQL 17 found on PATH, so the restaurant PC needs neither.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { appDirectory, version } from "../server/paths.ts"
import { packFiles } from "./pack.ts"

const run = (program: string, args: string[], cwd = appDirectory) => execFileSync(program, args, { cwd, encoding: "utf8", windowsHide: true }).trim()
const postgres = run("pg_config", ["--bindir"]).replace(/[\\/]bin$/i, "")
const postgresVersion = run("pg_config", ["--version"])
if (!/^PostgreSQL 17\./.test(postgresVersion)) throw new Error("O pacote usa PostgreSQL 17. Encontrado: " + postgresVersion)

const windows = process.env.SystemRoot ?? "C:\\Windows"
const target = join(appDirectory, "data", "package", version)
const app = join(target, "app")
rmSync(target, { recursive: true, force: true })
mkdirSync(app, { recursive: true })

// Only files known to Git, so local credentials and test output cannot slip in.
const files = run("git", ["ls-files", "--", "server", "src", "shared", "agent", "prisma", "prisma.config.ts", "scripts/db-backup.ts"])
  .split("\n").filter(file => !/\.(tsx|css|md)$/.test(file))
for (const file of files) cpSync(join(appDirectory, file), join(app, file))
for (const folder of ["dist", "dist-store", "generated"]) cpSync(join(appDirectory, folder), join(app, folder), { recursive: true })
const maps = join(appDirectory, "data", "maps")
if (existsSync(maps)) cpSync(maps, join(app, "data", "maps"), { recursive: true })
else console.warn("Sem data/maps: o pacote não terá mapa local. Veja scripts/maps.ps1.")

// The browser libraries are already inside dist. Install what the server imports, at the locked versions.
const source = JSON.parse(readFileSync(join(appDirectory, "package.json"), "utf8"))
const needed = ["@hono/node-server", "@prisma/adapter-pg", "@prisma/client", "@simplewebauthn/server", "acme-client", "dotenv", "fflate", "hono", "pg", "qr", "read-excel-file", "write-excel-file", "zod"]
const dependencies = Object.fromEntries(needed.map(name => [name, source.dependencies[name]]))
dependencies.prisma = source.devDependencies.prisma
writeFileSync(join(app, "package.json"), JSON.stringify({ name: "primos", private: true, version, type: "module", overrides: source.overrides, dependencies }, null, 2))
cpSync(join(appDirectory, "package-lock.json"), join(app, "package-lock.json"))
const npm = join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js")
run(process.execPath, [npm, "install", "--omit=dev", "--no-audit", "--no-fund"], app)

// Cloudflare's tunnel program for couriers outside the restaurant (Apache-2.0). Raise the version and both sums together.
const tunnelVersion = "2026.12.2"
async function pinned(url: string, sha256: string, file: string) {
  const cache = join(appDirectory, "data", "cache")
  const saved = join(cache, sha256)
  const sum = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex")
  if (!existsSync(saved) || sum(readFileSync(saved)) !== sha256) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(url + " " + response.status)
    const bytes = Buffer.from(await response.arrayBuffer())
    if (sum(bytes) !== sha256) throw new Error("O arquivo baixado não confere: " + url)
    mkdirSync(cache, { recursive: true })
    writeFileSync(saved, bytes)
  }
  mkdirSync(dirname(file), { recursive: true })
  cpSync(saved, file)
}
await pinned(`https://github.com/cloudflare/cloudflared/releases/download/${tunnelVersion}/cloudflared-windows-amd64.exe`,
  "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264", join(target, "tunnel", "primos-tunnel.exe"))
await pinned(`https://raw.githubusercontent.com/cloudflare/cloudflared/${tunnelVersion}/LICENSE`,
  "58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd", join(target, "tunnel", "LICENSE.txt"))

mkdirSync(join(target, "node"))
cpSync(process.execPath, join(target, "node", "node.exe"))
const pgsql = join(target, "pgsql")
const tools = ["initdb", "pg_ctl", "postgres", "pg_dump", "pg_restore", "psql"].map(name => name + ".exe")
mkdirSync(join(pgsql, "bin"), { recursive: true })
for (const name of readdirSync(join(postgres, "bin")))
  if (tools.includes(name) || (name.endsWith(".dll") && !/^(wx|testplug)/.test(name))) cpSync(join(postgres, "bin", name), join(pgsql, "bin", name))
for (const name of readdirSync(join(postgres, "lib")))
  if (name.endsWith(".dll")) cpSync(join(postgres, "lib", name), join(pgsql, "lib", name))
cpSync(join(postgres, "share"), join(pgsql, "share"), { recursive: true, filter: path => !/[\\/]share[\\/](locale|doc|man)$/.test(path) })
cpSync(join(postgres, "server_license.txt"), join(pgsql, "server_license.txt"))
// A clean Windows has no Visual C++ runtime, which PostgreSQL needs.
for (const name of ["vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll"])
  cpSync(join(windows, "System32", name), join(pgsql, "bin", name))

writeFileSync(join(target, "Primos.cmd"), '@echo off\r\nchcp 65001 >nul\r\n"%~dp0node\\node.exe" "%~dp0app\\server\\launcher.ts" %*\r\n')
const icon = join(appDirectory, "installer", "primos.ico")
for (const [name, kind] of [["PrimosService", "exe"], ["PrimosTray", "winexe"]])
  run(join(windows, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"), ["/nologo", "/target:" + kind, "/optimize", "/codepage:65001",
    "/reference:System.ServiceProcess.dll", "/win32icon:" + icon, "/resource:" + icon + ",primos.ico",
    "/out:" + join(target, name + ".exe"), join(appDirectory, "installer", name + ".cs")])

// PRIMOS_RELEASE_KEY replaces the public key in test builds.
const releaseKey = process.env.PRIMOS_RELEASE_KEY ?? join(appDirectory, "installer", "release-key.xml")
if (existsSync(releaseKey)) cpSync(releaseKey, join(target, "release-key.xml"))
else console.warn("Sem installer/release-key.xml: este pacote não recebe atualizações. Veja npm run release:key.")

writeFileSync(join(target, "manifest.json"), JSON.stringify({ version, commit: run("git", ["rev-parse", "HEAD"]),
  changed: run("git", ["status", "--porcelain", "--untracked-files=no"]) !== "", node: process.version, postgres: postgresVersion }, null, 2))
console.log("Pacote pronto: " + target)

if (process.argv.includes("--installer")) {
  const places = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, join(process.env.LOCALAPPDATA ?? "", "Programs")]
  const compiler = places.map(place => join(place ?? "", "Inno Setup 6", "ISCC.exe")).find(existsSync)
  if (!compiler) throw new Error("Instale o Inno Setup 6 para gerar o instalador.")
  await packFiles(target, join(dirname(target), `Primos-Files-${version}`))
  run(compiler, ["/Qp", "/DVersion=" + version, "/DSource=" + target, "/O" + dirname(target), join(appDirectory, "installer", "primos.iss")])
  console.log("Instalador pronto: " + join(dirname(target), `Primos-Setup-${version}.exe`))
}
