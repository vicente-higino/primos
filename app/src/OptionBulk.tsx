import { useState } from "react"
import { createPortal } from "react-dom"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import type { CatalogIngredient } from "./catalog"
import { cents } from "./cash"
import type { OrderSource, Station } from "./domain"
import { changeOptions, changeProblem, newPart, type Lists, type OptionsEdit } from "./flavours"
import { MenuDialog } from "./MenuReviewDialog"
import { Notice } from "./Shell"
import { checkLabel } from "./styles"
import { money, sourceLabels } from "./ticketLabels"
import { ChoiceGroup, Field, FilterButton, FilterGroup } from "./ui"
import { useStations } from "./useStations"
import PartFields from "./PartFields"

const modes = [["keep", "Não mudar"], ["percent", "Percentual"], ["amount", "Valor em R$"], ["fixed", "Preço fixo"]] as const
/** Only for a channel, which has a normal price to go back to. */
const channelModes = [...modes, ["normal", "Usar o normal"]] as const
const directions = [["up", "Aumentar"], ["down", "Diminuir"]] as const

type Props = {
  /** The options as each product has them. Outside shared flavours there is one list. */
  lists: Lists; start: Lists; names: string[]; catalog: CatalogIngredient[]; primary: Station
  /** The channel whose prices are shown and changed. Without one, the normal prices. */
  source?: OrderSource
  update: (lists: Lists) => void
}

/** Changes the chosen options in the open editor. Nothing is published until the editor is. */
function OptionBulk({ source, lists, start, names, catalog, primary, chosen, update, close }: Props & { chosen: ReadonlySet<number>; close: (done: boolean) => void }) {
  const { stations, stationName } = useStations()
  const [mode, setMode] = useState<typeof channelModes[number][0]>("keep")
  const [direction, setDirection] = useState<"up" | "down">("up")
  const [amount, setAmount] = useState("")
  const [sizes, setSizes] = useState(() => names.map((_, i) => i))
  const [station, setStation] = useState<Station | "">("")
  const [add, setAdd] = useState<Lists[number][number]["parts"] | null>(null)
  const [remove, setRemove] = useState<string[]>([])
  const picked = lists[0].filter((_, i) => chosen.has(i))
  const used = [...new Set(picked.flatMap(o => o.parts.map(p => p.name)))].filter(Boolean).sort((a, b) => a.localeCompare(b, "pt-BR"))
  const value = cents(amount.trim())
  const typed = mode !== "keep" && mode !== "normal"
  const priceReady = mode === "keep" || (mode === "normal" && sizes.length > 0) || (value !== null && sizes.length > 0 && (mode === "fixed" || value > 0) && !(mode === "percent" && direction === "down" && value > 10_000))
  const addReady = !add || (!!add[0].name.trim() && add.every(p => p.amount > 0 && p.amount <= 100000 && Number(p.amount.toFixed(3)) === p.amount))
  const edit: OptionsEdit = { ...(station ? { station } : {}), ...(add ? { add } : {}), ...(remove.length ? { remove } : {}),
    ...(source && mode !== "keep" ? { source } : {}), ...(mode === "normal" ? { sizes, price: { kind: mode } } : {}),
    ...(typed && value !== null ? { sizes, price: { kind: mode, value: (mode !== "fixed" && direction === "down" ? -value : value) / 100 } } : {}) }
  const next = priceReady && addReady ? changeOptions(lists, chosen, edit, primary) : null
  const problem = next && changeProblem(next, chosen)
  const title = `Alterar ${chosen.size} ${chosen.size === 1 ? "opção" : "opções"}`
  // Outside the editor's form, so its fields are never checked or sent with it.
  return createPortal(<MenuDialog title={title} busy={false} close={() => close(false)} footer={<>
    <Button type="button" onClick={() => close(false)}>Cancelar</Button>
    <Button type="button" variant="contained" color="primary" disabled={!next || !!problem || !Object.keys(edit).length}
      onClick={() => { update(next!); close(true) }}>Aplicar</Button>
  </>}>
    {problem && <Notice severity="error">{problem}</Notice>}
    <details>
      <summary className="min-h-12 cursor-pointer py-3 font-semibold">Opções escolhidas · {picked.length}</summary>
      <ul className="m-0 list-none p-0">{picked.map((o, i) => <li key={o.id ?? i} className="py-1">{o.label}</li>)}</ul>
    </details>
    <ChoiceGroup label={source ? "Preço · " + sourceLabels[source] : "Preço"} value={mode} change={setMode} options={source ? channelModes : modes} />
    {mode !== "keep" && <>
      {typed && mode !== "fixed" && <ChoiceGroup label="Ajuste" value={direction} change={setDirection} options={directions} />}
      {typed && <Field label={mode === "percent" ? "Percentual (%)" : mode === "fixed" ? "Novo preço (R$)" : "Valor (R$)"} value={amount} autoComplete="off"
        error={!!amount.trim() && !priceReady && (value === null || sizes.length > 0)} input={{ inputMode: "decimal", maxLength: 9 }} onChange={event => setAmount(event.target.value)} />}
      {names.length > 1 && <div className="grid gap-1.5">
        <span className="text-[.94rem] font-semibold">Aplicar em</span>
        <FilterGroup label="Aplicar em">{names.map((name, i) => <FilterButton key={name} type="button" className="min-h-12" pressed={sizes.includes(i)}
          onClick={() => setSizes(sizes.includes(i) ? sizes.filter(s => s !== i) : [...sizes, i])}>{name}</FilterButton>)}</FilterGroup>
      </div>}
    </>}
    <ChoiceGroup<string> label="Estação" value={station} change={setStation} maxButtons={7}
      options={[["", "Não mudar"] as const, ...stations.map(id => [id, stationName(id)] as const)]} />
    <section aria-label="Incluir ingrediente" className="grid gap-2">
      <span className="text-[.94rem] font-semibold">Incluir ingrediente</span>
      {add ? <PartFields parts={add} names={names} start={start} catalog={catalog} label="Novo ingrediente" change={setAdd} remove={() => setAdd(null)} />
        : <Button type="button" className="min-h-12 justify-self-start" onClick={() => setAdd(newPart(lists, station || picked[0]?.parts[0]?.station || primary, start))}>+ Ingrediente</Button>}
    </section>
    {used.length > 0 && <div className="grid gap-1.5">
      <span className="text-[.94rem] font-semibold">Tirar ingrediente</span>
      <FilterGroup label="Tirar ingrediente">{used.map(name => <FilterButton key={name} type="button" className="min-h-12" pressed={remove.includes(name)}
        onClick={() => setRemove(remove.includes(name) ? remove.filter(n => n !== name) : [...remove, name])}>{name}</FilterButton>)}</FilterGroup>
    </div>}
  </MenuDialog>, document.body)
}

