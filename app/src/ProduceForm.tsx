import { useEffect, useRef, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { ApiError, request, requestId, sendOnce } from "./api"
import { quantityText } from "./forecast"
import QuickFill, { ExpiryDays } from "./QuickFill"
import { Notice } from "./Shell"
import { amountText, parseAmount, priceOf, type ProductionBoard, type ProductionItem } from "./stock"
import { Field, StockForm } from "./StockDialog"
import { formRow, ledgerLine, modalHeading } from "./styles"
import ApprovalFields from "./crm/ApprovalFields"
import { money } from "./ticketLabels"
import { CloseButton, Empty, Field as DateField, Loading, Modal } from "./ui"

const valid = (n: number) => Number.isFinite(n) && n > 0
const round = (n: number) => Math.round(n * 1000) / 1000
const time = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })

/** Records one batch. `costs`, by ingredient, is only for whoever manages the stock. */
export default function ProduceForm({ item, suggested = 1, costs, online, close, signer }: {
  /** A screen where nobody is signed in: the cook answers with login and PIN. The login stays for the next batch, the PIN never. */
  signer?: { login: string; change: (login: string) => void }
  item: ProductionItem; suggested?: number; costs?: Map<number, number>; online: boolean; close: (saved?: boolean) => void
}) {
  const [batches, setBatches] = useState(amountText(suggested))
  // Follows the recipe until someone types what really came out.
  const [typed, setTyped] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [expiresOn, setExpiresOn] = useState("")
  const [pin, setPin] = useState("")
  const unsigned = !!signer && (signer.login.length < 2 || pin.length < 4)
  const attempt = useRef<{ id: string; body: string }>(undefined)
  const count = parseAmount(batches)
  const expected = valid(count) ? round(item.yield * count) : 0
  const made = typed ?? (expected ? amountText(expected) : "")
  const quantity = parseAmount(made)
  const takes = item.parts.map(part => ({ ...part, amount: valid(count) ? round(part.quantity * count) : 0 }))
  const short = takes.some(t => t.amount > t.onHand)
  const uncosted = takes.filter(t => !costs?.get(t.id)).map(t => t.name)
  const cost = takes.reduce((sum, t) => sum + t.amount * (costs?.get(t.id) ?? 0), 0)
  async function save() {
    setBusy(true); setError("")
    // The server refuses a recipe changed since this form opened.
    const body = { id: item.id, batches, quantity: made, expiresOn: expiresOn || undefined, recipe: { yield: item.yield, parts: item.parts.map(({ id, quantity }) => ({ id, quantity })) } }
    const text = JSON.stringify(body)
    // The same batch sent again after a lost answer keeps its id.
    if (attempt.current?.body !== text) attempt.current = { id: requestId(), body: text }
    try {
      await sendOnce("/api/production", attempt.current.id, signer ? { ...body, approval: { login: signer.login, pin } } : body)
      close(true)
    } catch (e) {
      // A refusal clears the PIN. After a lost answer it stays for the second try.
      if (e instanceof ApiError) setPin("")
      setError(e instanceof ApiError ? e.message : "Sem resposta do servidor. Registre de novo: a produção não será duplicada.")
    } finally { setBusy(false) }
  }
  return <StockForm title={"Produzir " + item.name} online={online} busy={busy} error={error} submit="Registrar produção" disabled={short || unsigned} close={() => close()} save={save}>
    <div className={formRow}>
      <Field numeric label="Receitas feitas" value={batches} update={setBatches} />
      <Field numeric label={"Rendeu (" + item.unit + ")"} value={made} update={setTyped} />
    </div>
    <QuickFill label="Preencher receitas" options={[["0,5", "½ receita"], ["1", "1 receita"], ["2", "2 receitas"], ["3", "3 receitas"]]} value={batches} choose={setBatches} />
    <DateField type="date" label="Validade (opcional)" value={expiresOn} onChange={e => setExpiresOn(e.target.value)} />
    <ExpiryDays value={expiresOn} choose={setExpiresOn} />
    {expected > 0 && valid(quantity) && quantity !== expected && <p>Previsto {quantityText(expected, item.unit)}</p>}
    <div>
      <strong>Sai do estoque</strong>
      {takes.map(t => <div key={t.id} className={ledgerLine}>
        <span>{t.name}</span><b>{quantityText(t.amount, t.unit)}</b>
        <span className={"w-full " + (t.amount > t.onHand ? "text-danger" : "text-muted")}>{t.amount > t.onHand ? "Só há " + quantityText(t.onHand, t.unit)
          : "Fica " + quantityText(round(t.onHand - t.amount), t.unit)}</span>
      </div>)}
    </div>
    {short && <p role="alert" className="text-danger!">Saldo insuficiente. Confira as quantidades ou {costs ? "conte o estoque" : "avise quem cuida do estoque"}.</p>}
    {valid(quantity) && <div role="status">
      {costs && <strong>Custo{uncosted.length ? " parcial" : ""} · {money(cost)} · {priceOf(cost / quantity, item.unit)}/{item.unit}</strong>}
      <p>Saldo após registrar · {quantityText(round(item.onHand + quantity), item.unit)}</p>
      {costs && uncosted.length > 0 && <p className="text-warning!">Sem custo: {uncosted.join(", ")}</p>}
    </div>}
    {signer && <ApprovalFields title="Quem produziu" who="Usuário" value={{ login: signer.login, pin }} change={next => { setPin(next.pin); if (next.login !== signer.login) signer.change(next.login) }} />}
  </StockForm>
}

