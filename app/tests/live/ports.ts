/** PRIMOS_LIVE_PORT lets several runs share this computer, each with its own database, ports and build folder. */
const web = Number(process.env.PRIMOS_LIVE_PORT ?? 5298)
/** With PRIMOS_LIVE_BUILT=1 the server itself serves `dist`, as when installed, with no build or second server for each run. */
export const served = process.env.PRIMOS_LIVE_BUILT === "1"
export const livePorts = { api: served ? web : web + 30353, web, /** The stand-in of Mercado Pago. */ bank: web + 25_000 }
export const liveFolder = "node_modules/.tmp/live" + (web === 5298 ? "" : "-" + web)
export const sessionFile = liveFolder + "/session.json"
