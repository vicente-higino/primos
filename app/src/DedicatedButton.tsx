import { HelpButton } from "./help/Help"
import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { ApiError, dedicate } from "./api"
import { terminalLabels, terminals, type Terminal } from "./terminals"
import { useStations } from "./useStations"
import type { Station } from "./domain"
import StationChoices from "./StationChoices"
import { ChoiceGroup, Field, Modal } from "./ui"

export default function DedicatedButton({ online }: { online: boolean }) {
  const { stationName } = useStations()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [assignment, select] = useState<Terminal | "Kitchen" | "">("")
  const [kitchen, setKitchen] = useState<Station[]>([])
  const label = assignment === "Kitchen" ? kitchen.length > 0 && "KDS · " + kitchen.map(stationName).join(" + ") : assignment && terminalLabels[assignment]
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!assignment || !label || busy) return
    const name = String(new FormData(event.currentTarget).get("name")).trim()
    if (!name) return setError("Informe o nome do dispositivo.")
    setError("")
    setBusy(true)
    try {
      await dedicate(name, assignment === "Kitchen" ? kitchen : assignment)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Não foi possível confirmar. Recarregue a tela.")
      setBusy(false)
    }
  }
  return <>
    <Button className="my-3 min-h-12 w-full" disabled={!online}
      onClick={() => { select(""); setKitchen([]); setError(""); setOpen(true) }}>Configurar tela dedicada</Button>
    {open && <Modal aria-labelledby="dedicate-title" onCancel={event => {
      event.preventDefault()
      if (!busy) setOpen(false)
    }}>
      <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="flex items-center justify-between gap-3"><Typography variant="h2" id="dedicate-title">Dedicar este dispositivo</Typography><HelpButton guide="dedicate" /></div>
        <Field name="name" label="Nome do dispositivo" placeholder="Ex.: Balcão 2" required input={{ maxLength: 60 }} />
        <ChoiceGroup label="Função desta tela" value={assignment} change={select} disabled={busy}
          options={[["Kitchen", "Cozinha (KDS)"], ...terminals.map(value => [value, value === "Kiosk" ? "Totem" : terminalLabels[value]] as const)]} />
        {assignment === "Kitchen" && <StationChoices value={kitchen} change={setKitchen} disabled={busy} />}
        {assignment && <p>{assignment === "Cashier" || assignment === "Delivery"
          ? "A equipe precisará entrar para operar esta tela." : "Esta tela ficará disponível sem login."}</p>}
        <p>Todas as sessões deste navegador serão encerradas. Para mudar a função, revogue esta tela em Gestão → Dispositivos em outro aparelho.</p>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <Button type="submit" variant="contained" color="primary" disabled={!label || busy || !online}>
          {busy ? "Configurando…" : label ? "Ativar " + label : "Ativar tela"}
        </Button>
        <Button disabled={busy} onClick={() => setOpen(false)}>Cancelar</Button>
      </form>
    </Modal>}
  </>
}
