import { useState } from "react"
import Button from "@mui/material/Button"
import { changeProducts } from "./api"
import type { MenuItem } from "./catalog"
import { cents } from "./cash"
import { channels, ownPrices } from "./channelPrices"
import type { OrderSource, Station } from "./domain"
import { priceTargets, type BulkEdit, type MenuReview, type PriceEdit, type PriceTarget } from "./menuChanges"
import { MenuDialog, MenuReviewList } from "./MenuReviewDialog"
import { Notice } from "./Shell"
import { availabilityChoices } from "./styles"
import QuickFill from "./QuickFill"
import { sourceLabels } from "./ticketLabels"
import { ChoiceGroup, Field, FilterButton, FilterGroup } from "./ui"
import { useStations } from "./useStations"

const modes = [["keep", "Não mudar"], ["percent", "Percentual"], ["amount", "Valor em R$"], ["fixed", "Preço fixo"]] as const
/** Only for a channel, which has a normal price to go back to. */
const channelModes = [...modes, ["normal", "Usar o normal"]] as const
type Mode = typeof channelModes[number][0]
const directions = [["up", "Aumentar"], ["down", "Diminuir"]] as const
const keep = ["", "Não mudar"] as const

/** Changes category, station, availability or prices of the chosen products. Publishing always goes through the review. */
export default function MenuBulk({ products, items, online, close }: { products: MenuItem[]; items: MenuItem[]; online: boolean; close: (done: boolean) => void }) {
  const { stations, stationName } = useStations()
  // Fixed when the dialog opens, so a menu update behind it cannot change who is affected.
  const [ids] = useState(() => products.map(item => item.id))
  const [category, setCategory] = useState("")
  const [station, setStation] = useState<Station | "">("")
  const [availability, setAvailability] = useState<"" | "active" | "soldOut">("")
  const [mode, setMode] = useState<Mode>("keep")
  const [direction, setDirection] = useState<"up" | "down">("up")
  const [amount, setAmount] = useState("")
  const [source, setSource] = useState<OrderSource>()
  // Until someone chooses: a percentage in one channel reaches everything, and an amount is added once.
  const [picked, setTargets] = useState<PriceTarget[]>()
  const targets: PriceTarget[] = picked ?? (!source ? ["base", "channels"] : mode === "amount" ? ["base"] : ["base", "options", "extras"])
  const [review, setReview] = useState<{ edit: BulkEdit; found: MenuReview }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const value = cents(amount.trim())
  const priceReady = mode === "keep" || (mode === "normal" && targets.length > 0) || (value !== null && (mode === "fixed" || (value > 0 && targets.length > 0)) && !(mode === "percent" && direction === "down" && value > 10_000))
  function price(): PriceEdit | undefined {
    if (mode === "normal") return source && { kind: mode, source, targets }
    if (mode === "keep" || value === null) return undefined
    if (mode === "fixed") return { kind: mode, value: value / 100, source }
    return { kind: mode, value: (direction === "down" ? -value : value) / 100, targets, source }
  }
  const edit: BulkEdit = { ...(category.trim() ? { category: category.trim() } : {}), ...(station ? { station } : {}),
    ...(availability ? { availability } : {}), ...(mode === "keep" ? {} : { price: price() }) }
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError("")
    try { await action() } catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível concluir.") }
    finally { setBusy(false) }
  }
  const title = `Alterar ${ids.length} ${ids.length === 1 ? "produto" : "produtos"}`
  const offline = !online && <Notice severity="error">Servidor indisponível</Notice>
  if (review) {
    const count = review.found.products.length
    return <MenuDialog title="Conferir alterações" busy={busy} close={() => close(false)} footer={<>
      <Button type="button" disabled={busy} onClick={() => { setReview(undefined); setError("") }}>Voltar</Button>
      <Button type="button" variant="contained" color="primary" disabled={busy || !online || !count || review.found.problems.length > 0}
        onClick={() => void run(async () => { await changeProducts(ids, review.edit, review.found.digest); close(true) })}>
        {busy ? "Publicando…" : `Publicar em ${count} ${count === 1 ? "produto" : "produtos"}`}</Button>
    </>}>
      {offline}{error && <Notice severity="error">{error}</Notice>}
      <MenuReviewList review={review.found} />
    </MenuDialog>
  }
  return <MenuDialog title={title} busy={busy} close={() => close(false)} footer={<>
    <Button type="button" disabled={busy} onClick={() => close(false)}>Cancelar</Button>
    <Button type="button" variant="contained" color="primary" disabled={busy || !online || !priceReady || !Object.keys(edit).length}
      onClick={() => void run(async () => setReview({ edit, found: await changeProducts(ids, edit) }))}>{busy ? "Aguarde…" : "Conferir alterações"}</Button>
  </>}>
    {offline}{error && <Notice severity="error">{error}</Notice>}
    <details>
      <summary className="min-h-12 cursor-pointer py-3 font-semibold">Produtos escolhidos · {products.length}</summary>
      <ul className="m-0 list-none p-0">{products.map(item => <li key={item.id} className="py-1">{item.name}</li>)}</ul>
    </details>
    <div>
      <Field label="Categoria" value={category} placeholder="Não mudar" input={{ maxLength: 100, list: "bulk-categories" }} onChange={event => setCategory(event.target.value)} />
      <datalist id="bulk-categories">{[...new Set(items.map(item => item.category))].map(name => <option key={name} value={name} />)}</datalist>
      <QuickFill label="Usar do cardápio" className="mt-2 [&>button]:flex-[0_1_auto]! [&>button]:px-3!" options={[...new Set(items.map(item => item.category))].map(name => [name, name] as const)} value={category} choose={next => setCategory(next === category ? "" : next)} />
    </div>
    <ChoiceGroup<string> label="Estação de preparo" value={station} change={setStation} maxButtons={7} options={[keep, ...stations.map(id => [id, stationName(id)] as const)]} />
    <ChoiceGroup<"" | "active" | "soldOut"> label="Disponibilidade" value={availability} change={setAvailability} options={[keep, ...availabilityChoices]} />
    <ChoiceGroup<OrderSource | "all"> label="Preço em" value={source ?? "all"} change={value => {
      setSource(value === "all" ? undefined : value)
      setTargets(undefined)
      if (value === "all" && mode === "normal") setMode("keep")
    }} options={[["all", "Preço normal"], ...channels.map(channel => {
      const own = products.filter(item => ownPrices(item).some(each => each.source === channel)).length
      return [channel, sourceLabels[channel], { detail: own ? own + (own === 1 ? " próprio" : " próprios") : undefined }] as const
    })]} />
    <ChoiceGroup label={source ? "Preço · " + sourceLabels[source] : "Preço"} value={mode} change={setMode} options={source ? channelModes : modes} />
    {mode !== "keep" && <>
      {mode !== "fixed" && mode !== "normal" && <ChoiceGroup label="Ajuste" value={direction} change={setDirection} options={directions} />}
      {mode !== "normal" && <Field label={mode === "percent" ? "Percentual (%)" : mode === "fixed" ? (source ? "Novo preço (R$)" : "Novo preço base (R$)") : "Valor (R$)"} value={amount} autoComplete="off"
        error={!!amount.trim() && !priceReady && (value === null || targets.length > 0)} input={{ inputMode: "decimal", maxLength: 9 }} onChange={event => setAmount(event.target.value)} />}
      {mode !== "fixed" && <div className="grid gap-1.5">
        <span className="text-[.94rem] font-semibold">Aplicar em</span>
        <FilterGroup label="Aplicar em">{(Object.keys(priceTargets) as PriceTarget[]).filter(name => !source || name !== "channels").map(name => <FilterButton key={name} className="min-h-12" pressed={targets.includes(name)}
          onClick={() => setTargets(targets.includes(name) ? targets.filter(t => t !== name) : [...targets, name])}>{priceTargets[name]}</FilterButton>)}</FilterGroup>
      </div>}
    </>}
  </MenuDialog>
}
