import { useState } from "react"
import Button from "@mui/material/Button"
import { advanceOrder } from "./api"
import type { RestaurantOrder } from "./domain"
import { useLive } from "./live"
import type { Access } from "./permissions"

/** Pronto for the whole order, in a kitchen without screens. It tells who waits for it and lets the order go. */
export default function ReadyButton({ order, online, access, quiet }: { order: RestaurantOrder; online: boolean; access: Access; /** Another button is the likely next step. */ quiet?: boolean }) {
  const { setError } = useLive()
  const [saving, setSaving] = useState(false)
  if (!access["orders.create"] && !(order.delivery && access["delivery.dispatch"])) return null
  return <Button variant={quiet ? "outlined" : "contained"} color="primary" aria-label={"Pronto #" + order.number} disabled={!online || saving} onClick={async () => {
    setSaving(true)
    try { await advanceOrder(order.id, "ready", order.revision); setError("") }
    catch (error) { setError(error instanceof Error ? error.message : "Não foi possível atualizar o pedido.") }
    finally { setSaving(false) }
  }}>{saving ? "Salvando…" : "Pronto"}</Button>
}
