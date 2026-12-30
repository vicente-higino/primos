import { useState } from "react"
import Button from "@mui/material/Button"
import { settleSlip } from "./api"
import { useLive } from "./live"
import type { Access } from "./permissions"
import type { SlipCommand } from "./printing"
import { Notice } from "./Shell"

/** Kitchen slips that did not come out, or may not have. The server decides which, by whether the kitchen has screens. */
export default function SlipAlerts({ access }: { access: Access }) {
  const { slips = [], online } = useLive()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  if (!slips.length) return null
  async function settle(command: SlipCommand) {
    setBusy(true)
    setError("")
    try { await settleSlip(command) }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível imprimir de novo.") }
    finally { setBusy(false) }
  }
  return <section aria-label="Comandas não impressas" className="mb-4 rounded-md border-2 border-solid border-danger bg-white px-4 py-2">
    <ul className="m-0 list-none p-0">
      {slips.map(({ id, label, printer, uncertain, paused }) => <li key={id} className="flex flex-wrap items-center justify-between gap-3 py-2">
        <div role="alert"><b className="text-danger">{uncertain ? "Confira se saiu no papel" : paused ? "Impressora pausada" : "Não imprimiu"}</b><div><b>{label}</b> · {printer}</div></div>
        {access["orders.create"] && !paused && <div className="flex flex-wrap gap-3 [&_button]:min-h-12">
          {uncertain && <Button disabled={!online || busy} aria-label={"Saiu no papel: " + label} onClick={() => void settle({ id, action: "printed" })}>Saiu no papel</Button>}
          <Button variant="contained" color="primary" disabled={!online || busy} aria-label={"Imprimir de novo: " + label} onClick={() => void settle({ id, action: "again" })}>Imprimir de novo</Button>
        </div>}
      </li>)}
    </ul>
    {error && <Notice severity="error">{error}</Notice>}
  </section>
}
