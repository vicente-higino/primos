// Reads the file of WhatsApp → Desempenho → Baixar exemplos: where each order went wrong, and who probably did it.
//   npm run exemplos                          those kept on this computer, in data/whatsapp-learned.json
//   npm run exemplos -- arquivo.json          a file just downloaded
//   npm run exemplos -- arquivo.json 12 15    only some of them
//   npm run exemplos -- arquivo.json --replay plays them again with what the model answered then, on a new database, for free
//   npm run exemplos -- arquivo.json --add    keeps them there, but never one that seems to name somebody
//   npm run exemplos -- --fixed 12 15         from now on whatsapp-quality fails on this computer if these come back
// Nothing is sent anywhere. The real conversations never go to Git (owner decision, 2027-01-01): write a test with made-up words.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { merged, readLearned, report } from "./learnedFile.ts"

const home = fileURLToPath(new URL("../data/whatsapp-learned.json", import.meta.url)), args = process.argv.slice(2), flags = args.filter(a => a.startsWith("--")), words = args.filter(a => !a.startsWith("--"))
const ids = words.filter(w => /^#?\d+$/.test(w)).map(w => Number(w.replace("#", ""))), path = resolve(process.env.INIT_CWD ?? ".", words.find(w => !/^#?\d+$/.test(w)) ?? home)
const empty = { menu: [], examples: [] }
const fail = (text: string): never => { console.error(text); process.exit(1) }
const unknown = flags.find(f => !["--replay", "--add", "--fixed"].includes(f))
if (unknown) fail("Opção desconhecida: " + unknown)
function open(at: string) {
  if (at === home && !existsSync(at)) return { file: empty, problems: ["Nenhum exemplo guardado neste computador."] }
  if (!existsSync(at)) fail("Não encontrei " + at)
  let raw: unknown
  // Windows editors may put a mark at the start.
  try { raw = JSON.parse(readFileSync(at, "utf8").replace(/^\uFEFF/, "")) } catch { return fail("O arquivo está incompleto ou não é JSON: " + at) }
  return readLearned(raw)
}
/** Never half a file, whatever happens in the middle. */
const save = (file: object) => { mkdirSync(dirname(home), { recursive: true }); writeFileSync(home + ".novo", JSON.stringify(file, null, 1) + "\n"); renameSync(home + ".novo", home) }

const { file, problems } = open(path), chosen = { ...file, examples: file.examples.filter(e => !ids.length || ids.includes(e.id)) }, missing = ids.filter(id => !file.examples.some(e => e.id === id))
if (missing.length) problems.push("Não estão no arquivo: " + missing.map(id => "#" + id).join(", "))
if (flags.includes("--fixed")) {
  if (path !== home || !ids.length || missing.length || problems.length) fail(["Diga quais, entre os guardados neste computador: npm run exemplos -- --fixed 12", ...problems].join("\n"))
  save({ ...file, examples: file.examples.map(e => ids.includes(e.id) ? { ...e, fixed: true } : e) })
  console.log("Os testes passam a falhar se voltarem: " + ids.map(id => "#" + id).join(", "))
} else {
  console.log(report(chosen, problems))
  if (flags.includes("--add") && path !== home) {
    const old = existsSync(home) ? open(home) : { file: empty, problems: [] as string[] }
    if (old.problems.length) fail("Arrume antes data/whatsapp-learned.json:\n" + old.problems.join("\n"))
    const { file: next, added, changed, refused } = merged(old.file, chosen)
    save(next)
    console.log(`\nGuardados neste computador: ${added} novos, ${changed} atualizados.${refused.length ? " Ficaram de fora por parecer dado pessoal: " + refused.map(id => "#" + id).join(", ") + "." : ""}\nPara o Git, escreva um teste com palavras inventadas.`)
  }
  if (flags.includes("--replay") && chosen.examples.length) {
    const { status } = spawnSync(process.execPath, [fileURLToPath(new URL("whatsapp-quality.mjs", import.meta.url)), ...(ids.length ? chosen.examples.map(e => "apr-" + e.id) : ["aprendidas"])], { stdio: "inherit", cwd: fileURLToPath(new URL("..", import.meta.url)), env: { ...process.env, WA_LEARNED_FILE: path } })
    process.exitCode = status ?? 1
  }
}
