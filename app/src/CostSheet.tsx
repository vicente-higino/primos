import { useMemo, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { lowMargin } from "./analysis"
import type { MenuItem } from "./catalog"
import { channelItems, ownPrices } from "./channelPrices"
import type { OrderSource } from "./domain"
import { losesMoney, optionMargins, recipeRows, type OptionMargin } from "./financial/profitability"
import { quantityText } from "./forecast"
import { Options } from "./MenuPicker"
import PriceSimulator from "./PriceSimulator"
import { packagingFor, previewLine } from "./recipes"
import { estimateCost, roundedUnit, standardChoices, type CostItem } from "./stock"
import { metrics, summaryClass } from "./styles"
import { money, sourceLabels } from "./ticketLabels"
import { ChoiceGroup } from "./ui"

const percent = (margin: number | null) => margin === null ? "—" : margin.toFixed(1).replace(".", ",") + "%"

/** Today's cost of these choices. Null while a product has choices nobody can make for it. */
export function costOf(item: MenuItem, items: MenuItem[], stock: readonly CostItem[], choices = standardChoices(item, items), packed = true) {
  const line = { id: item.id, productId: item.id, name: item.name, quantity: 1, changes: choices }
  return previewLine(line, items).missing.length ? null : estimateCost(item, items, stock, choices, packed)
}

const kinds: Record<OptionMargin["kind"], string> = { extra: "a mais", more: "uma a mais", swap: "em vez da comum", flavour: "pizza inteira" }
/** What each choice adds to the price and to the cost, one at a time: combinations are tried in Personalização. */
function Choices({ rows }: { rows: OptionMargin[] }) {
  const [all, setAll] = useState(false), bad = rows.filter(losesMoney), blank = rows.filter(row => row.missing.length), shown = all ? rows : bad.length ? bad : rows.slice(0, 8)
  return <details open={bad.length > 0}><summary className={summaryClass}><span>Opções e adicionais</span> ({rows.length}){bad.length > 0 && <span className="text-danger"> · {bad.length} {bad.length === 1 ? "custa" : "custam"} mais do que {bad.length === 1 ? "cobra" : "cobram"}</span>}{blank.length > 0 && <span className="text-warning"> · {blank.length} sem custo</span>}</summary>
    <ul className="m-0 list-none p-0">{shown.map(row => <li key={row.kind + row.key} className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 border-0 border-t border-solid border-rule py-2.5 tabular-nums">
      <span className="min-w-0 flex-[1_1_200px]"><b>{row.label}</b> <span className="text-muted">{kinds[row.kind]}</span></span>
      {row.missing.length ? <span className="text-warning">Sem custo: {row.missing.slice(0, 2).join(", ")}{row.missing.length > 2 && ` +${row.missing.length - 2}`}</span>
        : <span className="flex flex-wrap gap-x-4"><span>preço {money(row.price / 100)}</span><span>custo {money(row.cost / 100)}</span><b className={row.contribution < -.5 ? "text-danger" : ""}>{row.contribution > 0 ? "+" : ""}{money(row.contribution / 100)}{row.margin !== null && ` · ${percent(row.margin * 100)}`}</b></span>}
    </li>)}</ul>
    {shown.length < rows.length && <Button className="my-2" onClick={() => setAll(true)}>Mostrar todas ({rows.length})</Button>}</details>
}

/** One product with today's recipe, prices and average costs, and the simulator on the same choices. Never past sales. */
export default function CostSheet({ item: normal, items: menu, stock, volume, commission, edit }: { item: MenuItem; items: MenuItem[]; stock: readonly CostItem[]; volume?: number; /** Share of the price iFood keeps, for whoever may see it. */ commission?: number; edit?: () => void }) {
  const [choices, setChoices] = useState(() => standardChoices(normal, menu)), [source, setSource] = useState<OrderSource | "">(""), [packed, setPacked] = useState<"yes" | "no">("yes"), [simulating, setSimulating] = useState(false)
  const own = ownPrices(normal).map(p => p.source), channels = commission !== undefined && !own.includes("iFood") ? [...own, "iFood" as const] : own, items = useMemo(() => source ? channelItems(menu, source) : menu, [menu, source]), item = items.find(i => i.id === normal.id) ?? normal, boxes = packagingFor(item, items).length > 0
  const line = { id: item.id, productId: item.id, name: item.name, quantity: 1, changes: choices }, estimate = costOf(item, items, stock, choices, packed === "yes"), rows = estimate ? recipeRows(estimate.parts, stock) : []
  const extras = useMemo(() => optionMargins(item, items, stock), [item, items, stock]), complete = estimate && !estimate.missing.length, kept = source === "iFood" ? commission : undefined, left = estimate && kept !== undefined ? estimate.profit - estimate.price * kept : 0
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-[18px]">
    {(channels.length > 0 || boxes) && <div className="grid gap-3 sm:grid-cols-2">
      {channels.length > 0 && <ChoiceGroup label="Preço" value={source} change={setSource} options={[["", "Normal"], ...channels.map(s => [s, sourceLabels[s]] as const)]} />}
      {boxes && <ChoiceGroup label="Embalagem" value={packed} change={setPacked} options={[["yes", "Entrega e retirada"], ["no", "Consumo no local"]]} />}
    </div>}
    <div className="grid grid-cols-2 items-start gap-[18px] max-[650px]:grid-cols-1 max-[650px]:gap-3 [&>div]:bg-white [&>div]:p-4 [&>div]:[overflow-wrap:anywhere]">
      <div>
        {estimate ? <>
          <div className={`${metrics} mb-4`}>
            <span>Preço<strong>{money(estimate.price)}</strong></span>
            <span>Custo{estimate.missing.length ? " parcial" : ""}<strong>{money(estimate.cost)}</strong></span>
            {complete && <>
              <span>Resultado<strong className={estimate.profit < 0 ? "text-danger" : ""}>{money(estimate.profit)}</strong></span>
              <span>Margem<strong className={estimate.margin !== null && estimate.margin < lowMargin * 100 ? "text-danger" : ""}>{percent(estimate.margin)}</strong></span>
              {kept !== undefined && <span>Após comissão de {percent(kept * 100)}<strong className={left < 0 ? "text-danger" : ""}>{money(left)}{estimate.price > 0 && ` · ${percent(left / estimate.price * 100)}`}</strong></span>}
            </>}
          </div>
          {!!estimate.missing.length && <p role="status">Cadastre os ingredientes sem custo para calcular a margem.</p>}
          {rows.map(row => <div key={row.key} className="flex flex-wrap items-center justify-between gap-2.5 border-0 border-b border-solid border-rule py-3">
            <span>{row.name} · {quantityText(row.quantity, row.unit)}{row.packaging && " · levar e entrega"}{row.unitCost !== null && <small className="block text-muted">{roundedUnit(row.unitCost, row.unit)}</small>}</span>
            {row.unitCost !== null ? <span className="text-right"><b>{money(row.unitCost * row.quantity)}</b>{complete && estimate.cost > 0 && <small className="block text-muted">{percent(row.unitCost * row.quantity / estimate.cost * 100)} do custo</small>}</span> : <span className="text-danger">Sem custo</span>}
          </div>)}
        </> : <p>Complete as opções para calcular o custo.</p>}
      </div>
      {/* The recipe on the left grows with each choice. Nothing to tap may stand under it, or it would move away from the finger. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 max-[650px]:row-start-1">
        <div><Typography variant="h2">Personalização</Typography>
          <Options menuItems={items} line={line} hideNotes update={l => setChoices(l.changes)} /></div>
        {extras.length > 0 && <Choices rows={extras} />}
        {estimate && (simulating
      ? <PriceSimulator key={JSON.stringify([source, packed, choices, kept])} name={item.name} price={Math.round(estimate.price * 100)} rows={rows} volume={volume} percent={kept} edit={edit} />
      : <Button variant="contained" color="primary" onClick={() => setSimulating(true)}>Simular preço</Button>)}
      </div>
    </div>
  </div>
}
