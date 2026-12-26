import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { atNextService, buySoon, withoutForecast, type ForecastView } from "./forecast"
import { healthWarnings, type HealthView } from "./health"
import { useLive } from "./live"
import type { ManagerProps } from "./ManagerPanel"
import { Notice } from "./Shell"
import { permissions } from "./staff"
import { financialDate } from "./finance"
import { daysUntil, expirySoonDays, expiryText } from "./stock"
import { managementPanel, managementRow, summaryClass } from "./styles"
import { timeUntil, warningMinutes } from "./ticketLabels"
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

type Props = ManagerProps & { refresh: number; section: (page: "Impressoras" | "Dados" | "Diagnóstico") => void }

export default function Operations({ staff, orders, open, refresh, section }: Props) {
  const { clock, online, lowStock, paper } = useLive()
  const { stations, stationName } = useStations()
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
  const kitchen = orders.filter(order => !order.heldUntil && (order.status === "new" || order.status === "preparing"))
  const urgent = kitchen.map(order => ({ order, minutes: timeUntil(order.promisedAt, clock) }))
    .filter(item => item.minutes <= warningMinutes).sort((a, b) => a.minutes - b.minutes)
  const late = urgent.filter(item => item.minutes < 0).length
  const waiting = orders.filter(order => order.status === "ready" && order.delivery?.state === "waiting")
  const assigned = orders.filter(order => order.status === "ready" && order.delivery?.state === "assigned")
  if (!canKitchen && !access["orders.view"] && !canHealth) return null
  return <section aria-label="Operação agora" className={managementPanel + " mb-5"}>
    <Typography variant="h2">Operação agora</Typography>
    {!online && <Notice severity="warning">Sem conexão. Os números podem estar desatualizados.</Notice>}
    {(canKitchen || access["orders.view"]) && <div className="mt-4 grid grid-cols-2 gap-x-8 gap-y-5 border-b border-rule pb-3 max-[760px]:grid-cols-1">
      <div>
        <div className={managementRow}>
          <div><b>Cozinha · {kitchen.length} na fila</b>
            {!paper && <small>{kitchen.filter(order => order.status === "preparing").length} em preparo</small>}
          </div>
          <Button onClick={() => open(canKitchen ? "kitchen" : "orders")}>{canKitchen ? "Ver cozinha" : "Abrir pedidos"}</Button>
        </div>
        <div className="flex flex-wrap gap-x-5 font-semibold">
          <span className={late ? "text-danger" : ""}>Em atraso · {late}</span>
          <span className={urgent.length > late ? "text-warning" : ""}>Prazo em até {warningMinutes} min · {urgent.length - late}</span>
        </div>
        {urgent.slice(0, 3).map(({ order, minutes }) => <div key={order.id} className={managementRow}>
          <span>#{order.number}{!paper && " · " + order.stationTasks.filter(task => task.status !== "ready").map(task => stationName(task.station)).join(", ")}</span>
          <b className={minutes < 0 ? "text-danger" : "text-warning"}>{minutes < 0 ? -minutes + " min de atraso" : minutes ? "Em " + minutes + " min" : "Prazo agora"}</b>
        </div>)}
        {urgent.length > 3 && <small>Mais {urgent.length - 3} com prazo próximo ou vencido</small>}
        {late > 0 && !paper && <details>
          <summary className={summaryClass}>Tarefas em atraso por estação</summary>
          {stations.map(station => {
            const tasks = urgent.filter(({ minutes, order }) => minutes < 0 &&
              order.stationTasks.some(task => task.station === station && task.status !== "ready"))
            return tasks.length > 0 && <div className={managementRow} key={station}>
              <span>{stationName(station)} ({tasks.length})</span>
              <b>#{tasks[0].order.number} · {-tasks[0].minutes} min</b>
            </div>
          })}
        </details>}
      </div>
      {access["orders.view"] && <div>
        <div className={managementRow}>
          <div><b>Entregas prontas · {waiting.length + assigned.length}</b>
            <small>{assigned.length} com entregador</small>
          </div>
          <Button onClick={() => open("delivery")}>Ver entregas</Button>
        </div>
        <b className={waiting.length ? "text-warning" : ""}>Sem entregador · {waiting.length}</b>
        {waiting.length > 0 && <small>{waiting.slice(0, 5).map(order => "#" + order.number).join(", ")}{waiting.length > 5 && "…"}</small>}
      </div>}
    </div>}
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
