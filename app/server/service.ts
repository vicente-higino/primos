import { initialize } from "./initialize.ts"

// Started by launcher.ts. Windows cannot send a process SIGTERM, so a stop arrives as a message.
// Losing the launcher also stops the server, or it would keep the port from the next start.
process.on("message", message => { if (message === "stop") process.disconnect?.() })
process.on("disconnect", () => {
  setTimeout(() => process.exit(), 10_000).unref()
  if (!process.emit("SIGTERM")) process.exit()
})
if (await initialize()) console.log("Base nova criada.")
await import("./index.ts")
const { startNetwork } = await import("./network.ts")
startNetwork()
const { startTunnel } = await import("./tunnel.ts")
startTunnel()
const { startManagerTunnel } = await import("./managerTunnel.ts")
startManagerTunnel()
const { startStoreTunnel } = await import("./store/tunnel.ts")
startStoreTunnel()
const { startWhatsappTunnel } = await import("./messaging/live/tunnel.ts")
startWhatsappTunnel()
const { clearDownload } = await import("./updates.ts")
void clearDownload().catch(error => console.error("Old download not removed:", error instanceof Error ? error.message : error))
const { startStoreCopy } = await import("./store/copy.ts")
startStoreCopy()
