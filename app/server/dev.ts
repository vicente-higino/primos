import "dotenv/config"
import { spawn } from "node:child_process"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const appDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const serverEnvironment = {
  ...process.env,
  API_HOST: process.env.API_ALLOW_HTTP === "1" ? process.env.API_HOST || "0.0.0.0" : "127.0.0.1",
}
const children = [
  spawn(process.execPath, [resolve(appDirectory, "server", "index.ts")], { stdio: "inherit", env: serverEnvironment }),
  spawn(process.execPath, [resolve(appDirectory, "node_modules", "vite", "bin", "vite.js")], { stdio: "inherit", env: process.env }),
]
let stopping = false

function stop(signal: NodeJS.Signals = "SIGINT") {
  if (stopping) return
  stopping = true
  for (const child of children) {
    if (!child.killed) child.kill(signal)
  }
}

for (const child of children) {
  child.once("error", (error) => {
    console.error("Could not start the local app:", error)
    stop()
    process.exitCode = 1
  })
  child.once("exit", (code) => {
    if (!stopping) {
      process.exitCode = code ?? 1
      stop()
    }
  })
}

process.once("SIGINT", () => stop("SIGINT"))
process.once("SIGTERM", () => stop("SIGTERM"))
