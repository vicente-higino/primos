import { useState } from "react"
import { createPortal } from "react-dom"
import Button from "@mui/material/Button"
import type { RestaurantOrder, Station } from "./domain"
import { amountDue, methods } from "./cash"
import { OrderNote, TicketLine } from "./Ingredients"
import { kitchenLines } from "./kitchen"
import { useLive } from "./live"
import { money, typeLabels } from "./ticketLabels"
import { useStations } from "./useStations"
import { ChoiceGroup, CloseButton, Modal } from "./ui"

const widths = [["58", "58 mm"], ["80", "80 mm"]] as const
type Width = typeof widths[number][0]
const preference = "primos-paper-width"
function savedWidth(): Width {
  try { return localStorage.getItem(preference) === "58" ? "58" : "80" }
  catch { return "80" }
}

const paperStyle = `
  @page { margin: 0 }
  body { margin: 0; color: black; font: 11pt/1.3 Arial, sans-serif; overflow-wrap: anywhere }
  main { max-width: 100%; margin: auto; padding: 3mm 0; box-sizing: border-box }
  header, footer { text-align: center; font-weight: bold }
  h1 { font-size: 17pt; margin: 1mm 0 }
  p { margin: 1mm 0; white-space: pre-line }
  ul { list-style: none; padding: 1mm 0; margin: 2mm 0; border-block: 1px dashed }
  li { display: flex; gap: 2mm; padding: 1mm 0; break-inside: avoid }
  li b { flex: none }
  li strong, small { display: block; white-space: pre-line }
  [data-item] + [data-item] { margin-top: 1.5mm; padding-top: 1.5mm; border-top: 1px dashed }
  section, footer, header { break-inside: avoid }
  footer { margin-top: 3mm; font-size: 9pt }
`

/** What the courier needs at the door, as on the slip printed automatically at departure. */
function DeliverySlip({ order, delivery }: { order: RestaurantOrder; delivery: NonNullable<RestaurantOrder["delivery"]> }) {
  const { couriers } = useLive()
  const courier = couriers.find(c => c.id === delivery.courierId)
  return <section>
    <p><b>{order.customer}</b></p>
    <p>{delivery.phone}</p>
    {delivery.localizer && <p>Localizador iFood · {delivery.localizer}</p>}
    <p><b>{delivery.address}</b></p>
    {delivery.reference && <p>Referência · {delivery.reference}</p>}
    <p>Até {new Date(delivery.arrival).toLocaleString("pt-BR")}</p>
    {courier && <p>Motoboy · {courier.name}</p>}
  </section>
}

type Props = { order: RestaurantOrder; station?: Station; /** Slip for the courier, with the customer's address. */ dispatch?: boolean }
function Paper({ order, station, dispatch, width }: Props & { width: Width }) {
  const { stationName } = useStations()
  const lines = station ? kitchenLines(order.lines, station) : order.lines
  const refund = order.corrections?.reduce((sum, c) => sum + c.refund, 0) ?? 0
  const due = amountDue(order)
  const payment = order.receipt
  const { demo } = useLive()
  return <>
    <style>{paperStyle}</style>
    <main style={{ width: width === "58" ? "48mm" : "72mm" }}>
      <header>PRIMOS · {station ? stationName(station) : "Pedido"}
        <h1>#{order.number}</h1>
        {!!order.revision && <p>Revisão {order.revision}</p>}
        <p>{typeLabels[order.orderType]}</p>
      </header>
      <p>Entrada · {new Date(order.createdAt).toLocaleString("pt-BR")}</p>
      {station && <p>Prazo · {new Date(order.promisedAt).toLocaleString("pt-BR")}</p>}
      {dispatch && order.delivery && <DeliverySlip order={order} delivery={order.delivery} />}
      {(station || dispatch) && <OrderNote notes={order.notes} />}
      <ul>
        {!lines.length && <li>Conferir alteração · sem novos itens.</li>}
        {lines.map(line => <TicketLine key={line.id} line={line} station={station} demo={order.id.startsWith("demo-")} />)}
      </ul>
      {!station && <section>
        {order.delivery && <p>Taxa inclusa · {money(order.delivery.fee)}</p>}
        <p><b>Total · {money(order.total)}</b></p>
        {order.canceled && <p><b>CANCELADO</b></p>}
        {refund > 0 && <p>Devolvido · {money(refund)}</p>}
        {payment && <>
          <p>Recebido líquido</p>
          {(payment.parts ?? [payment]).map(part => <p key={part.id}>{methods[part.method]} · {money(part.remaining)}</p>)}
        </>}
        {!order.canceled && (order.paid && due === 0 ? <p>Pago</p>
          : order.status === "completed" ? !payment && <p>Sem recebimento registrado</p>
          : due > 0 && <p><b>A receber · {money(due)}</b></p>)}
        {dispatch && order.delivery && !order.paid && order.status !== "completed" && <>
          {order.delivery.collection !== "prepaid" && <p>Cobrar · {methods[order.delivery.collection]}</p>}
          {order.delivery.tendered !== null && <p>Dinheiro · {money(order.delivery.tendered)} · Troco {money(order.delivery.tendered - order.total)}</p>}
        </>}
      </section>}
      <footer>{demo && <>DEMONSTRAÇÃO<br /></>}SEM VALOR FISCAL</footer>
    </main>
  </>
}

export default function ThermalPrint({ order, station, dispatch }: Props) {
  const [open, setOpen] = useState(false)
  const [width, setWidth] = useState<Width>(savedWidth)
  const [paper, setPaper] = useState<HTMLElement | null>(null)
  const [error, setError] = useState(false)
  const close = () => { setOpen(false); setPaper(null); setError(false) }
  function print() {
    const target = paper?.ownerDocument.defaultView
    try {
      if (!target?.print) throw new Error()
      setError(false)
      target.print()
    } catch { setError(true) }
  }
  return <>
    <Button className="min-h-12" onClick={() => setOpen(true)}>{station ? "Imprimir comanda" : dispatch ? "Imprimir entrega" : "Imprimir comprovante"}</Button>
    {open && <Modal variant="panel" aria-label="Impressão térmica" onClose={close} onCancel={close}
      className="w-[min(420px,96vw)] max-h-[95dvh]">
      <header className="flex items-center justify-between px-4 py-2"><h2 className="text-xl font-bold">Impressão térmica</h2><CloseButton onClick={close} /></header>
      <div className="grid gap-3 px-4 text-base">
        <ChoiceGroup label="Largura da bobina" options={widths} value={width} change={value => {
          setWidth(value)
          try { localStorage.setItem(preference, value) } catch { /* keep the current selection */ }
        }} />
        <p>Selecione a mesma bobina na impressora. Use escala de 100% e desative margens e cabeçalhos.</p>
        <iframe className="h-[42dvh] w-full border border-rule" title="Prévia da impressão"
          onLoad={event => setPaper(event.currentTarget.contentDocument?.body ?? null)}
          srcDoc='<!doctype html><html lang="pt-BR"><head><title>Primos</title></head><body></body></html>' />
        {paper && createPortal(<Paper order={order} station={station} dispatch={dispatch} width={width} />, paper)}
        {error && <p role="alert">Impressão indisponível. Confira o navegador e a impressora.</p>}
      </div>
      <footer className="sticky bottom-0 bg-white p-4">
        <Button className="min-h-12 w-full" variant="contained" color="success" disabled={!paper} onClick={print}>Imprimir #{order.number}</Button>
      </footer>
    </Modal>}
  </>
}
