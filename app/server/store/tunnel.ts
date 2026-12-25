import { NetworkError } from "../cloudflare.ts"
import { settingValues } from "../settings.ts"
import { createTunnel } from "../tunnelEngine.ts"
import { doorPort, storeDoor, syncStoreDoor } from "./door.ts"

/*
 * The online store on the internet (owner request, 2026-12-23): a tunnel of its own, which knows only the store's listener.
 * It exists while an address is saved and the store is on in Gestão → Integrações, and never otherwise.
 */
const tunnel = createTunnel({ files: "store-tunnel", label: "Store tunnel", example: "pedidos", failed: "Não foi possível colocar a loja na internet.",
  target: async () => {
    const { STORE_DOMAIN: host, STORE_LISTENER: on, NETWORK_DOMAIN: screens, COURIER_DOMAIN: couriers, MANAGER_DOMAIN: managers, CLOUDFLARE_TOKEN: token } = await settingValues()
    return { host, on: on === "on", token, clash: host && host === screens ? "Use um nome diferente do endereço das telas." : host && host === couriers ? "Use um nome diferente do endereço dos entregadores." : host && host === managers ? "Use um nome diferente do endereço da gerência." : undefined }
  },
  door: {
    async open() {
      await syncStoreDoor()
      const port = doorPort()
      if (!port) throw new NetworkError((await storeDoor()).problem || "A loja não abriu neste computador.")
      return port
    },
    port: () => doorPort() ?? undefined,
    // The listener follows its own switch: the store still opens on this computer without an address.
    close: () => {},
  } })
export const { start: startStoreTunnel, sync: syncStoreTunnel, watch: watchStoreTunnel, status: storeTunnelStatus } = tunnel
