import { HelpButton } from "./help/Help"
import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { quantityText } from "./forecast"
import { useLive } from "./live"
import { normalize } from "./search"
import SearchField from "./SearchField"
import { Notice } from "./Shell"
import { amountText, larger, parseAmount, scaled, type StockCountLine, type StockCountView, type StockItem } from "./stock"
import { actionLine, card, ledgerLine } from "./styles"
import { money } from "./ticketLabels"
import { ChoiceGroup, Empty, FilterButton, FilterGroup, Loading, PlainInput } from "./ui"
import { usePolling } from "./usePolling"
import { useStockSave } from "./useStockSave"

const path = "/api/inventory/count"
const time = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
const ingredients = (n: number) => n + (n === 1 ? " ingrediente" : " ingredientes")
const difference = (line: StockCountLine) => Math.round((line.quantity - line.expected) * 1000) / 1000
type Open = NonNullable<StockCountView["open"]>

/** One ingredient, saved when the person leaves the field. The balance it should have appears only in the review. */
function CountRow({ item, line, countId, big, online, saved }: { item: StockItem; line?: StockCountLine; countId: number; big: boolean; online: boolean; saved: () => void }) {
  const { busy, error, send } = useStockSave(saved, path)
  const [typed, setTyped] = useState<string>()
  const unit = big && larger[item.unit] || item.unit, factor = unit === item.unit ? 1 : 1000
  const recorded = line ? amountText(line.quantity) : ""
  const text = typed === undefined ? recorded : scaled(typed, factor, 3)
  // What was typed stays until the server's list has it.
  if (typed !== undefined && !busy && (text === recorded || (text.trim() !== "" && line && parseAmount(text) === line.quantity))) setTyped(undefined)
  const wrong = text.trim() !== "" && !/^\d{1,9}([.,]\d{1,3})?$/.test(text.trim())
  const save = () => { if (typed !== undefined && !wrong && !busy && online) void send({ action: "line", countId, id: item.id, quantity: text.trim() || null }) }
  return <li className="grid grid-cols-[minmax(0,1fr)_150px] items-center gap-x-3 gap-y-1 border-0 border-t border-solid border-rule bg-white px-4 py-2 [overflow-wrap:anywhere]">
    <span><b>{item.name}</b>{line && typed === undefined && <small className="block text-ok">Contado · {line.actor}</small>}{busy && <small className="block text-muted">Salvando…</small>}</span>
    <PlainInput label={"Quantidade de " + item.name + " em " + unit} value={typed ?? scaled(recorded, 1 / factor, 6)} onChange={e => setTyped(e.target.value)} onBlur={save}
      input={{ inputMode: "decimal", maxLength: 13, enterKeyHint: "next" }} endAdornment={<span className="pl-1 whitespace-nowrap text-muted">{unit}</span>}
      onKeyDown={e => {
        if (e.key !== "Enter") return
        e.preventDefault()
        const fields = [...e.currentTarget.closest("ul")!.querySelectorAll("input")], next = fields[fields.indexOf(e.target as HTMLInputElement) + 1]
        if (next) next.focus()
        else (e.target as HTMLInputElement).blur()
      }} />
    {(wrong || error) && <div role="alert" className="col-span-full flex flex-wrap items-center gap-3 text-danger">{wrong ? "Quantidade inválida." : error}{!wrong && <Button onClick={save}>Salvar de novo</Button>}</div>}
  </li>
}

function Review({ open, items, online, back, done }: { open: Open; items: StockItem[]; online: boolean; back: () => void; done: (message: string) => void }) {
  const [discarding, setDiscarding] = useState(false)
  const { busy, error, send } = useStockSave(() => done(discarding ? "Contagem descartada." : "Contagem aplicada."), path)
  const single = useStockSave(() => done(""), path)
  const changed = open.lines.filter(l => difference(l) || l.again).sort((a, b) => Math.abs(difference(b) * b.cost) - Math.abs(difference(a) * a.cost))
  const value = changed.reduce((sum, l) => sum + difference(l) * l.cost, 0), left = items.length - open.lines.length
  const blocked = busy || single.busy || !online
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <div className="flex items-center gap-1"><Typography variant="h2">Conferir diferenças</Typography><HelpButton guide="stock-count" /></div>
    <div className={card}>
      {changed.map(l => { const n = difference(l); return <div key={l.id} className={ledgerLine}>
        <span>{l.name}<small className="block text-muted">Contado {quantityText(l.quantity, l.unit)} · previsto {quantityText(l.expected, l.unit)}</small></span>
        <span className="text-right"><b className={n < 0 ? "text-danger" : ""}>{n > 0 ? "+" : ""}{quantityText(n, l.unit)}</b><small className="block text-muted">{l.cost ? money(n * l.cost) : "Sem custo"}</small></span>
        {l.again && <div role="alert" className="flex w-full flex-wrap items-center gap-3 text-danger">Contado de novo em Saldos.
          <Button disabled={blocked} onClick={() => void single.send({ action: "line", countId: open.id, id: l.id, quantity: null })}>Retirar da lista</Button></div>}
      </div> })}
      {!changed.length && <span>Nenhuma diferença.</span>}
      {changed.length > 0 && <div className={ledgerLine}><span>Total das diferenças</span><strong>{money(value)}</strong></div>}
    </div>
    <p className="m-0">{ingredients(open.lines.length - changed.length)} sem diferença{left > 0 && " · " + left + " sem contar, que ficam como estão"}</p>
    {(error || single.error) && <Notice severity="error">{error || single.error}</Notice>}
    {discarding ? <div className={actionLine}><strong>Descartar tudo o que foi contado?</strong>
      <span className="flex flex-wrap gap-3"><Button disabled={busy} onClick={() => setDiscarding(false)}>Voltar</Button>
        <Button variant="outlined" color="error" disabled={blocked} onClick={() => void send({ action: "discard", countId: open.id, seen: open.version })}>Descartar contagem</Button></span></div>
      : <div className={actionLine}>
        <span className="flex flex-wrap gap-3"><Button disabled={busy} onClick={back}>Voltar a contar</Button>
          <Button variant="contained" color="primary" disabled={blocked || !open.lines.length || open.lines.some(l => l.again)} onClick={() => void send({ action: "apply", countId: open.id, seen: open.version })}>{busy ? "Aplicando…" : "Aplicar contagem"}</Button></span>
        <Button color="error" disabled={blocked} onClick={() => setDiscarding(true)}>Descartar…</Button>
      </div>}
  </div>
}

