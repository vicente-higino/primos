import { useMemo } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { atNextService, buySoon, withoutForecast, type ForecastView } from "./forecast"
import { healthWarnings, type HealthView } from "./health"
import { attention, kitchenTotals, needsHelp, readyWait, stationLoads } from "./kitchenFlow"
import { useLive } from "./live"
import type { ManagerProps } from "./ManagerPanel"
import { Notice } from "./Shell"
import { permissions } from "./staff"
import { financialDate } from "./finance"
import { packingStation } from "./stations"
import { daysUntil, expirySoonDays, expiryText } from "./stock"
import { managementPanel, managementRow } from "./styles"
import { duration, lateLabel, soonLabel } from "./ticketLabels"
import { usePolling } from "./usePolling"
import { useStations } from "./useStations"

function backupStatus(latest: string | null) {
  return latest ? new Date(latest).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "Nenhuma cópia local"
}

/** Estimated shortages, apart from the recorded balances in the row above. */
function StockForecast({ view, failed, open }: { view?: ForecastView; failed: boolean; open: () => void }) {
  const next = view ? atNextService(view.items) : [], soon = view ? buySoon(view.items).length : 0
  const unknown = view ? withoutForecast(view.items).length : 0
  return <div className={managementRow}>
    <div><span className={failed || next.length ? "font-semibold text-warning" : ""}>Comprar em breve · {failed ? "Indisponível" : !view ? "Consultando…"
      : next.length ? next.length + (next.length === 1 ? " pode faltar" : " podem faltar") + " no próximo atendimento" : soon + (soon === 1 ? " ingrediente" : " ingredientes")}</span>
      {!failed && next.length > 0 && <small>{next.slice(0, 3).map(item => item.name).join(", ")}{next.length > 3 && " e mais " + (next.length - 3)}</small>}
      {!failed && unknown > 0 && <small>{unknown} sem previsão</small>}
    </div>
    <Button onClick={open}>Ver previsão</Button>
  </div>
}

/** Goods with a date close or past. Dates are optional, so without one there is no line. */
function Expiring({ view, today, open }: { view?: ForecastView; today: string; open: () => void }) {
  // One line for each ingredient, with its oldest date.
  const soon = (view?.expiries ?? []).filter((e, at, all) => daysUntil(e.on, today) <= expirySoonDays && all.findIndex(other => other.id === e.id) === at)
  if (!soon.length) return null
  const past = soon.some(e => daysUntil(e.on, today) <= 0)
  return <div className={managementRow}>
    <div><span className={"font-semibold " + (past ? "text-danger" : "text-warning")}>Validade · {soon.length} {soon.length === 1 ? "ingrediente vencendo" : "ingredientes vencendo"}</span>
      <small>{soon.slice(0, 3).map(e => e.name + " · " + expiryText(e.on, today).toLowerCase()).join(", ")}{soon.length > 3 && " e mais " + (soon.length - 3)}</small>
    </div>
    <Button onClick={open}>Ver validades</Button>
  </div>
}

const line = "min-h-[52px] w-full justify-between gap-3 border-0 border-t border-solid border-rule rounded-none px-1 py-2 text-left leading-snug"
const stacked = " max-[1000px]:flex-col max-[1000px]:items-start max-[1000px]:gap-0"
/** Rows of what needs attention before the rest is only counted. */
const listed = 6

