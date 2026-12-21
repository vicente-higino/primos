import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { ApiError, dedicate } from "./api"
import { terminalLabels, terminals } from "./terminals"
import { useStations } from "./useStations"
import { Field, Modal, SelectField } from "./ui"

export default function DedicatedButton({ online }: { online: boolean }) {
  const { stations, stationName } = useStations()
  const choices = [
    ...terminals.map(value => ({ value, label: terminalLabels[value] })),
    ...stations.map(value => ({ value, label: "KDS · " + stationName(value) })),
  ]
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [assignment, select] = useState("")
  const choice = choices.find(item => item.value === assignment)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!choice || busy) return
    const name = String(new FormData(event.currentTarget).get("name")).trim()
    if (!name) return setError("Informe o nome do dispositivo.")
    setError("")
    setBusy(true)
    try {
      await dedicate(name, choice.value)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Não foi possível confirmar. Recarregue a tela.")
      setBusy(false)
    }
  }
  return <>
    <Button className="my-3 min-h-12 w-full" disabled={!online}
      onClick={() => { select(""); setError(""); setOpen(true) }}>Configurar tela dedicada</Button>
    {open && <Modal aria-labelledby="dedicate-title" onCancel={event => {
      event.preventDefault()
      if (!busy) setOpen(false)
    }}>
      <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <Typography variant="h2" id="dedicate-title">Dedicar este dispositivo</Typography>
        <Field name="name" label="Nome do dispositivo" placeholder="Ex.: Balcão 2" required input={{ maxLength: 60 }} />
        <SelectField label="Função desta tela" value={assignment} onChange={event => select(event.target.value)}>
          <option value="">Escolha uma função</option>
          {choices.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </SelectField>
        {choice && <p>{assignment === "Cashier" || assignment === "Delivery"
          ? "A equipe precisará entrar para operar esta tela." : "Esta tela ficará disponível sem login."}</p>}
        <p>Todas as sessões deste navegador serão encerradas. Para mudar a função, revogue esta tela em Gestão → Dispositivos em outro aparelho.</p>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <Button type="submit" variant="contained" color="primary" disabled={!choice || busy || !online}>
          {busy ? "Configurando…" : choice ? "Ativar " + choice.label : "Ativar tela"}
        </Button>
        <Button disabled={busy} onClick={() => setOpen(false)}>Cancelar</Button>
      </form>
    </Modal>}
  </>
}
