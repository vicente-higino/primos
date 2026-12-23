import Button from "@mui/material/Button"
import { useLive } from "../live"
import { SoundButton, useOrderSound } from "../orderSound"
import { Notice } from "../Shell"

/** Customers who say they paid a Pix. The kitchen waits until someone finds it in the bank and records it. */
export default function PixAlert({ open, hidden }: { open: () => void; hidden: boolean }) {
  const { orders } = useLive(), said = orders.filter(o => o.pix?.saidAt)
  const sound = useOrderSound({ tickets: said.map(o => "pix-" + o.id), screen: "online", initial: true })
  if (!said.length) return null
  if (hidden) return <div className="mb-3 flex justify-end"><SoundButton sound={sound} /></div>
  return <Notice severity="warning" role="alert" action={<Button onClick={open}>Conferir no Caixa</Button>}>{said.length === 1 ? `Pix para conferir · #${said[0].number}` : `${said.length} Pix para conferir`}</Notice>
}
