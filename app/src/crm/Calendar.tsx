import { useState } from "react"
import Button from "@mui/material/Button"
import { dateLabel } from "../finance"
import { addMonths, monthEnd, monthName, monthStart } from "../financial/model"
import { Dialog, Loaded, Panel } from "../financial/parts"
import { addDays } from "../payments"
import { Notice } from "../Shell"
import { ledgerLine } from "../styles"
import { FilterButton, FilterGroup } from "../ui"
import { CampaignCopy } from "./Campaigns"
import { useCrm, useData } from "./context"
import type { CampaignRow, OfferRow } from "./model"
import { DuplicateDialog, standingTone } from "./OfferForm"
import { conditionsOf, standings, type OfferKind, type Promotion } from "./offers"

type Data = { offers: OfferRow[]; campaigns: CampaignRow[]; conflicts: [number, number][]; coupons: { day: string; count: number }[] }
type Period = { startsOn?: string; endsOn?: string }
type View = "month" | "week" | "list"
const views = [["month", "Mês"], ["week", "Semana"], ["list", "Lista"]] as const
const weekdays = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"], kindNames: Partial<Record<OfferKind, string>> = { promotion: "Promoção", reward: "Recompensa", card: "Cartão de selos" }
/** Monday first. */
const weekdayOf = (day: string) => new Date(day).getUTCDay() || 7
const covers = (p: Period, day: string) => (!p.startsOn || p.startsOn <= day) && (!p.endsOn || p.endsOn >= day)
/** Whether a promotion's own weekdays allow this day. */
function allows(offer: OfferRow, day: string) {
  const rules = (offer.definition as Promotion).rules, limit = rules?.all ? conditionsOf(rules).find(c => c.kind === "weekday" && !c.not) : undefined
  return covers(offer.definition as Period, day) && (limit?.kind !== "weekday" || limit.in.includes(weekdayOf(day)))
}
const isBirthday = (o: OfferRow) => o.kind === "promotion" && conditionsOf((o.definition as Promotion).rules).some(c => c.kind === "birthday" || c.kind === "anniversary")
const periodText = ({ startsOn, endsOn }: Period) => startsOn && endsOn ? `${dateLabel(startsOn)} a ${dateLabel(endsOn)}` : startsOn ? "desde " + dateLabel(startsOn) : endsOn ? "até " + dateLabel(endsOn) : "sem data para terminar"

