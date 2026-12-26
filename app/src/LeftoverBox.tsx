import { useEffect, useState } from "react"
import Button from "@mui/material/Button"
import { request } from "./api"
import type { RestaurantOrder } from "./domain"
import { quantityText } from "./forecast"
import QuickFill from "./QuickFill"
import { Notice } from "./Shell"
import { parseAmount, type LeftoverBoard } from "./stock"
import { Field, StockForm } from "./StockDialog"
import { ChoiceGroup, Empty, Loading } from "./ui"
import { useStockSave } from "./useStockSave"

/** A customer who ate in takes the rest home: the box leaves the stock with that order. */
export default function LeftoverBox({ order, online, close }: { order: RestaurantOrder; online: boolean; close: () => void }) {
  const path = "/api/orders/" + encodeURIComponent(order.id) + "/packaging"
  const [board, setBoard] = useState<LeftoverBoard>()
  const [failure, setFailure] = useState("")
  const [turn, setTurn] = useState(0)
  const [picked, setPicked] = useState("")
  const [quantity, setQuantity] = useState("1")
  const { busy, error, send } = useStockSave(close, path)
  useEffect(() => {
    if (!online) return
    const controller = new AbortController(), { signal } = controller
    request<LeftoverBoard>(path, { signal }).then(value => { if (!signal.aborted) { setBoard(value); setFailure("") } })
      .catch((e: Error) => { if (!signal.aborted) setFailure(e.message) })
    return () => controller.abort()
  }, [online, path, turn])
  const items = board?.items ?? []
  // The box of what this table ordered comes first.
  const item = items.find(i => String(i.id) === picked) ?? items[0], count = parseAmount(quantity)
  const short = !!item && count > item.free
  return <StockForm title={"Embalar sobras · #" + order.number} submit="Registrar" online={online} busy={busy} error={error} close={close}
    disabled={!item || !Number.isInteger(count) || count < 1 || short} save={() => send({ id: item!.id, quantity: count })}>
    {failure && <Notice severity="error" action={<Button onClick={() => setTurn(turn + 1)}>Tentar novamente</Button>}>{failure}</Notice>}
    {!board && !failure && <Loading>Carregando embalagens…</Loading>}
    {board && !items.length && <Empty>Nenhuma embalagem cadastrada no Estoque.</Empty>}
    {!!board?.used.length && <p role="status">Já registrado: {board.used.map(u => u.quantity + "× " + u.name).join(", ")}</p>}
    {item && <>
      <ChoiceGroup label="Embalagem" maxButtons={6} value={String(item.id)} change={setPicked} options={items.map(i => [String(i.id), i.name] as const)} />
      <Field numeric label="Quantidade" value={quantity} update={setQuantity} />
      <QuickFill label="Preencher quantidade" options={["1", "2", "3"].map(n => [n, n] as const)} value={quantity} choose={setQuantity} />
      {short && <p role="alert" className="text-danger!">Só há {quantityText(item.free, "un")} livre. Avise quem cuida do estoque.</p>}
    </>}
  </StockForm>
}
