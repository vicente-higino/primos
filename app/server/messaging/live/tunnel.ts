import { NetworkError } from "../../cloudflare.ts"
import { settingValues } from "../../settings.ts"
import { createTunnel } from "../../tunnelEngine.ts"
import { liveConfig } from "./config.ts"
import { closeWebhook, openWebhook, webhookPort } from "./door.ts"
import { whatsappRunning } from "./state.ts"

/*
 * The provider's way in, made by the same engine as the couriers', the managers' and the store's, with a tunnel of its
 * own that knows only the webhook's listener. It exists while the agent is on, and never otherwise. The emergency stop
 * keeps it, so the team still sees what customers write.
 */
let host = ""
const read = async () => whatsappRunning() ? liveConfig(await settingValues()) : null
const tunnel = createTunnel({ files: "whatsapp-tunnel", label: "WhatsApp tunnel", example: "whatsapp", failed: "Não foi possível abrir o caminho para as mensagens.",
  target: async () => {
    const values = await settingValues(), { WA_LIVE_DOMAIN: name, CLOUDFLARE_TOKEN: token } = values
    const others = [[values.NETWORK_DOMAIN, "das telas"], [values.COURIER_DOMAIN, "dos entregadores"], [values.MANAGER_DOMAIN, "da gerência"], [values.STORE_DOMAIN, "da loja"]]
    const taken = others.find(([other]) => other && other === name)
    host = name ?? ""
    return { host: name, on: whatsappRunning() && !!liveConfig(values), token, clash: taken && "Use um nome diferente do endereço " + taken[1] + "." }
  },
  door: {
    async open() {
      const port = webhookPort()
      if (port) return port
      try { return await openWebhook(host, read) } catch { throw new NetworkError("O caminho das mensagens não abriu neste computador.") }
    },
    port: webhookPort, close: closeWebhook,
  } })
export const { start: startWhatsappTunnel, sync: syncWhatsappTunnel, watch: watchWhatsappTunnel, status: whatsappTunnelStatus } = tunnel
