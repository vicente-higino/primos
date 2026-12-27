import Button from "@mui/material/Button"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { agentService, serviceText } from "./model"

/** Why customers of the WhatsApp hear that the restaurant is closed. `everywhere`: only what somebody forgot, on any other screen. */
export default function AgentClosed({ everywhere, openCash }: { everywhere?: boolean; openCash?: () => void }) {
  const { agent, clock } = useLive()
  if (!agent) return null
  const { state, when } = agentService(agent, clock)
  // Without published hours nobody knows whether the drawer should be open.
  if (state === "open" || (everywhere && (state !== "drawer" || !agent.hours))) return null
  return <Notice severity={state === "drawer" ? "warning" : "info"} action={state === "drawer" && openCash && <Button onClick={openCash}>Ir para o Caixa</Button>}>
    {everywhere && "WhatsApp · "}{serviceText(state, when)}</Notice>
}
