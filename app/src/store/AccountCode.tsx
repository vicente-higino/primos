import { useState } from "react"
import Button from "@mui/material/Button"
import { Panel } from "../financial/parts"
import { useStoreCall } from "./useStoreCall"

/** Links the customer's store account to this profile. Staff check who is asking before handing the code over. */
export default function AccountCode({ customerId }: { customerId: number }) {
  const call = useStoreCall(), [code, setCode] = useState<{ code: string; minutes: number }>(), [done, setDone] = useState(""), [sure, setSure] = useState(false)
  return <Panel title="Conta na loja online">{code ? <p role="status">Código <strong className="text-[1.6rem] tracking-wider">{code.code}</strong>, vale {code.minutes} minutos e uma vez.</p> : <p>Confira quem está pedindo antes de entregar o código.</p>}{done && <p role="status" className="text-ok!">{done}</p>}{call.error && <p role="alert" className="text-danger!">{call.error}</p>}
    <div className="flex flex-wrap gap-3"><Button disabled={call.blocked} onClick={() => { setDone(""); void call.send<{ code: string; minutes: number }>("customers/code", { customerId }, setCode) }}>{code ? "Gerar outro código" : "Gerar código"}</Button>{sure ? <><Button color="error" disabled={call.blocked} onClick={() => void call.send("customers/unlink", { customerId }, () => { setSure(false); setCode(undefined); setDone("Conta desvinculada e aparelhos desconectados.") })}>Confirmar desvínculo</Button><Button onClick={() => setSure(false)}>Manter</Button></> : <Button color="error" disabled={call.blocked} onClick={() => setSure(true)}>Desvincular conta</Button>}</div></Panel>
}
