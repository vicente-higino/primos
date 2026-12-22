import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import type { BackupsView } from "./backups"
import { useLive } from "./live"
import type { ManagerProps } from "./ManagerPanel"
import { Notice } from "./Shell"
import { permissions } from "./staff"
import { managementPanel, managementRow, summaryClass } from "./styles"
import { timeUntil } from "./ticketLabels"
import { usePolling } from "./usePolling"
import { useStations } from "./useStations"

const warningMinutes = 5

function backupStatus(view: BackupsView) {
  const latest = view.copies.find(copy => copy.kind !== "imported")
  return latest ? new Date(latest.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
    : "Nenhuma cópia local"
}

type Props = ManagerProps & { refresh: number; section: (page: "Impressoras" | "Dados") => void }

export default function Operations({ staff, orders, open, refresh, section }: Props) {
  const { clock, online, lowStock } = useLive()
  const { stations, stationName } = useStations()
  const access = permissions(staff)
  const printers = usePolling<{ problems: number }>("/api/printers/alerts", online && access["printers.manage"], 10000, refresh)
  const backups = usePolling<BackupsView>("/api/data", online && access["data.manage"], 60000, refresh)
  const problems = printers.data?.problems
  const copy = backups.data
  const canKitchen = access["kitchen.view"] && (access["orders.view"] || !access["delivery.own"])
  const kitchen = orders.filter(order => !order.heldUntil && (order.status === "new" || order.status === "preparing"))
  const urgent = kitchen.map(order => ({ order, minutes: timeUntil(order.promisedAt, clock) }))
    .filter(item => item.minutes <= warningMinutes).sort((a, b) => a.minutes - b.minutes)
  const late = urgent.filter(item => item.minutes < 0).length
  const waiting = orders.filter(order => order.status === "ready" && order.delivery?.state === "waiting")
  const assigned = orders.filter(order => order.status === "ready" && order.delivery?.state === "assigned")
  if (!canKitchen && !access["orders.view"] && !access["printers.manage"] && !access["data.manage"]) return null
  return <section aria-label="Operação agora" className={managementPanel + " mb-5"}>
    <Typography variant="h2">Operação agora</Typography>
    {!online && <Notice severity="warning">Sem conexão. Os números podem estar desatualizados.</Notice>}
    {(canKitchen || access["orders.view"]) && <div className="mt-4 grid grid-cols-2 gap-x-8 gap-y-5 border-b border-rule pb-3 max-[760px]:grid-cols-1">
      <div>
        <div className={managementRow}>
          <div><b>Cozinha · {kitchen.length} na fila</b>
            <small>{kitchen.filter(order => order.status === "preparing").length} em preparo</small>
          </div>
          <Button onClick={() => open(canKitchen ? "kitchen" : "orders")}>{canKitchen ? "Ver cozinha" : "Abrir pedidos"}</Button>
        </div>
        <div className="flex flex-wrap gap-x-5 font-semibold">
          <span className={late ? "text-danger" : ""}>Em atraso · {late}</span>
          <span className={urgent.length > late ? "text-warning" : ""}>Prazo em até {warningMinutes} min · {urgent.length - late}</span>
        </div>
        {urgent.slice(0, 3).map(({ order, minutes }) => <div key={order.id} className={managementRow}>
          <span>#{order.number} · {order.stationTasks.filter(task => task.status !== "ready").map(task => stationName(task.station)).join(", ")}</span>
          <b className={minutes < 0 ? "text-danger" : "text-warning"}>{minutes < 0 ? -minutes + " min de atraso" : minutes ? "Em " + minutes + " min" : "Prazo agora"}</b>
        </div>)}
        {urgent.length > 3 && <small>Mais {urgent.length - 3} com prazo próximo ou vencido</small>}
        {late > 0 && <details>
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
            <small>{assigned.length} com motoboy</small>
          </div>
          <Button onClick={() => open("delivery")}>Ver entregas</Button>
        </div>
        <b className={waiting.length ? "text-warning" : ""}>Sem motoboy · {waiting.length}</b>
        {waiting.length > 0 && <small>{waiting.slice(0, 5).map(order => "#" + order.number).join(", ")}{waiting.length > 5 && "…"}</small>}
      </div>}
    </div>}
    {access["orders.view"] && <div className={managementRow}>
      <span className={lowStock ? "font-semibold text-warning" : ""}>Estoque no mínimo ou abaixo · {lowStock} {lowStock === 1 ? "ingrediente" : "ingredientes"}</span>
      {access["stock.manage"] && <Button onClick={() => open("stock")}>Ver estoque</Button>}
    </div>}
    {access["printers.manage"] && <div className={managementRow}>
      <span className={printers.failed || problems ? "font-semibold text-warning" : ""}>Impressões para conferir · {printers.failed || !online ? "Indisponível" : problems ?? "Consultando…"}</span>
      <Button onClick={() => section("Impressoras")}>Ver impressoras</Button>
    </div>}
    {access["data.manage"] && <div className={managementRow}>
      <div>Última cópia local · {!online || backups.failed ? "Indisponível" : copy ? backupStatus(copy) : "Consultando…"}
        {online && !backups.failed && copy?.dailyFailed && <div className="font-semibold text-danger">Falha na cópia diária</div>}
        {online && !backups.failed && copy?.outside?.failed && <div className="font-semibold text-danger">Falha na cópia externa</div>}
      </div>
      <Button onClick={() => section("Dados")}>Ver cópias</Button>
    </div>}
  </section>
}
