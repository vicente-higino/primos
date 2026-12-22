/** PRIMOS_LIVE_PORT lets several runs share this computer, each with its own database, ports and build folder. */
const web = Number(process.env.PRIMOS_LIVE_PORT ?? 5298)
export const livePorts = { api: web + 30353, web }
export const liveFolder = "node_modules/.tmp/live" + (web === 5298 ? "" : "-" + web)
export const sessionFile = liveFolder + "/session.json"
