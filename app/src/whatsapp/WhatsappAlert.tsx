import Button from "@mui/material/Button"
import { useLive } from "../live"
import { SoundButton, useOrderSound } from "../orderSound"
import { Notice } from "../Shell"

/** On every general screen while a customer of the WhatsApp waits for the team, or the agent itself has a problem. */
export default function WhatsappAlert({ open, hidden }: { open: () => void; hidden: boolean }) {
  const { whatsapp } = useLive(), people = (whatsapp?.waiting ?? 0) + (whatsapp?.approvals ?? 0)
  const sound = useOrderSound({ tickets: Array.from({ length: people }, (_, i) => "whatsapp-" + i), screen: "whatsapp", initial: true })
  if (!whatsapp || (!people && !whatsapp.problems && !whatsapp.alert)) return null
  if (hidden) return <div className="mb-3 flex justify-end"><SoundButton sound={sound} /></div>
  const parts = [whatsapp.waiting > 0 && `${whatsapp.waiting} ${whatsapp.waiting === 1 ? "cliente espera" : "clientes esperam"} a equipe`, whatsapp.approvals > 0 && `${whatsapp.approvals} ${whatsapp.approvals === 1 ? "resposta para aprovar" : "respostas para aprovar"}`,
    whatsapp.problems > 0 && `${whatsapp.problems} ${whatsapp.problems === 1 ? "conversa com envio para conferir" : "conversas com envio para conferir"}`, whatsapp.alert].filter(Boolean)
  return <Notice severity={people ? "error" : "warning"} role="alert" action={<Button onClick={open}>Ver conversas</Button>}>WhatsApp · {parts.join(" · ")}</Notice>
}
