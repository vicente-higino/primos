import { useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { request, requestId } from "./api"
import { addDays, buySoon, coverageChoices, daysText, estimateText, horizonDays, lastsText, minimumDays, quantityText, shoppingList, withoutForecast, type Doubt, type Forecast, type ForecastView } from "./forecast"
import { packsText, purchaseLine, type PurchaseStart } from "./financial/purchasing"
import { useLive } from "./live"
import { Notice } from "./Shell"
import type { StockItem } from "./stock"
import { card, ledgerLine, metrics, summaryClass } from "./styles"
import { ChoiceGroup, Empty, FilterButton, FilterGroup, Loading } from "./ui"
import { usePolling } from "./usePolling"

const dayMonth = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit" })
const weekdays = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short" })
const short = (day: string) => dayMonth.format(new Date(day + "T00:00:00Z"))
const dated = (day: string, today: string) => (day === today ? "hoje" : day === addDays(today, 1) ? "amanhã"
  : weekdays.format(new Date(day + "T00:00:00Z")).replace(".", "")) + ", " + short(day)

const capital = (text: string) => text[0].toUpperCase() + text.slice(1)


function shortageText([early, late]: [string | null, string | null], today: string) {
  if (!early) return "Depois de " + short(addDays(today, horizonDays))
  if (!late) return "A partir de " + short(early)
  return early === late ? capital(dated(early, today)) : short(early) + " a " + short(late)
}
/** The suggestion in the supplier's packs, with the total they hold. */
function purchaseText({ purchase, supplier, unit }: Forecast) {
  const packs = purchase!.packs && supplier?.pack ? packsText(purchase!.packs, supplier.pack, unit) : ""
  return (packs && packs + " · ") + quantityText(purchase!.quantity, unit)
}
function riskText(item: Forecast, today: string) {
  if (item.risk === "out") return item.onHand < 0 ? "Saldo negativo" : item.available < 0 ? "Faltam " + quantityText(-item.available, item.unit) + " para pedidos aceitos" : "Acabou"
  if (item.risk === "next") return "Deve faltar no próximo atendimento"
  if (item.risk === "maybe") return "Pode faltar no próximo atendimento"
  if (item.risk === "coverage") return "Pode faltar " + dated(item.projection!.shortage[0]!, today)
  return item.risk === "minimum" ? "No mínimo ou abaixo" : ""
}
function doubtText(doubt: Doubt, item: Forecast) {
  if (doubt === "negative") return "Saldo físico negativo. Conte o estoque."
  if (doubt === "unmapped") return "Fora das receitas atuais."
  if (doubt === "units") return "Receitas também usam " + item.name + " em " + item.otherUnits.join(" e ") + ", sem controle de estoque."
  if (doubt === "adjusted") return "Contagens e saídas manuais de " + quantityText(item.history.adjusted, item.unit) + ". O consumo registrado pode estar errado."
  return "O consumo varia muito de um dia para outro."
}
const stateText = ({ state, history }: Forecast) => state === "unreliable" ? "Estimativa pouco confiável"
  : state === "idle" ? "Sem consumo em " + daysText(history.days) + " de atendimento"
  : state === "insufficient" ? "Dados insuficientes · " + (history.days < minimumDays ? history.days + " de " + minimumDays + " dias de atendimento completos" : "usado em só " + daysText(history.uses)) : ""

function Line({ label, children }: { label: string; children: ReactNode }) {
  return <div className={ledgerLine}><span>{label}</span><b>{children}</b></div>
}

function Explanation({ item }: { item: Forecast }) {
  const { history, projection, purchase, unit } = item
  const exact = (n: number) => quantityText(n, unit), about = (n: number) => "≈ " + estimateText(n, unit)
  return <div className="max-w-[640px] pb-2">
    <Line label="Livre = físico − reservado">{exact(item.onHand)} − {exact(item.reserved)} = {exact(item.available)}</Line>
    {history.from && history.to && <>
      <Line label="Dias de atendimento lidos">{history.days} · {short(history.from)} a {short(history.to)}</Line>
      <Line label="Usado em pedidos e produções, menos devoluções">{exact(history.used)}</Line>
      <Line label="Desperdício e perdas">{exact(history.lost)}</Line>
    </>}
    {history.adjusted > 0 && <Line label="Contagens e saídas manuais, fora do consumo">{exact(history.adjusted)}</Line>}
    {history.spikes.map(spike => <Line key={spike.day} label={"Dia fora do padrão · " + short(spike.day)}>{exact(spike.quantity)}, contado como {exact(spike.counted)}</Line>)}
    {projection && <>
      <Line label="Dia comum · dia forte">{about(projection.rate.typical)} · {about(projection.rate.strong)}</Line>
      <Line label="Ainda hoje, além do usado e reservado">{about(projection.restOfToday)}</Line>
    </>}
    {purchase?.use != null && purchase.until && <Line label={"Consumo previsto até " + short(purchase.until) + " (" + daysText(item.coverage) + (item.lead ? " + " + daysText(item.lead) + " de entrega" : "") + ")"}>{about(purchase.use)}</Line>}
    <Line label="Estoque mínimo">{exact(item.minimum)}</Line>
    {item.incoming > 0 && <Line label="A receber">{exact(item.incoming)}</Line>}
    {purchase && <Line label={(purchase.use === null ? "" : "Previsto + ") + "mínimo − livre" + (item.incoming > 0 ? " − a receber" : "") + purchase.packs ? ", em embalagens inteiras" : ", arredondado para cima"}>{exact(purchase.quantity)}</Line>}
  </div>
}

type Props = {
  version: number
  canBuy: boolean
  items: StockItem[]
  buy: (item: StockItem, forecast: Forecast) => void
  /** Fills one purchase with a supplier's whole list. Missing for whoever buys one ingredient at a time. */
  order?: (start: PurchaseStart) => void
  count: (item: StockItem) => void
  produce: (item: StockItem, batches?: number) => void
}

/** Estimates from the stock ledger, most urgent first. Buttons open the usual forms; nothing is bought or moved here. */
export default function BuySoon({ version, canBuy, items, buy, order, count, produce }: Props) {
  const { online } = useLive()
  const [retry, setRetry] = useState(0)
  const { data, failed } = usePolling<ForecastView>("/api/inventory/forecast", online, 60_000, version + retry)
  const [filter, setFilter] = useState<"soon" | "suppliers" | "unknown" | "all">("soon")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  if (!data) return failed ? <Notice severity="error" action={<Button onClick={() => setRetry(n => n + 1)}>Tentar novamente</Button>}>Não foi possível calcular a previsão.</Notice>
    : online ? <Loading page>Calculando previsão…</Loading> : <Empty>Aguarde a conexão.</Empty>
  const { today } = data
  const groups = shoppingList(data.items)
  const lists = { soon: buySoon(data.items), suppliers: [], unknown: withoutForecast(data.items), all: data.items }
  const list = lists[filter]
  const locked = !online || saving
  async function cover(days: number | null, id?: number) {
    setSaving(true); setError("")
    try {
      await request("/api/inventory", { method: "POST", body: JSON.stringify({ action: "coverage", requestId: requestId(), days, id }) })
      setRetry(n => n + 1)
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao salvar.") }
    finally { setSaving(false) }
  }
  const { untracked, withoutRecipe } = data.gaps
  return <section aria-label="Comprar em breve" className="grid grid-cols-[minmax(0,1fr)] gap-4">
    {failed && <Notice severity="warning">Falha ao atualizar. A previsão pode estar desatualizada.</Notice>}
    {error && <Notice severity="error">{error}</Notice>}
    <ChoiceGroup compact className="max-w-[520px]" label="Comprar para" disabled={locked} value={String(data.coverage)}
      options={coverageChoices.map(days => [String(days), daysText(days)] as const)} change={value => void cover(Number(value))} />
    <FilterGroup label="Previsão">
      <FilterButton pressed={filter === "soon"} count={lists.soon.length} onClick={() => setFilter("soon")}>Comprar</FilterButton>
      <FilterButton pressed={filter === "suppliers"} count={groups.length} onClick={() => setFilter("suppliers")}>Por fornecedor</FilterButton>
      <FilterButton pressed={filter === "unknown"} count={lists.unknown.length} onClick={() => setFilter("unknown")}>Sem previsão</FilterButton>
      <FilterButton pressed={filter === "all"} count={lists.all.length} onClick={() => setFilter("all")}>Todos</FilterButton>
    </FilterGroup>
    {data.next && <p className="m-0 text-muted">Próximo atendimento: {dated(data.next, today)}</p>}
    {filter === "suppliers" && groups.map(({ supplier, items: wanted }) => {
      const last = wanted.flatMap(i => i.orderBy ?? []).sort()[0], name = supplier?.name ?? "Sem fornecedor"
      return <article key={supplier?.id ?? 0} aria-label={name} className={card + " gap-3"}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <Typography variant="h2" className="text-[1.12rem]">{name}{!!supplier?.leadDays && <small className="block font-normal text-muted">Entrega em {daysText(supplier.leadDays)}</small>}</Typography>
          {last && <strong className={last === today ? "text-danger" : "text-warning"}>Pedir até {dated(last, today)}</strong>}
        </div>
        <div>{wanted.map(i => <div key={i.id} className={ledgerLine}><span>{i.name}<small className="block text-muted">{riskText(i, today)}</small></span>
          <b className="text-right">{purchaseText(i)}</b></div>)}</div>
        {order && <Button className="self-start" variant="contained" color="primary" disabled={locked} onClick={() => order({ supplierId: supplier?.id ?? null,
          lines: wanted.map(i => purchaseLine(i.id, i.purchase!.quantity, i.unit, i.supplier?.pack)) })}>Montar compra</Button>}
      </article>
    })}
    {!(filter === "suppliers" ? groups : list).length && <Empty>{!data.items.length ? "Cadastre o saldo físico do primeiro ingrediente."
      : filter === "soon" || filter === "suppliers" ? "Nada para comprar agora." : "Nenhum ingrediente neste filtro."}</Empty>}
    {list.map(item => {
      const { projection, purchase, unit } = item
      const stock = items.find(i => i.id === item.id)
      const urgent = item.risk === "out" || item.risk === "next"
      return <article key={item.id} aria-labelledby={"forecast-" + item.id} className={card + " gap-3"}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <Typography variant="h2" id={"forecast-" + item.id} className="text-[1.12rem]">{item.name}</Typography>
          {item.risk && <strong className={urgent ? "text-danger" : "text-warning"}>{riskText(item, today)}</strong>}
        </div>
        {item.supplier && !item.recipeYield && <div className="text-muted">{item.supplier.name}{item.lead > 0 && " · entrega em " + daysText(item.lead)}{item.risk && item.orderBy && <b> · pedir até {dated(item.orderBy, today)}</b>}</div>}
        {(item.state !== "estimated" || item.doubts.length > 0) && <div className={item.state === "idle" ? "text-muted" : "text-warning"}>
          {stateText(item) && <b>{stateText(item)}</b>}
          {item.doubts.map(doubt => <div key={doubt}>{doubtText(doubt, item)}</div>)}
        </div>}
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <div role="group" aria-label="Estoque registrado"><small className="mb-1 block text-muted">Estoque registrado</small>
            <div className={metrics}>
              <span>Livre<strong className={item.available < 0 ? "text-danger" : ""}>{quantityText(item.available, unit)}</strong></span>
              {item.incoming > 0 && <span>A receber<strong>{quantityText(item.incoming, unit)}</strong></span>}
            </div>
          </div>
          {(projection || purchase) && <div role="group" aria-label="Estimativa"><small className="mb-1 block text-muted">Estimativa</small>
            <div className={metrics}>
              {projection && <>
                <span>Consumo por dia<strong>≈ {estimateText(projection.rate.typical, unit)}</strong></span>
                <span>Dura<strong>{lastsText(projection.lasts)}</strong></span>
                <span>Falta prevista<strong>{shortageText(projection.shortage, today)}</strong></span>
              </>}
              {purchase && <span>{purchase.use === null ? "Até o mínimo" : (item.recipeYield ? "Produzir para " : "Sugestão para ") + daysText(item.coverage)}<strong>{purchaseText(item)}</strong></span>}
            </div>
          </div>}
        </div>
        <div className="flex flex-wrap items-start gap-3">
          {item.doubts.includes("negative") ? <Button disabled={locked || !stock} onClick={() => stock && count(stock)}>Contar</Button>
            : item.recipeYield ? <Button disabled={locked || !stock?.recipe} onClick={() => stock && produce(stock, purchase ? Math.ceil(purchase.quantity / item.recipeYield!) : undefined)}>Produzir</Button>
            : <Button disabled={locked || !stock || !canBuy} onClick={() => stock && buy(stock, item)}>Registrar compra</Button>}
          <details className="min-w-0 open:w-full">
            <summary className={summaryClass}>Como foi calculado</summary>
            <Explanation item={item} />
            <ChoiceGroup compact className="max-w-[560px]" label={"Comprar " + item.name + " para"} disabled={locked} value={item.coverageDays === null ? "general" : String(item.coverageDays)}
              options={[["general", "Padrão"], ...coverageChoices.map(days => [String(days), daysText(days)] as const)]}
              change={value => void cover(value === "general" ? null : Number(value), item.id)} />
          </details>
        </div>
      </article>
    })}
    {!!data.items.length && !canBuy && <p className="m-0">Cadastre um fornecedor ativo para registrar compras.</p>}
    {untracked.length > 0 && <details>
      <summary className={summaryClass}>Fora da previsão · {untracked.length} {untracked.length === 1 ? "ingrediente" : "ingredientes"} de receitas sem controle</summary>
      <p className="[overflow-wrap:anywhere]">{untracked.join(", ")}</p>
    </details>}
    {withoutRecipe.length > 0 && <details>
      <summary className={summaryClass}>Fora da previsão · {withoutRecipe.length} {withoutRecipe.length === 1 ? "produto" : "produtos"} sem receita</summary>
      <p className="[overflow-wrap:anywhere]">{withoutRecipe.join(", ")}</p>
    </details>}
  </section>
}