/** Counts the whole stock on one or more phones. Balances change only when the review is applied. */
export default function StockCounting({ items: all }: { items: StockItem[] }) {
  const { online } = useLive()
  const [turn, setTurn] = useState(0)
  const { data, failed } = usePolling<StockCountView>(path, online, 10_000, turn)
  const [query, setQuery] = useState("")
  const [big, setBig] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [message, setMessage] = useState("")
  // Taken when the filter is tapped, so a row does not leave from under the finger that just counted it.
  const [pending, setPending] = useState<Set<number>>()
  const reload = () => setTurn(n => n + 1)
  const start = useStockSave(() => { setMessage(""); reload() }, path)
  if (!data) return failed ? <Notice severity="error" action={<Button onClick={reload}>Tentar novamente</Button>}>Não foi possível abrir a contagem.</Notice>
    : online ? <Loading page>Abrindo contagem…</Loading> : <Empty>Aguarde a conexão.</Empty>
  const { open, latest } = data, items = all.filter(i => !i.hidden || open?.lines.some(l => l.id === i.id))
  if (!open) return <section aria-label="Contagem geral" className="grid grid-cols-[minmax(0,1fr)] gap-4">
    {message && <p role="status" className="m-0 text-ok">{message}</p>}
    {start.error && <Notice severity="error">{start.error}</Notice>}
    <Button className="justify-self-start" variant="contained" color="primary" disabled={!online || start.busy || !items.length} onClick={() => void start.send({ action: "start" })}>Começar contagem</Button>
    {latest.length > 0 && <div className={card}><Typography variant="h2" className="text-[1.15rem]">Últimas contagens</Typography>
      {latest.map(c => <div key={c.id} className={ledgerLine}><span>#{c.id} · {time(c.closedAt)} · {c.actor}</span><b>{ingredients(c.lines)}</b></div>)}</div>}
  </section>

  const counted = new Map(open.lines.map(l => [l.id, l])), missing = items.filter(i => !counted.has(i.id))
  const list = items.filter(i => (!pending || pending.has(i.id)) && normalize(i.name).includes(normalize(query)))
  // The list stays behind the review, so a quantity that failed to save is still there on the way back.
  return <>{reviewing && <Review open={open} items={items} online={online} back={() => setReviewing(false)} done={text => { if (text) { setReviewing(false); setPending(undefined); setMessage(text) } reload() }} />}
  <section hidden={reviewing} aria-label="Contagem geral" className="grid grid-cols-[minmax(0,1fr)] gap-4 [&[hidden]]:hidden">
    <Typography variant="h2">Contagem #{open.id} · {counted.size} de {items.length}</Typography>
    <p className="m-0">Inclua as unidades reservadas.</p>
    {failed && <Notice severity="warning">Falha ao atualizar a lista.</Notice>}
    <div className="flex flex-wrap items-end gap-3">
      <SearchField className="flex-[1_1_270px]" label="Buscar ingrediente" value={query} update={setQuery} />
      {items.some(i => larger[i.unit]) && <ChoiceGroup compact className="min-w-[230px]" label="Digitar em" value={big ? "big" : "small"} options={[["small", "g e ml"], ["big", "kg e L"]]} change={v => setBig(v === "big")} />}
    </div>
    <FilterGroup label="Ingredientes">
      <FilterButton pressed={!pending} count={items.length} onClick={() => setPending(undefined)}>Todos</FilterButton>
      <FilterButton pressed={!!pending} count={missing.length} onClick={() => setPending(new Set(missing.map(i => i.id)))}>Falta contar</FilterButton>
    </FilterGroup>
    <ul className="m-0 list-none p-0" aria-label="Ingredientes">{list.map(item => <CountRow key={item.id + ":" + big} item={item} line={counted.get(item.id)} countId={open.id} big={big} online={online} saved={reload} />)}</ul>
    {!list.length && <Empty>{pending && !query ? "Tudo contado." : "Nenhum ingrediente encontrado."}</Empty>}
    <div className="sticky bottom-0 flex justify-end border-0 border-t border-solid border-rule bg-white p-3">
      <Button variant="contained" color="primary" disabled={!online || !counted.size} onClick={() => { reload(); setReviewing(true) }}>Conferir diferenças</Button>
    </div>
  </section></>
}
