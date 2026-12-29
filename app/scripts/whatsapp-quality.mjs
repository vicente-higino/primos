// Replays the fictional conversations of tests/whatsapp-baseline.json and tests/whatsapp-challenges.ts on a new database
// that is erased at the end, and writes node_modules/.tmp/whatsapp-quality.json. No provider is contacted.
//   npm run eval:quality                 the 200 of the baseline and the new ones
//   npm run eval:quality -- cor-9        some of them, by name or group
//   npm run eval:quality -- --stress     offline replay using data/wa-stress-500/{menu.json,cases.json,paid.jsonl}
//   npm run eval:quality -- --pay --measure base     paid baseline including independent readings and cache accounting
// The independent holdout uses the local revision 108 snapshot. Only --stress --pay records or resumes it.
// With --pay the real model answers instead of the stand-in, with WA_EVAL_OPENAI_KEY of app/.env. The original run costs about US$ 0.07
// and stops before US$ 0.50. Only for the owner to run.
import "dotenv/config"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"

const url = new URL(process.env.DATABASE_URL), words = process.argv.slice(2).filter(word => !word.startsWith("--")), pay = process.argv.includes("--pay")
if (url.hostname !== "127.0.0.1" || url.port !== "55432" || url.username !== "primos" || url.search)
  throw new Error("Use a configuração local criada por npm run db:start.")
if (pay && !process.env.WA_EVAL_OPENAI_KEY) throw new Error("Informe WA_EVAL_OPENAI_KEY.")
const database = "verify_wa_quality_" + randomUUID().replaceAll("-", ""), connection = ["-h", "127.0.0.1", "-p", "55432", "-U", "postgres"]
const admin = { ...process.env, PGPASSWORD: readFileSync("data/pg-admin.local", "utf8").trim() }
url.pathname = "/" + database
const env = { ...process.env, DATABASE_URL: url.href, PRIMOS_TEST: "1", WA_QUALITY_KEY: pay ? process.env.WA_EVAL_OPENAI_KEY : "", ...(words.length ? { WA_QUALITY: words.join(",") } : {}) }
env.WA_QUALITY_MEASURE = pay && process.argv.includes("--measure") ? "1" : ""
execFileSync("createdb", [...connection, "-O", "primos", database], { env: admin })
try {
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env, stdio: ["ignore", "ignore", "inherit"] })
  execFileSync(process.execPath, ["--test", process.argv.includes("--stress") ? fileURLToPath(new URL("../tests/whatsapp-stress.ts", import.meta.url)) : "tests/whatsapp-quality.integration.ts"], { env, stdio: "inherit" })
} catch { process.exitCode = 1 } finally {
  execFileSync("dropdb", [...connection, database], { env: admin })
}