/** The options as rows to tick, with one bar for what to do with them. */
export default function OptionSelection({ keepOne, done, ...props }: Props & { /** A group needs an option. */ keepOne?: boolean; done: () => void }) {
  const { source, lists, names, catalog, primary, start, update } = props
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set())
  const [changing, setChanging] = useState(false)
  const options = lists[0], all = chosen.size === options.length
  const toggle = (index: number) => setChosen(current => {
    const next = new Set(current)
    if (!next.delete(index)) next.add(index)
    return next
  })
  const drop = () => {
    if (!window.confirm(`Excluir ${chosen.size} ${chosen.size === 1 ? "opção" : "opções"}?`)) return
    update(lists.map(list => list.filter((_, i) => !chosen.has(i))))
    done()
  }
  return <div role="group" aria-label="Selecionar opções">
    <Button type="button" className="mt-2 min-h-12" onClick={() => setChosen(all ? new Set() : new Set(options.map((_, i) => i)))}>{all ? "Desmarcar todas" : "Marcar todas"}</Button>
    {options.map((option, i) => <label key={option.id ?? i} className={`${checkLabel} min-h-14 flex-wrap border-0 border-b border-solid border-rule`}>
      <Checkbox color="success" checked={chosen.has(i)} onChange={() => toggle(i)} />
      <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{option.label || "Sem nome"}</span>
      <span className="text-right text-[.94rem] max-[480px]:basis-full max-[480px]:pb-2 max-[480px]:pl-[46px] max-[480px]:text-left">{lists.map(list => (source && list[i].prices?.[source]) ?? list[i].price).map(price => Number.isNaN(price) ? "—" : money(price)).join(" · ")}</span>
    </label>)}
    <div role="region" aria-label="Opções selecionadas" className="sticky bottom-[-14px] z-10 flex flex-wrap items-center justify-between gap-3 border-0 border-t-2 border-solid border-current bg-white py-2.5 max-[660px]:bottom-[-12px]">
      <strong role="status">{chosen.size} {chosen.size === 1 ? "selecionada" : "selecionadas"}</strong>
      <div className="flex flex-wrap gap-3">
        <Button type="button" color="error" className="mr-3 min-h-12" disabled={!chosen.size || (keepOne && all)} onClick={drop}>Excluir</Button>
        <Button type="button" className="min-h-12" onClick={done}>Voltar</Button>
        <Button type="button" variant="contained" color="primary" className="min-h-12" disabled={!chosen.size} onClick={() => setChanging(true)}>Alterar</Button>
      </div>
    </div>
    {changing && <OptionBulk {...{ source, lists, names, catalog, primary, start, update, chosen }} close={applied => { setChanging(false); if (applied) done() }} />}
  </div>
}
