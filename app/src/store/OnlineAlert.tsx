import Button from "@mui/material/Button"
import { useLive } from "../live"
import { SoundButton, useOrderSound } from "../orderSound"
import { Notice } from "../Shell"

export const left = (deadline: string, now: number) => { const minutes = Math.floor((Date.parse(deadline) - now) / 60_000); return minutes < 0 ? "prazo vencido" : minutes < 1 ? "menos de 1 min" : minutes + " min para responder" }
/** On every general screen while a customer waits for an answer. The sound plays once for each new request. */
export default function OnlineAlert({ open, hidden }: { open: () => void; hidden: boolean }) {
  const { onlineOrders: waiting, clock } = useLive(), count = waiting?.waiting ?? 0
  const sound = useOrderSound({ tickets: Array.from({ length: count + (waiting?.calls ?? 0) }, (_, i) => "online-" + i), screen: "online", initial: true })
  if (!waiting || (!count && !waiting.issues && !waiting.calls && !waiting.returns)) return null
  if (hidden) return <div className="mb-3 flex justify-end"><SoundButton sound={sound} /></div>
  const parts = [count > 0 && `${count} ${count === 1 ? "pedido espera" : "pedidos esperam"} resposta${waiting.deadline ? " · " + left(waiting.deadline, clock) : ""}`, waiting.issues > 0 && `${waiting.issues} ${waiting.issues === 1 ? "cliente pediu" : "clientes pediram"} cancelamento`, waiting.calls > 0 && `${waiting.calls} ${waiting.calls === 1 ? "mesa chama" : "mesas chamam"}`, waiting.returns > 0 && `${waiting.returns} ${waiting.returns === 1 ? "pagamento para devolver" : "pagamentos para devolver"}`].filter(Boolean)
  return <Notice severity={count ? "error" : "warning"} role="alert" action={<Button onClick={open}>Ver pedidos online</Button>}>Loja online · {parts.join(" · ")}</Notice>
}