/** The kitchen and the finished orders as they are now, from the live list. Every row opens where it is solved. */
function Now({ orders, open, kitchen, listed: sees }: Pick<ManagerProps, "orders" | "open"> & { /** May open Cozinha. */ kitchen: boolean; /** May open Pedidos and Entregas. */ listed: boolean }) {
  const { clock, paper } = useLive()
  const { stations, stationName } = useStations()
  const totals = useMemo(() => kitchenTotals(orders, clock), [orders, clock])
  // On paper nobody says what each station finished, so only orders are shown.
  const loads = useMemo(() => paper ? [] : stationLoads(orders, stations, clock).filter(load => load.waiting + load.preparing + load.blocked), [paper, orders, stations, clock])
  const help = needsHelp(loads)
  const urgent = useMemo(() => attention(orders, clock, stationName, paper).filter(item => sees || item.order.status !== "ready"), [orders, clock, stationName, paper, sees])
  const waits = sees ? orders.flatMap(order => readyWait(order, clock) ?? []) : []
  const [free, assigned, pickups] = [waits.filter(w => w.step === "courier"), waits.filter(w => w.step === "leave" || w.step === "payment"), waits.filter(w => w.step === "pickup")].map(list => list.length)
  const oldest = Math.max(0, ...waits.map(wait => wait.minutes ?? 0))
  return <div className={`mt-4 grid items-start gap-x-8 gap-y-5 border-b border-rule pb-4 max-[760px]:grid-cols-1 ${paper ? "grid-cols-1" : "grid-cols-2"}`}>
    <div>
      <div className={managementRow}>
        <div><b>Cozinha · {totals.active} {totals.active === 1 ? "pedido ativo" : "pedidos ativos"}</b>
          {!paper && <small>{totals.preparing} em preparo{totals.single > 0 && ` · ${totals.single} ${totals.single === 1 ? "aguarda" : "aguardam"} só uma estação`}</small>}
        </div>
        <Button onClick={() => open(kitchen ? "kitchen" : "orders")}>{kitchen ? "Ver cozinha" : "Abrir pedidos"}</Button>
      </div>
      <div className="flex flex-wrap gap-x-5 pb-3 font-semibold">
        <span className={totals.late ? "text-danger" : ""}>{lateLabel(totals.late)}</span>
        <span className={totals.soon ? "text-warning" : ""}>{soonLabel(totals.soon)}</span>
      </div>
      {loads.length > 0 && <ul aria-label="Estações agora" className="p-0">
        {loads.map(load => {
          const content = <><span className="min-w-0"><b>{stationName(load.station)}</b>{" "}{load.station === help && <b className="ml-1 rounded bg-[#fbe3c4] px-1.5 py-0.5 text-[.86rem] text-[#6e3505]">Precisa de ajuda</b>}
            <span className="block font-normal text-muted">{load.station === packingStation
              ? [load.waiting && `${load.waiting} para embalar`, load.preparing && `${load.preparing} embalando`, load.blocked && `${load.blocked} aguardando outras estações`].filter(Boolean).join(" · ")
              : [load.waiting && `${load.waiting} na fila`, load.preparing && `${load.preparing} em preparo`, load.only && `${load.only} ${load.only === 1 ? "aguarda" : "aguardam"} só ela`].filter(Boolean).join(" · ")}</span></span>
            {load.late + load.soon > 0 && <span className="flex shrink-0 flex-col max-[1000px]:flex-row max-[1000px]:gap-x-3 min-[1001px]:text-right">{load.late > 0 && <b className="block text-danger">{lateLabel(load.late)}</b>}{load.soon > 0 && <span className="block text-warning">{soonLabel(load.soon)}</span>}</span>}</>
          return <li key={load.station}>{kitchen ? <Button variant="text" className={line + stacked} onClick={() => open("kitchen", undefined, load.station)}>{content}</Button>
            : <div className={line + stacked + " flex items-center"}>{content}</div>}</li>
        })}
      </ul>}
    </div>
    {/* On a phone the orders to look at come before the list of stations. */}
    <div className="max-[760px]:order-first">
      {sees && <div className={managementRow}>
        <div><b>Prontos aguardando · {waits.length}</b>
          <small className={free ? "font-semibold text-warning!" : ""}>{free} sem entregador</small>
          <small>{assigned} aguardando saída · {pickups} para retirada</small>
          {oldest > 0 && <small>Mais antigo há {duration(oldest)}</small>}
        </div>
        <Button onClick={() => open("delivery")}>Ver entregas</Button>
      </div>}
      {urgent.length > 0 && <section aria-label="Precisam de atenção" className="pt-3">
        <Typography variant="h3" className="pb-2 text-[1.05rem] font-bold">Precisam de atenção · {urgent.length}</Typography>
        <ul className="p-0">{urgent.slice(0, listed).map(({ order, tone, title, detail, place }) => {
          const content = <span className="min-w-0"><b className="mr-1">#{order.number}</b>{" "}<b className={tone === "danger" ? "text-danger" : "text-warning"}>{title}</b>
            {detail && <span className="block font-normal text-ink">{detail}</span>}</span>
          return <li key={order.id}>{sees ? <Button variant="text" className={line} onClick={() => open(place, undefined, "#" + order.number)}>{content}<span aria-hidden="true">›</span></Button>
            : <div className={line + " flex items-center"}>{content}</div>}</li>
        })}</ul>
        {urgent.length > listed && <small>Mais {urgent.length - listed} com atraso, prazo próximo ou espera longa</small>}
      </section>}
    </div>
  </div>
}

