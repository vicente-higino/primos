import { useState } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import SearchField from "./SearchField"
import { changeIngredient, type IngredientCommand } from "./api"
import type { IngredientEntry } from "./catalog"
import type { RestaurantOrder, Station } from "./domain"
import { amountText, demandKey, pinnedFor, relevantTo, type IngredientList } from "./queuePicks"
import { demand } from "./recipes"
import { normalize } from "./search"
import { availabilityChoices } from "./styles"
import { useStations } from "./useStations"
import { ChoiceGroup, FilterButton, FilterGroup, Modal, Loading, Empty } from "./ui"

type Props = {
  orders: RestaurantOrder[]
  /** Without one (Cozinha · Todas): every station's picks, no summary checkboxes. A screen with several lets each be chosen in the dialog. */
  station?: Station | Station[]
  online: boolean
  /** From useIngredientList, shared with the tickets. */
  ingredients: IngredientList
  /** KDS screen or ingredients.availability: mark Esgotado and pick the summary ingredients. */
  canEdit: boolean
  large?: boolean
}
type Row = { key: string; label: string; amount?: string; entry?: IngredientEntry }
type View = "queue" | "all" | "out"

const tile = "inline-flex min-h-12 items-center gap-2 rounded-md px-3 [overflow-wrap:anywhere]"
const bar = "flex items-center justify-between gap-2.5 border-0 border-solid border-rule px-4 py-3"
const byLabel = (a: Row, b: Row) => a.label.localeCompare(b.label, "pt-BR")

/**
 * Always-visible ingredient strip under the queue counts: the totals this station checked, the ingredients
 * marked Esgotado and one button that opens the full list.
 */
export default function KitchenIngredients(props: Props) {
  const { orders, station, ingredients: { list }, large = false } = props
  const [open, setOpen] = useState(false)
  const totals = new Map(demand(orders, station))
  const picked = pinnedFor(list, station)
  // Only checked ingredients that the current queue needs; the rest stay out of the strip until an order uses them.
  const pinned = (list ?? []).filter(entry => picked.has(demandKey(entry)) && totals.get(demandKey(entry)))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
  const out = (list ?? []).filter(entry => relevantTo(entry, station) && !entry.available)
  const shownOut = out.slice(0, 3).map(entry => entry.name).join(", ") + (out.length > 3 ? " +" + (out.length - 3) : "")
  // The whole strip is one button that opens the list; "Ingredientes" on the right only labels it.
  return <section aria-label="Ingredientes da fila" className="mb-[18px]">
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
      className={`flex w-full cursor-pointer flex-wrap items-center gap-2 border-x-0 border-y border-solid border-rule bg-white px-3.5 py-2.5 text-left font-[inherit] text-inherit transition-colors hover:bg-[#f6f7f4] active:bg-chip focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-pressed ${large ? "text-[1.12rem]" : ""}`}>
      {pinned.map(entry => <span key={entry.id} className={`${tile} bg-chip`}>
        {entry.name} <b className={large ? "text-[1.35rem]" : "text-[1.15rem]"}>{amountText(totals.get(demandKey(entry))!, entry.unit)}</b>
      </span>)}
      {out.length > 0 && <span className={`${tile} bg-[#fdecea] font-semibold text-danger`}>Em falta: {shownOut}</span>}
      {list && !picked.size && !out.length && <span className="text-muted">
        Nenhum ingrediente no resumo.
      </span>}
      <span className="ml-auto inline-flex min-h-12 items-center rounded-md border border-solid border-current px-4 font-semibold text-accent">Ingredientes ›</span>
    </button>
    {open && <IngredientsDialog {...props} close={() => setOpen(false)} />}
  </section>
}

