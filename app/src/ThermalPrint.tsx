import { useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import Button from "@mui/material/Button"
import type { RestaurantOrder, Station } from "./domain"
import { amountDue, type Drawer } from "./cash"
import { usePayments } from "./usePayments"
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
    {order.customer && <p><b>{order.customer}</b></p>}
    <p>{delivery.phone}</p>
    {delivery.localizer && <p>Localizador iFood · {delivery.localizer}</p>}
    <p><b>{delivery.address}</b></p>
    {delivery.reference && <p>Referência · {delivery.reference}</p>}
    <p>Até {new Date(delivery.arrival).toLocaleString("pt-BR")}</p>
    {courier && <p>Entregador · {courier.name}</p>}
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
  const { methodName } = usePayments()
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
        {order.benefits && <p>Valor sem descontos · {money(order.total + order.benefits.discount + order.benefits.fee + order.benefits.cashback)}</p>}
        {order.benefits?.items.filter(i => i.amount > 0).map((item, i) => <p key={i}>{item.kind === "cashback" ? "Cashback usado" : item.name} · − {money(item.amount)}</p>)}
        <p><b>Total · {money(order.total)}</b></p>
        {order.canceled && <p><b>CANCELADO</b></p>}
        {refund > 0 && <p>Devolvido · {money(refund)}</p>}
        {payment && <>
          <p>Recebido líquido</p>
          {(payment.parts ?? [payment]).map(part => <p key={part.id}>{part.name}{part.terminal && " · " + part.terminal} · {money(part.remaining)}</p>)}
        </>}
        {!!order.courtesy && <p>Cortesia · {money(order.courtesy)}</p>}
        {!order.canceled && (order.paid && due === 0 ? <p>{payment || !order.courtesy ? "Pago" : "Nada a pagar"}</p>
          : order.status === "completed" ? !payment && <p>Sem recebimento registrado</p>
          : due > 0 && <p><b>A receber · {money(due)}</b></p>)}
        {dispatch && order.delivery && !order.paid && order.status !== "completed" && <>
          {order.delivery.collection !== "prepaid" && <p>Cobrar · {methodName(order.delivery.collection)}</p>}
          {order.delivery.tendered !== null && <p>Dinheiro · {money(order.delivery.tendered)} · Troco {money(order.delivery.tendered - order.total)}</p>}
        </>}
      </section>}
      <footer>{demo && <>DEMONSTRAÇÃO<br /></>}SEM VALOR FISCAL</footer>
    </main>
  </>
}

const amountRow = { display: "flex", justifyContent: "space-between", gap: "2mm" }

/** Totals of a closed shift, as on the slip printed automatically at closing. */
function ClosingPaper({ drawer, width }: { drawer: Drawer; width: Width }) {
  const { demo } = useLive()
  const at = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
  const rows: [string, number][] = [["Fundo inicial", drawer.opening], ...drawer.methods.map((m): [string, number] => [m.name, m.amount]),
    ["Suprimentos", drawer.deposits], ["Sangrias", drawer.withdrawals], ["Dinheiro esperado", drawer.expected ?? 0],
    ["Dinheiro contado", drawer.counted ?? 0], ["Diferença", drawer.difference ?? 0]]
  return <>
    <style>{paperStyle}</style>
    <main style={{ width: width === "58" ? "48mm" : "72mm" }}>
      <header>PRIMOS · Fechamento<h1>Turno #{drawer.id}</h1></header>
      <p>Aberto · {drawer.openedBy} · {at(drawer.openedAt)}</p>
      {drawer.closedAt && <p>Fechado · {drawer.closedBy} · {at(drawer.closedAt)}</p>}
      <section>{rows.map(([label, value]) => <p key={label} style={amountRow}><span>{label}</span><b>{money(value)}</b></p>)}</section>
      <footer>{demo && <>DEMONSTRAÇÃO<br /></>}SEM VALOR FISCAL</footer>
    </main>
  </>
}

/** Title, lines and totals on the same paper as the other slips. */
export function SlipPrint({ label, title, number, lines, totals }: { label: string; title: string; number: string; lines: ReactNode[]; totals: [string, number][] }) {
  const { demo } = useLive()
  return <PaperPrint label={label} action={label} paper={width => <>
    <style>{paperStyle}</style>
    <main style={{ width: width === "58" ? "48mm" : "72mm" }}>
      <header>PRIMOS · {title}<h1>{number}</h1></header>
      {lines.map((line, i) => <p key={i}>{line}</p>)}
      <section>{totals.map(([name, value], i) => <p key={i} style={amountRow}><span>{name}</span><b>{money(value)}</b></p>)}</section>
      <footer>{demo && <>DEMONSTRAÇÃO<br /></>}SEM VALOR FISCAL</footer>
    </main>
  </>} />
}

export function ClosingPrint({ drawer }: { drawer: Drawer }) {
  return <PaperPrint label="Imprimir fechamento" action={"Imprimir turno #" + drawer.id} paper={width => <ClosingPaper drawer={drawer} width={width} />} />
}

export default function ThermalPrint(props: Props) {
  const { order, station, dispatch } = props
  return <PaperPrint label={station ? "Imprimir comanda" : dispatch ? "Imprimir entrega" : "Imprimir comprovante"}
    action={"Imprimir #" + order.number} paper={width => <Paper {...props} width={width} />} />
}

/** Button that opens a preview for the browser's print dialog. */
function PaperPrint({ label, action, paper: content }: { label: string; action: string; paper: (width: Width) => ReactNode }) {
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
    <Button className="min-h-12" onClick={() => setOpen(true)}>{label}</Button>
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
        {paper && createPortal(content(width), paper)}
        {error && <p role="alert">Impressão indisponível. Confira o navegador e a impressora.</p>}
      </div>
      <footer className="sticky bottom-0 bg-white p-4">
        <Button className="min-h-12 w-full" variant="contained" color="success" disabled={!paper} onClick={print}>{action}</Button>
      </footer>
    </Modal>}
  </>
}
