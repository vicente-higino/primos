import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"

export const appDirectory = resolve(import.meta.dirname, "..")
/** What must survive an update: keys, backups and, in the Windows package, the database. */
export const dataDirectory = process.env.PRIMOS_HOME ? resolve(process.env.PRIMOS_HOME) : join(appDirectory, "data")
export const version: string = JSON.parse(readFileSync(join(appDirectory, "package.json"), "utf8")).version
/** How the server ends when another program has its port, so the launcher can choose another one. */
export const portTaken = 98