/** Queue totals, summary picks and Disponível / Esgotado for the stations shown, in one list. */
function IngredientsDialog({ orders, station: shown, online, ingredients: { list, setList }, canEdit, close }: Props & { close: () => void }) {
  const { stationName } = useStations()
  const several = Array.isArray(shown) ? shown : undefined
  const [chosen, choose] = useState<Station>()
  const single = several ? chosen && several.includes(chosen) ? chosen : undefined : shown as Station | undefined
  const station = single ?? several
  const [search, setSearch] = useState("")
  const [busy, setBusy] = useState<number | null>(null)
  const [failure, setFailure] = useState<{ id: number; message: string } | null>(null)
  const totals = demand(orders, station)
  const entries = new Map((list ?? []).filter(entry => !entry.hidden).map(entry => [demandKey(entry), entry]))
  const row = (key: string, amount?: number): Row => {
    const entry = entries.get(key)
    return { key, entry, label: entry?.name ?? key, amount: amount === undefined ? undefined : entry ? amountText(amount, entry.unit) : String(amount) }
  }
  // Checked ingredients come first. The order is taken when the dialog opens or the filter changes,
  // so a row does not jump away from the finger that just checked it.
  const [top, setTop] = useState(() => list ? pinnedFor(list, station) : null)
  if (top === null && list) setTop(pinnedFor(list, station))
  const order = (a: Row, b: Row) => Number(!!top?.has(b.key)) - Number(!!top?.has(a.key)) || byLabel(a, b)
  const queue = totals.map(([key, amount]) => row(key, amount)).sort(order)
  const queued = new Set(queue.map(item => item.key))
  const all = [...queue, ...(list ?? []).filter(entry => relevantTo(entry, station) && !queued.has(demandKey(entry)))
    .map(entry => row(demandKey(entry)))].sort(order)
  const out = all.filter(item => item.entry && !item.entry.available)
  const [view, setView] = useState<View>(queue.length ? "queue" : "all")
  const showing = view === "queue" ? queue : view === "out" ? out : all
  const results = showing.filter(item => normalize(item.label).includes(normalize(search.trim())))
  const canPick = canEdit && !!single && !!list
  const estimated = orders.some(order => order.lines.some(line => !line.parts))
  const counts: [View, string, number][] = [["queue", "Na fila", queue.length], ["all", "Todos", all.length], ["out", "Em falta", out.length]]

  async function send(entry: IngredientEntry, command: IngredientCommand) {
    if (busy !== null || !online) return
    setBusy(entry.id); setFailure(null)
    try {
      setList(await changeIngredient(command))
    } catch (reason) {
      setFailure({ id: entry.id, message: reason instanceof Error ? reason.message : "Não foi possível salvar." })
    } finally { setBusy(null) }
  }

  return <Modal variant="panel" aria-labelledby="kitchen-ingredients-title" onCancel={close}
    className="h-[min(820px,var(--visible-height,100dvh))] max-h-[var(--visible-height,100dvh)] w-[min(720px,100vw)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden open:grid">
    <header className={`${bar} border-b`}>
      <Typography variant="h2" id="kitchen-ingredients-title">Ingredientes · {single ? stationName(single) : several ? several.map(stationName).join(" + ") : "Todas"}</Typography>
      <Button type="button" className="min-h-12" onClick={close}>Fechar</Button>
    </header>
    <div className="grid gap-3 px-4 pt-3">
      {several && <FilterGroup label="Estação">
        {[undefined, ...several].map(id => <FilterButton key={id ?? "all"} pressed={single === id} className="min-h-12 flex-auto"
          onClick={() => { choose(id); if (list) setTop(pinnedFor(list, id ?? several)) }}>{id ? stationName(id) : "Todas"}</FilterButton>)}
      </FilterGroup>}
      <FilterGroup label="Mostrar ingredientes">
        {counts.map(([key, label, count]) => <FilterButton key={key} pressed={view === key} count={count} className="min-h-12 flex-auto"
          onClick={() => { setView(key); if (list) setTop(pinnedFor(list, station)) }}>{label}</FilterButton>)}
      </FilterGroup>
      {(showing.length > 6 || search) && <SearchField label="Buscar ingrediente" value={search} update={setSearch} />}
      {!list && (online ? <Loading>Carregando ingredientes…</Loading> : <Empty>Aguarde a conexão para marcar ingredientes.</Empty>)}
    </div>
    <ul className="m-0 list-none overflow-y-auto px-4 py-2" aria-label="Ingredientes">
      {results.map(({ key, label, amount, entry }) => {
        const highlighted = !!entry && !!single && entry.highlight.includes(single)
        const shown = busy === entry?.id ? (entry.available ? "soldOut" : "active") : entry?.available === false ? "soldOut" : "active"
        return <li key={key} className={`grid items-center gap-x-3 gap-y-1 border-0 border-b border-solid border-rule py-2 [overflow-wrap:anywhere] ${canPick ? "grid-cols-[auto_minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,1fr)_auto]"} ${canEdit && entry ? canPick ? "min-[620px]:grid-cols-[auto_minmax(0,1fr)_auto_minmax(200px,240px)]" : "min-[620px]:grid-cols-[minmax(0,1fr)_auto_minmax(200px,240px)]" : ""}`}>
          {canPick && (entry ? <Checkbox color="success" checked={highlighted} disabled={!online || busy !== null}
            slotProps={{ input: { "aria-label": "Mostrar " + label + " no resumo da fila" } }}
            onChange={event => void send(entry, { action: "highlight", id: entry.id, station: single!, highlighted: event.target.checked })} />
            : <span className="w-[42px]" />)}
          <span className="font-semibold">{label}
            {!canEdit && entry?.available === false && <small className="block font-semibold text-danger">Em falta</small>}
          </span>
          <b className="text-right text-[1.1rem]">{amount ?? <span className="font-normal text-muted">—</span>}</b>
          {canEdit && entry && <ChoiceGroup compact label={"Disponibilidade de " + label} value={shown} options={availabilityChoices}
            disabled={!online || busy !== null} change={choice => void send(entry, { action: "availability", id: entry.id, available: choice === "active" })}
            className="col-span-full [&>span:first-child]:sr-only min-[620px]:col-span-1" />}
          {failure && failure.id === entry?.id && <p className="col-span-full m-0 text-danger" role="alert">{failure.message}</p>}
        </li>
      })}
      {!results.length && <li role="status" className="py-6 text-center text-muted">
        {search ? "Nenhum ingrediente encontrado." : view === "queue" ? "Fila vazia." : view === "out" ? "Nenhum ingrediente em falta." : "Nenhum ingrediente."}
      </li>}
    </ul>
    <footer className={`${bar} border-t text-[.9rem] text-muted`}>
      Sem baixa no estoque.{estimated && " Itens antigos usam estimativas do cardápio."}
    </footer>
  </Modal>
}
