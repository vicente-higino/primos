import { useId, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import type { RestaurantOrder } from "./domain"
import { healthWarnings, type HealthView } from "./health"
import { useLive } from "./live"
import { managementAreas, openPages, openStoreTabs, storeGroups, storeLabel, type ManagementPage, type Place } from "./management"
import type { ManagerData } from "./manager"
import { isLate } from "./orderQueue"
import type { Access } from "./permissions"
import { managementPanel } from "./styles"
import { money } from "./ticketLabels"
import { usePolling } from "./usePolling"

export const card = "min-w-0 border-0 border-t-2 border-solid border-current bg-white p-2 pb-2.5 pt-4"
const row = "w-full justify-between gap-3 text-left"

/** One line that opens a section, with what needs attention there. */
export function Entry({ label, detail, note, open, className = "" }: { label: string; detail?: string; note?: string; open: () => void; className?: string }) {
  const id = useId()
  return <Button variant="text" className={`${row} ${className}`} onClick={open} aria-labelledby={id} aria-describedby={detail || note ? `${id}-more` : undefined}>
    <span className="min-w-0">
      <span id={id}>{label}</span>
      {detail && <span className="block text-[.9rem] font-normal text-muted" aria-hidden="true">{detail}</span>}
    </span>
    <span className="flex shrink-0 items-center gap-2.5">
      {note && <span className="text-[.9rem] text-warning" aria-hidden="true">{note}</span>}
      <span aria-hidden="true">›</span>
    </span>
    {(detail || note) && <span id={`${id}-more`} hidden>{[note, detail].filter(Boolean).join(". ")}</span>}
  </Button>
}

function Figure({ label, value, note, tone = "" }: { label: string; value: string; note?: string; tone?: string }) {
  return <div><span className="block text-[.9rem] text-muted">{label}</span><strong className={`block text-[1.35rem] ${tone}`}>{value}</strong>
    {note && <span className="block text-[.9rem] font-semibold text-danger">{note}</span>}</div>
}

/** The day in one line. Hoje has the details. */
function Day({ data, orders, access, open }: { data?: ManagerData; orders: RestaurantOrder[]; access: Access; open: () => void }) {
  const { clock } = useLive()
  const kitchen = orders.filter(o => !o.heldUntil && (o.status === "new" || o.status === "preparing"))
  const late = kitchen.filter(o => isLate(o, clock)).length
  const waiting = orders.filter(o => o.status === "ready" && o.delivery?.state === "waiting").length
  return <section aria-label="Resumo do dia" className={`${managementPanel} mb-5 grid grid-cols-4 items-center gap-4 max-[760px]:grid-cols-2`}>
    <Figure label="Vendas do dia" value={data?.report ? money(data.report.total) : data?.blind ? "Após fechar o caixa" : "…"} tone={data?.report ? "text-ok" : ""} />
    {access["orders.view"] && <>
      <Figure label="Na cozinha" value={kitchen.length + (kitchen.length === 1 ? " pedido" : " pedidos")} note={late ? late + " em atraso" : undefined} />
      <Figure label="Sem entregador" value={waiting + (waiting === 1 ? " entrega" : " entregas")} tone={waiting ? "text-warning" : ""} />
    </>}
    <div><Button onClick={open}>Ver o dia</Button></div>
  </section>
}

type Props = { access: Access; go: (place: Place) => void }

/** First page of Gestão: the day, then every section by area. Phones list the areas and open each on its own page. */
export default function ManagementHome({ access, go, data, orders, refresh }: Props & { data?: ManagerData; orders: RestaurantOrder[]; refresh: number }) {
  const { online } = useLive(), pages = openPages(access)
  const health = usePolling<HealthView>("/api/manager/health", online && pages.includes("Saúde do sistema"), 15_000, refresh)
  const warnings = health.data && !health.failed ? healthWarnings(health.data) : []
  const count = (page: ManagementPage) => page === "Saúde do sistema" ? warnings.length : warnings.filter(w => w.page === page).length
  const note = (n: number) => n ? n + (n === 1 ? " aviso" : " avisos") : undefined
  const areas = managementAreas.map(a => ({ ...a, pages: a.pages.filter(p => pages.includes(p)) })).filter(a => a.pages.length)
  return <>
    {pages.includes("Hoje") && <Day data={data} orders={orders} access={access} open={() => go("Hoje")} />}
    <div role="group" aria-label="Seções da gestão">
      <div className="grid grid-cols-3 items-start gap-[18px] max-[1000px]:grid-cols-2 max-[760px]:hidden">
        {areas.map(a => <section key={a.name} className={card}>
          <Typography variant="h2" className="px-3.5 pb-1 text-[1.2rem]">{a.name}</Typography>
          {a.pages.map(p => <Entry key={p} label={p === "Loja online" ? "Abrir a loja online" : p} note={note(count(p))} open={() => go(p)} />)}
        </section>)}
      </div>
      <div className="grid rounded-md border border-solid border-rule bg-white p-1 min-[761px]:hidden">
        {areas.map(a => <Entry key={a.name} label={a.name} className="min-h-[62px]" note={note(Math.max(...a.pages.map(count)))}
          detail={a.name === "Loja online" ? "Aparência, pedidos e divulgação" : a.pages.join(", ")}
          open={() => go(a.pages.length === 1 ? a.pages[0] : `area/${a.name}`)} />)}
      </div>
    </div>
  </>
}

/** Sections of one area, for phones. */
export function AreaPage({ name, access, go }: Props & { name: string }) {
  const pages = openPages(access)
  return <div role="group" aria-label={name} className={card + " pt-2.5"}>
    {managementAreas.find(a => a.name === name)?.pages.filter(p => pages.includes(p)).map(p => <Entry key={p} label={p} open={() => go(p)} />)}
  </div>
}

/** First page of Loja online. */
export function StoreHome({ access, go }: Props): ReactNode {
  const tabs = openStoreTabs(access)
  return <div role="group" aria-label="Loja online" className="grid grid-cols-3 items-start gap-[18px] max-[1000px]:grid-cols-2 max-[760px]:grid-cols-1 max-[760px]:gap-3">
    {storeGroups.map(g => ({ ...g, tabs: g.tabs.filter(t => tabs.includes(t)) })).filter(g => g.tabs.length).map(g =>
      <section key={g.name} className={`${card} ${g.name ? "" : "col-span-full pt-2.5"}`}>
        {g.name && <Typography variant="h2" className="px-3.5 pb-1 text-[1.2rem]">{g.name}</Typography>}
        {g.tabs.map(t => <Entry key={t} label={storeLabel(t)} detail={t === "status" ? "Abrir, fechar e publicar a loja" : undefined} open={() => go(`store/${t}`)} />)}
      </section>)}
  </div>
}