/** Cozinha: what is made here, one tap from recording a batch. No costs. */
export function ProductionButton({ online, sign = false }: { online: boolean; /** Nobody is signed in here. */ sign?: boolean }) {
  const [open, setOpen] = useState(false)
  const [login, setLogin] = useState("")
  return <>
    <Button aria-haspopup="dialog" onClick={() => setOpen(true)}>Produção</Button>
    {open && <ProductionPicker online={online} signer={sign ? { login, change: setLogin } : undefined} close={() => setOpen(false)} />}
  </>
}

function ProductionPicker({ online, close, signer }: { signer?: { login: string; change: (login: string) => void }; online: boolean; close: () => void }) {
  const [board, setBoard] = useState<ProductionBoard>()
  const [chosen, setChosen] = useState<ProductionItem>()
  const [saved, setSaved] = useState("")
  const [error, setError] = useState("")
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (!online) return
    const controller = new AbortController(), { signal } = controller
    request<ProductionBoard>("/api/production", { signal }).then(value => { if (!signal.aborted) { setBoard(value); setError("") } })
      .catch((e: Error) => { if (!signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [online, turn])
  if (chosen) return <ProduceForm item={chosen} online={online} signer={signer} close={done => {
    if (done) setSaved(chosen.name + " registrado.")
    setChosen(undefined); setTurn(turn + 1)
  }} />
  return <Modal aria-labelledby="production-title" onCancel={() => close()}>
    <div className={modalHeading}>
      <Typography variant="h2" id="production-title">Produção</Typography>
      <CloseButton onClick={close} />
    </div>
    <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 [overflow-wrap:anywhere]">
      {saved && <p role="status" className="m-0 text-ok">{saved}</p>}
      {error && <Notice severity="error" action={<Button onClick={() => setTurn(turn + 1)}>Tentar novamente</Button>}>{error}</Notice>}
      {!board && !error && (online ? <Loading>Carregando receitas…</Loading> : <Empty>Aguarde a conexão.</Empty>)}
      {board && !board.items.length && <Empty>Nenhuma receita de produção cadastrada.</Empty>}
      {board?.items.map(item => <Button key={item.id} className="min-h-16 justify-between gap-3 text-left" disabled={!online} onClick={() => { setSaved(""); setChosen(item) }}>
        <span>{item.name}</span><span className="text-muted">{quantityText(item.onHand, item.unit)}</span>
      </Button>)}
      {!!board?.latest.length && <div>
        <Typography variant="h3" className="text-[1.05rem]">Últimas produções</Typography>
        {board.latest.map(p => <div key={p.id} className={ledgerLine}>
          <span>{p.name}<small className="block text-muted">{time(p.createdAt)} · {p.actor}{p.undone && " · desfeita"}</small></span><b>{quantityText(p.quantity, p.unit)}</b>
        </div>)}
      </div>}
    </div>
  </Modal>
}