type Props = ManagerProps & { refresh: number; section: (page: "Impressoras" | "Dados" | "Diagnóstico") => void }

export default function Operations({ staff, orders, open, refresh, section }: Props) {
  const { clock, online, lowStock, seenAt } = useLive()
  const access = permissions(staff)
  const canHealth = access["devices.manage"] || access["printers.manage"] || access["data.manage"]
  // One read for screens, printers and copies.
  const health = usePolling<HealthView>("/api/manager/health", online && canHealth, 15_000, refresh)
  const unavailable = health.failed || !online
  const forecast = usePolling<ForecastView>("/api/inventory/forecast", online && access["stock.manage"], 60_000, refresh)
  const warnings = health.data ? healthWarnings(health.data) : undefined
  const printing = health.data?.printing
  const problems = printing ? printing.failed + printing.uncertain + printing.retry : undefined
  const copy = health.data?.data?.backups
  const canKitchen = access["kitchen.view"] && (access["orders.view"] || !access["delivery.own"])
  if (!canKitchen && !access["orders.view"] && !canHealth) return null
  return <section aria-label="Operação agora" className={managementPanel + " mb-5"}>
    <Typography variant="h2">Operação agora</Typography>
    {!online && <Notice severity="warning">Sem conexão. Números{!!seenAt && " das " + new Date(seenAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}, podem estar desatualizados.</Notice>}
    {(canKitchen || access["orders.view"]) && <Now orders={orders} open={open} kitchen={canKitchen} listed={access["orders.view"]} />}
    {access["orders.view"] && <div className={managementRow}>
      <span className={lowStock ? "font-semibold text-warning" : ""}>Estoque no mínimo ou abaixo · {lowStock} {lowStock === 1 ? "ingrediente" : "ingredientes"}</span>
      {access["stock.manage"] && <Button onClick={() => open("stock")}>Ver estoque</Button>}
    </div>}
    {access["orders.view"] && access["stock.manage"] && <StockForecast view={forecast.data} failed={forecast.failed || !online} open={() => open("stock", "Comprar em breve")} />}
    {access["orders.view"] && access["stock.manage"] && !forecast.failed && <Expiring view={forecast.data} today={financialDate(clock)} open={() => open("stock", "Vencendo")} />}
    {canHealth && <div className={managementRow}>
      <span className={unavailable || warnings?.length ? "font-semibold text-warning" : ""}>Diagnóstico · {unavailable ? "Indisponível" : !warnings ? "Consultando…"
        : !warnings.length ? "Nenhum aviso" : warnings.length === 1 ? warnings[0].text : warnings.length + " avisos"}</span>
      <Button onClick={() => section("Diagnóstico")}>Ver diagnóstico</Button>
    </div>}
    {access["printers.manage"] && <div className={managementRow}>
      <span className={health.failed || problems ? "font-semibold text-warning" : ""}>Impressões para conferir · {unavailable ? "Indisponível" : problems ?? "Consultando…"}</span>
      <Button onClick={() => section("Impressoras")}>Ver impressoras</Button>
    </div>}
    {access["data.manage"] && <div className={managementRow}>
      <div>Última cópia local · {unavailable || copy === "unavailable" ? "Indisponível" : copy ? backupStatus(copy.latest) : "Consultando…"}
        {!unavailable && copy && copy !== "unavailable" && copy.dailyFailed && <div className="font-semibold text-danger">Falha na cópia diária</div>}
        {!unavailable && copy && copy !== "unavailable" && copy.outside?.failed && <div className="font-semibold text-danger">Falha na cópia externa</div>}
      </div>
      <Button onClick={() => section("Dados")}>Ver cópias</Button>
    </div>}
  </section>
}