export default function Calendar() {
  const { lists, access, open } = useCrm(), [view, setView] = useState<View>("month"), [at, setAt] = useState(lists.today), [chosen, setChosen] = useState<string>(), [copying, setCopying] = useState<OfferRow>(), [repeating, setRepeating] = useState<CampaignRow>()
  const monday = addDays(at, 1 - weekdayOf(at)), from = view === "week" ? monday : monthStart(at), to = view === "week" ? addDays(monday, 6) : monthEnd(at)
  const { data, failed, problem } = useData<Data>(`calendar?from=${from}&to=${to}`)
  const days = Array.from({ length: Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1 }, (_, i) => addDays(from, i))
  const move = (step: number) => setAt(view === "week" ? addDays(at, 7 * step) : addMonths(monthStart(at), step))

  function offerItem(row: OfferRow) {
    return <div key={row.id} className={ledgerLine + " items-center!"}><span className="min-w-0"><b>{row.name}</b><small className="block text-muted">{isBirthday(row) ? "Aniversário" : kindNames[row.kind]} · {periodText(row.definition as Period)} · <span className={standingTone[row.standing]}>{standings[row.standing]}</span></small></span>
      <span className="flex flex-wrap gap-2">{row.kind === "promotion" && access["promotions.edit"] && <Button onClick={() => setCopying(row)}>Repetir em outro período</Button>}<Button onClick={() => open(row.kind === "promotion" ? "offers" : row.kind === "reward" ? "rewards" : "loyalty", { offer: row.id })}>Abrir</Button></span></div>
  }
  function campaignItem(row: CampaignRow) {
    return <div key={"c" + row.id} className={ledgerLine + " items-center!"}><span className="min-w-0"><b>{row.name}</b><small className="block text-muted">Campanha · {periodText(row)} · <span className={standingTone[row.standing]}>{standings[row.standing]}</span></small></span>
      <span className="flex flex-wrap gap-2">{access["campaigns.manage"] && <Button onClick={() => setRepeating(row)}>Repetir em outro período</Button>}<Button onClick={() => open("campaigns", { campaign: row.id })}>Abrir</Button></span></div>
  }
  function onDay(day: string, all: Data) {
    return { campaigns: all.campaigns.filter(c => covers(c, day)), offers: all.offers.filter(o => allows(o, day)), coupons: all.coupons.find(c => c.day === day)?.count ?? 0,
      starting: [...all.offers.filter(o => (o.definition as Period).startsOn === day), ...all.campaigns.filter(c => c.startsOn === day)], ending: [...all.offers.filter(o => (o.definition as Period).endsOn === day), ...all.campaigns.filter(c => c.endsOn === day)] }
  }
  function dayCell(day: string, all: Data, wide = false) {
    const d = onDay(day, all), active = d.offers.filter(o => o.standing === "active" || o.standing === "scheduled").length, words = [d.campaigns.length && `${d.campaigns.length} ${d.campaigns.length === 1 ? "campanha" : "campanhas"}`, active && `${active} ${active === 1 ? "oferta" : "ofertas"}`, d.starting.length && "começa " + d.starting.map(x => x.name).join(", "), d.ending.length && "termina " + d.ending.map(x => x.name).join(", "), d.coupons && `${d.coupons} ${d.coupons === 1 ? "cupom vence" : "cupons vencem"}`].filter(Boolean)
    return <button key={day} type="button" aria-label={[dateLabel(day), ...words].join(", ")} aria-current={day === lists.today ? "date" : undefined} onClick={() => setChosen(day)}
      className={`flex min-w-0 cursor-pointer flex-col items-start gap-1 rounded-md border border-solid bg-white p-1.5 text-left text-inherit ${wide ? "min-h-20" : "min-h-16 min-[761px]:min-h-24"} ${day === lists.today ? "border-2 border-accent" : "border-rule"}`}>
      <b>{wide ? `${weekdays[weekdayOf(day) - 1]} ${dateLabel(day).slice(0, 5)}` : Number(day.slice(8))}</b>
      {(d.campaigns.length > 0 || active > 0 || d.coupons > 0) && <span className={`flex w-full flex-wrap gap-1 text-[.8rem] ${wide ? "" : "min-[761px]:hidden"}`}>{d.campaigns.length > 0 && <span className="rounded bg-info px-1 text-white">{d.campaigns.length}</span>}{active > 0 && <span className="rounded bg-ok px-1 text-white">{active}</span>}{d.coupons > 0 && <span className="rounded bg-warning px-1 text-white">{d.coupons}</span>}</span>}
      <span className={`w-full min-w-0 text-[.82rem] leading-snug ${wide ? "grid gap-0.5" : "hidden min-[761px]:grid"}`}>{words.slice(0, wide ? 5 : 3).map(w => <span key={String(w)} className={wide ? "" : "truncate"}>{w}</span>)}</span>
    </button>
  }
  return <Panel title="Calendário">
    <div className="mb-4 grid gap-3"><FilterGroup label="Visão">{views.map(([key, name]) => <FilterButton key={key} pressed={view === key} onClick={() => setView(key)}>{name}</FilterButton>)}</FilterGroup>
      <div className="flex flex-wrap items-center gap-2"><Button aria-label={view === "week" ? "Semana anterior" : "Mês anterior"} onClick={() => move(-1)}>←</Button><b className="min-w-[10rem] flex-1 text-center" aria-live="polite">{view === "week" ? `${dateLabel(from)} a ${dateLabel(to)}` : monthName(at)}</b>
        <Button aria-label={view === "week" ? "Próxima semana" : "Próximo mês"} onClick={() => move(1)}>→</Button><Button onClick={() => setAt(lists.today)}>Hoje</Button></div></div>
    <Loaded what="calendário" data={data} failed={failed} problem={problem}>{all => {
      const name = (id: number) => all.offers.find(o => o.id === id)?.name ?? "", tight = all.campaigns.filter(c => c.budget !== null && c.spentCents >= c.budget * 0.8)
      return <div className="grid min-w-0 gap-3">
        {all.conflicts.length > 0 && <Notice severity="warning">Descontos que podem somar no mesmo pedido: {all.conflicts.slice(0, 5).map(([a, b]) => `${name(a)} + ${name(b)}`).join("; ")}{all.conflicts.length > 5 && ` e mais ${all.conflicts.length - 5}`}.</Notice>}
        {tight.map(c => <Notice key={c.id} severity="warning">{c.name}: {c.spentCents >= c.budget! ? "orçamento esgotado." : "mais de 80% do orçamento usado."}</Notice>)}
        {view === "month" ? <div><div aria-hidden className="mb-1 grid grid-cols-7 gap-1 text-center text-[.85rem] text-muted">{weekdays.map(w => <span key={w}>{w}</span>)}</div>
          <div className="grid grid-cols-7 gap-1">{Array.from({ length: weekdayOf(from) - 1 }, (_, i) => <span key={"b" + i} />)}{days.map(day => dayCell(day, all))}</div>
          <p className="mt-2! mb-0! flex flex-wrap gap-x-4 text-[.85rem] min-[761px]:hidden"><span><i aria-hidden className="mr-1 inline-block h-3 w-3 rounded-sm bg-info" />campanhas</span><span><i aria-hidden className="mr-1 inline-block h-3 w-3 rounded-sm bg-ok" />ofertas</span><span><i aria-hidden className="mr-1 inline-block h-3 w-3 rounded-sm bg-warning" />cupons vencendo</span></p></div>
          : view === "week" ? <div className="grid grid-cols-7 gap-2 max-[900px]:grid-cols-1">{days.map(day => dayCell(day, all, true))}</div>
          : <div>{all.campaigns.map(c => campaignItem(c))}{all.offers.map(o => offerItem(o))}{all.coupons.map(c => <div key={c.day} className={ledgerLine}><span>{c.count} {c.count === 1 ? "cupom vence" : "cupons vencem"}</span><b>{dateLabel(c.day)}</b></div>)}{!all.campaigns.length && !all.offers.length && !all.coupons.length && <p>Nada neste mês.</p>}</div>}
        {chosen && (() => { const d = onDay(chosen, all); return <Dialog title={dateLabel(chosen)} close={() => setChosen(undefined)}><div>{d.campaigns.map(c => campaignItem(c))}{d.offers.map(o => offerItem(o))}
          {d.coupons > 0 && <div className={ledgerLine}><span>{d.coupons} {d.coupons === 1 ? "cupom vence" : "cupons vencem"}</span></div>}{!d.campaigns.length && !d.offers.length && !d.coupons && <p>Nada neste dia.</p>}</div></Dialog> })()}
      </div> }}</Loaded>
    {copying && <DuplicateDialog row={copying} close={() => setCopying(undefined)} />}{repeating && <CampaignCopy row={repeating} close={() => setRepeating(undefined)} />}
  </Panel>
}
