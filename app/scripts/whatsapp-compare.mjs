// Compares models for the WhatsApp agent on conversations already written, with the same server code for all of them.
//   node scripts/whatsapp-compare.mjs                    the table of what was recorded, for free
//   node scripts/whatsapp-compare.mjs --pay --limit 2    asks the models, up to US$ 2 in all, and goes on from where it stopped
//   node scripts/whatsapp-compare.mjs --pay --limit 2 luna terra    only these models
//   node scripts/whatsapp-compare.mjs --pay --limit 2 --first 5     only the first 5 of each sample, which the whole run then keeps
// Each paid run needs the owner's approval. It uses WA_EVAL_OPENAI_KEY of app/.env, as whatsapp-quality.mjs does, and a new
// database that is erased at the end. The conversations are sample 17 whole, and those of samples 14 to 16 that went wrong then.
// Recordings stay in data/wa-compare, out of Git.
import "dotenv/config"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { chance, isVariant, variants } from "../tests/whatsapp-variants.ts"

const args = process.argv.slice(2), pay = args.includes("--pay"), value = name => args.includes(name) ? Number(args[args.indexOf(name) + 1]) : 0, limit = value("--limit"), few = value("--first")
const words = args.filter((word, i) => !word.startsWith("--") && !["--limit", "--first"].includes(args[i - 1])), names = words.length ? words : Object.keys(variants)
if (!names.every(isVariant)) throw new Error("Models: " + Object.keys(variants).join(", "))
const lines = file => existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : []
const sets = [["17", null], ...["14", "15", "16"].map(set => [set, lines(`data/wa-holdout-${set}/paid.jsonl`).filter(r => r.wrong.length).map(r => r.id)])]
if (few) for (const set of sets) set[1] = set[1]?.slice(0, few) ?? Array.from({ length: few }, (_, i) => "nov-" + (i + 1))

if (pay) {
  if (!(limit > 0 && limit <= 10)) throw new Error("Say how much may be spent, such as --limit 2.")
  if (!process.env.WA_EVAL_OPENAI_KEY) throw new Error("Informe WA_EVAL_OPENAI_KEY.")
  for (const [set, ids] of sets) if (!existsSync(`data/wa-holdout-${set}/menu.json`) || ids?.length === 0) throw new Error("Sample not recorded here: " + set)
  const url = new URL(process.env.DATABASE_URL)
  if (url.hostname !== "127.0.0.1" || url.port !== "55432" || url.username !== "primos" || url.search) throw new Error("Use a configuração local criada por npm run db:start.")
  const connection = ["-h", "127.0.0.1", "-p", "55432", "-U", "postgres"], admin = { ...process.env, PGPASSWORD: readFileSync("data/pg-admin.local", "utf8").trim() }
  run: for (const name of names) for (const [set, ids] of sets) {
    const database = "verify_wa_compare_" + randomUUID().replaceAll("-", "")
    url.pathname = "/" + database
    const env = { ...process.env, DATABASE_URL: url.href, PRIMOS_TEST: "1", WA_QUALITY_KEY: process.env.WA_EVAL_OPENAI_KEY, WA_HOLDOUT_SET: set, WA_HOLDOUT_MODEL: name, WA_HOLDOUT_LIMIT: String(limit * 1e6), WA_QUALITY: ids?.join(",") }
    // Only what makes the runs alike: same lookup, both readings, every conversation.
    for (const other of ["WA_LOOKUP", "WA_HOLDOUT_SECOND", "WA_HOLDOUT_DRY", ...(ids ? [] : ["WA_QUALITY"])]) delete env[other]
    console.log(`${name} · sample ${set}`)
    execFileSync("createdb", [...connection, "-O", "primos", database], { env: admin })
    try {
      execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env, stdio: ["ignore", "ignore", "inherit"] })
      execFileSync(process.execPath, ["--test", "tests/whatsapp-holdout.ts"], { env, stdio: "inherit" })
    } catch { process.exitCode = 1; break run } finally { execFileSync("dropdb", [...connection, database], { env: admin }) }
  }
}

const read = name => ({ rows: new Map(sets.flatMap(([set]) => lines(`data/wa-compare/${name}/${set}/paid.jsonl`).map(r => [set + " " + r.id, r]))), calls: sets.flatMap(([set]) => lines(`data/wa-compare/${name}/${set}/calls.jsonl`)) })
const all = names.map(name => [name, read(name)]).filter(([, { rows }]) => rows.size), base = all.find(([name]) => name === "luna")?.[1].rows
// Only conversations that every model has, so a run that stopped early is not compared with a whole one.
const ids = all.length ? [...all[0][1].rows.keys()].filter(id => all.every(([, { rows }]) => rows.has(id))) : []
const bad = /^(itens|total|type|pay|tender|name|endereço|observação|\d+ pedidos)/, middle = (list, part) => list.sort((a, b) => a - b)[Math.floor(list.length * part)] ?? 0
console.table(Object.fromEntries(all.map(([name, { rows, calls }]) => {
  const some = ids.map(id => rows.get(id)), count = test => some.filter(test).length, right = id => !rows.get(id).wrong.length
  const better = base ? ids.filter(id => right(id) && base.get(id).wrong.length).length : 0, worse = base ? ids.filter(id => !right(id) && !base.get(id).wrong.length).length : 0
  const first = calls.filter(c => c.form === "mensagem").map(c => c.ms), second = calls.filter(c => c.form === "conferencia").map(c => c.ms)
  return [variants[name].title, { conversations: some.length, right: count(r => !r.wrong.length), "sample 17": ids.filter(id => id.startsWith("17 ") && right(id)).length + "/" + ids.filter(id => id.startsWith("17 ")).length,
    "wrong orders": count(r => r.orders.length && r.wrong.some(w => bad.test(w))), questions: some.reduce((n, r) => n + r.clarified, 0),
    ...(name === "luna" || !base ? {} : { "fixed / broke": `${better} / ${worse}`, "by chance": Math.round(chance(better, worse) * 100) + "%" }),
    "reading s": `${(middle(first, 0.5) / 1000).toFixed(1)} (95%: ${(middle(first, 0.95) / 1000).toFixed(1)})`, "second s": `${(middle(second, 0.5) / 1000).toFixed(1)} (95%: ${(middle(second, 0.95) / 1000).toFixed(1)})`,
    "US$": (some.reduce((n, r) => n + r.microUsd, 0) / 1e6).toFixed(3) }]
})))
if (existsSync("data/wa-compare/spent.jsonl")) console.log("US$ " + (lines("data/wa-compare/spent.jsonl").reduce((n, r) => n + r.microUsd, 0) / 1e6).toFixed(3) + " spent in all")
