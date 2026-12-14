import { existsSync, mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { DatabaseSync } from "node:sqlite"

const appDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const dataDirectory = resolve(appDirectory, "data")
const databasePath = resolve(dataDirectory, "restaurant.sqlite")
const [action, deviceId] = process.argv.slice(2)

if (!existsSync(databasePath)) {
  console.error("Local database not found. Start the app once before managing devices.")
  process.exitCode = 1
} else if (!action || !["list", "revoke"].includes(action)) {
  console.log("Usage: npm run devices -- list | revoke <device-id>")
} else {
  mkdirSync(dataDirectory, { recursive: true })
  const database = new DatabaseSync(databasePath)
  database.exec(`
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
  `)

  if (action === "list") {
    const devices = database.prepare("SELECT id, name, created_at FROM devices ORDER BY created_at").all()
    if (!devices.length) console.log("No paired devices.")
    for (const device of devices) console.log(`${device.id}\t${device.name}\t${device.created_at}`)
  } else if (!deviceId) {
    console.error("Provide the device id to revoke.")
    process.exitCode = 1
  } else {
    const result = database.prepare("DELETE FROM devices WHERE id = ?").run(deviceId)
    if (result.changes) console.log(`Revoked device ${deviceId}.`)
    else {
      console.error(`Device ${deviceId} was not found.`)
      process.exitCode = 1
    }
  }
  database.close()
}
