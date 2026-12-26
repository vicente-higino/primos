import { useEffect, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { request } from "./api"
import ApprovalFields from "./crm/ApprovalFields"
import { quantityText } from "./forecast"
import { normalize } from "./search"
import QuickFill from "./QuickFill"
import SearchField from "./SearchField"
import { Notice } from "./Shell"
import { amountText, larger, lossReasons, parseAmount, scaled, type LossBoard } from "./stock"
import { Field, StockForm } from "./StockDialog"
import { ledgerLine, modalHeading } from "./styles"
import { ChoiceGroup, CloseButton, Empty, Loading, Modal } from "./ui"
import { useStockSave } from "./useStockSave"

type Item = LossBoard["items"][number]
const reasons = [...lossReasons.waste, ...lossReasons.spoilage]
/** Quantities one tap away, by the unit being typed. */
const amounts: Record<string, number[]> = { un: [1, 2, 3, 5], g: [100, 200, 500, 1000], kg: [0.5, 1, 2, 5], ml: [100, 200, 500, 1000], L: [0.5, 1, 2, 5] }
const time = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })

/** Where nobody is signed in: the cook answers with login and PIN. The login stays for the next loss, the PIN never. */
type Signer = { login: string; change: (login: string) => void }

function LossForm({ item, online, close, signer }: { signer?: Signer; item: Item; online: boolean; close: (saved?: boolean) => void }) {
  const [quantity, setQuantity] = useState("")
  const [unit, setUnit] = useState<string>(item.unit)
  const [choice, setChoice] = useState("")
  const [typed, setTyped] = useState("")
  const [asked, setAsked] = useState(false)
  const [pin, setPin] = useState("")
  const unsigned = !!signer && (signer.login.length < 2 || pin.length < 4)
  const { busy, error, send } = useStockSave(() => close(true), "/api/losses")
  const factor = unit === item.unit ? 1 : 1000, amount = scaled(quantity, factor, 3), lost = parseAmount(amount), reason = choice === "Outro" ? typed : choice
  const bigger = larger[item.unit]
  async function save() {
    if (!choice) return setAsked(true)
    // After a lost answer the PIN stays for the second try.
    if (await send({ id: item.id, kind: lossReasons.spoilage.some(r => r === choice) ? "spoilage" : "waste", quantity: amount, reason }, signer && { login: signer.login, pin })) setPin("")
  }
  return <StockForm title={"Perda de " + item.name} online={online} busy={busy} error={error} submit="Registrar perda" disabled={lost > item.onHand || unsigned} close={() => close()} save={save}>
    {bigger && <ChoiceGroup compact className="max-w-[260px]" label="Digitar em" value={unit} options={[[item.unit, item.unit], [bigger, bigger]]}
      change={next => { setQuantity(scaled(quantity, next === item.unit ? 1000 : 1 / 1000, 6)); setUnit(next) }} />}
    <Field numeric label={"Quantidade (" + unit + ")"} value={quantity} update={setQuantity} />
    <QuickFill label="Preencher quantidade" options={(amounts[unit] ?? amounts.un).filter(n => n * factor <= item.onHand).map(n => [amountText(n), amountText(n)] as const)} value={quantity} choose={setQuantity} />
    <ChoiceGroup label="Motivo" error={asked && !choice ? "Escolha o motivo." : undefined} value={choice} options={[...reasons, "Outro"].map(r => [r, r] as const)} change={setChoice} />
    {choice === "Outro" && <Field label="Qual motivo" value={typed} update={setTyped} />}
    {lost > item.onHand ? <p role="alert" className="text-danger!">Só há {quantityText(item.onHand, item.unit)}. Confira a quantidade ou avise quem cuida do estoque.</p>
      : lost > 0 && <p role="status">Fica {quantityText(Math.round((item.onHand - lost) * 1000) / 1000, item.unit)}</p>}
    {signer && <ApprovalFields title="Quem registra" who="Usuário" value={{ login: signer.login, pin }} change={next => { setPin(next.pin); if (next.login !== signer.login) signer.change(next.login) }} />}
  </StockForm>
}

/** Cozinha: what was burned, dropped or spoiled, without opening Estoque. No costs. */
export function LossButton({ online, sign = false }: { online: boolean; /** Nobody is signed in here. */ sign?: boolean }) {
  const [open, setOpen] = useState(false)
  const [login, setLogin] = useState("")
  return <>
    <Button aria-haspopup="dialog" onClick={() => setOpen(true)}>Perdas</Button>
    {open && <LossPicker online={online} signer={sign ? { login, change: setLogin } : undefined} close={() => setOpen(false)} />}
  </>
}

function LossPicker({ online, close, signer }: { signer?: Signer; online: boolean; close: () => void }) {
  const [board, setBoard] = useState<LossBoard>()
  const [chosen, setChosen] = useState<Item>()
  const [query, setQuery] = useState("")
  const [saved, setSaved] = useState("")
  const [error, setError] = useState("")
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (!online) return
    const controller = new AbortController(), { signal } = controller
    request<LossBoard>("/api/losses", { signal }).then(value => { if (!signal.aborted) { setBoard(value); setError("") } })
      .catch((e: Error) => { if (!signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [online, turn])
  if (chosen) return <LossForm item={chosen} online={online} signer={signer} close={done => {
    if (done) { setSaved("Perda de " + chosen.name + " registrada."); setQuery("") }
    setChosen(undefined); setTurn(turn + 1)
  }} />
  const list = board?.items.filter(i => normalize(i.name).includes(normalize(query))) ?? []
  return <Modal aria-labelledby="loss-title" onCancel={() => close()}>
    <div className={modalHeading}><Typography variant="h2" id="loss-title">Perdas</Typography><CloseButton onClick={close} /></div>
    <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 [overflow-wrap:anywhere]">
      {saved && <p role="status" className="m-0 text-ok">{saved}</p>}
      {error && <Notice severity="error" action={<Button onClick={() => setTurn(turn + 1)}>Tentar novamente</Button>}>{error}</Notice>}
      {!board && !error && (online ? <Loading>Carregando ingredientes…</Loading> : <Empty>Aguarde a conexão.</Empty>)}
      {board && <SearchField label="Buscar ingrediente" value={query} update={setQuery} />}
      {board && !list.length && <Empty>{query ? "Nenhum ingrediente encontrado." : "Nenhum ingrediente com saldo."}</Empty>}
      {list.map(item => <Button key={item.id} className="min-h-14 justify-between gap-3 text-left" disabled={!online} onClick={() => { setSaved(""); setChosen(item) }}>
        <span>{item.name}</span><span className="text-muted">{quantityText(item.onHand, item.unit)}</span></Button>)}
      {!!board?.latest.length && !query && <div><Typography variant="h3" className="text-[1.05rem]">Últimas perdas</Typography>
        {board.latest.map(l => <div key={l.id} className={ledgerLine}><span>{l.name} · {l.reason}<small className="block text-muted">{time(l.createdAt)} · {l.actor}</small></span><b>{quantityText(l.quantity, l.unit)}</b></div>)}</div>}
    </div>
  </Modal>
}
