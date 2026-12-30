// Saves a copy of the configured database to data/backups. Usage: npm run db:backup [-- label]
import "dotenv/config"
import { BackupError, createBackup } from "../server/backups.ts"

if (!process.env.DATABASE_URL) {
  console.error("Defina DATABASE_URL em app/.env.")
  process.exit(1)
}
const label = (process.argv[2] ?? "").replace(/[^\w-]/g, "")
try {
  const { file, size, kept } = await createBackup(label)
  console.log(`Cópia salva: ${file} (${Math.ceil(size / 1024)} KB). Mantidas as ${kept} mais recentes.`)
} catch (error) {
  const cause = error instanceof BackupError ? error.cause : error
  const message = cause instanceof Error ? cause.message : String(cause ?? error)
  // A database that does not exist yet has nothing to save, so a deploy can still create it.
  if (label === "before-deploy" && !(cause instanceof BackupError) && /does not exist/.test(message))
    console.log("A base ainda não existe. Nada para salvar.")
  else {
    console.error(message)
    process.exitCode = 1
  }
}
