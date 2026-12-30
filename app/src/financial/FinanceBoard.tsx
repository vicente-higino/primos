import { HelpButton } from "../help/Help"
import { useState } from "react"
import Button from "@mui/material/Button"
import CreditPanel from "../CreditPanel"
import FinancePanel from "../FinancePanel"
import { useLive } from "../live"
import { useHistoryState } from "../navigation"
import type { Access } from "../permissions"
import ReceivablesPanel from "../ReceivablesPanel"
import { Notice } from "../Shell"
import { FilterButton, FilterGroup, PageHeading, Loading, Empty } from "../ui"
import { useReport } from "../useReport"
import Accounts, { Movements } from "./Accounts"
import Bills, { BillForm, SeriesPanel } from "./Bills"
import { FinanceContext, type Focus, type Section } from "./context"
import type { Lists } from "./model"
import { Closing, History, Reports, Setup } from "./Office"
import Overview from "./Overview"
import { Loans, Staff } from "./People"
import { Orders, Suppliers } from "./Purchases"
import Reconcile from "./Reconcile"
import Margins from "./Profit"
import { BreakEvenPanel, Budget, Cmv, Flow, Forecast, Result } from "./Results"
import { openFinance } from "./sections"


/** `start` is a section asked for by another screen. */
export default function FinanceBoard({ access, start, leave, edit }: { access: Access; start?: { section: Section; focus?: Focus }; leave: (view: "cash" | "stock" | "delivery") => void; edit?: (product: string) => void }) {
  const { online, clock } = useLive(), shown = openFinance(access), keys = shown.flatMap(g => g.sections.map(s => s.key))
  const [chosen, setSection] = useHistoryState<Section>("financeiro", start?.section ?? keys[0], (value): value is Section => keys.some(k => k === value)), section = keys.includes(chosen) ? chosen : keys[0], group = shown.find(g => g.sections.some(s => s.key === section))
  // Each visit to a section is a fresh one, with the filter that led to it.
  const [visit, setVisit] = useState<{ id: number; focus: Focus }>({ id: 0, focus: start?.focus ?? {} }), [refresh, setRefresh] = useState(0), [message, setMessage] = useState(""), [creating, setCreating] = useState(false)
  const day = Math.floor((clock - 3 * 3_600_000) / 86_400_000), { data: lists, failed, problem } = useReport<Lists>("/api/financial/lists", online, refresh, day)
  function open(next: Section, focus: Focus = {}) { if (!keys.includes(next)) return; setVisit({ id: visit.id + 1, focus }); setMessage(""); if (next !== section) { setSection(next); window.scrollTo({ top: 0 }) } }
  if (!section || !group) return <Notice severity="info">Sua função não abre nenhuma parte do Financeiro.</Notice>
  if (!lists) return failed ? <Notice severity="error">{problem || "Falha ao abrir o Financeiro."} <Button onClick={() => setRefresh(refresh + 1)}>Tentar novamente</Button></Notice> : online ? <Loading page>Carregando o Financeiro…</Loading> : <Empty>Aguarde a conexão.</Empty>
  return <FinanceContext value={{ access, lists, refresh, focus: visit.focus, visit: visit.id, open, leave, edit, changed: text => { setRefresh(n => n + 1); if (text) setMessage(text) } }}><div className="mx-auto max-w-[1180px] [overflow-wrap:anywhere] max-[760px]:[&_h2]:text-[1.23rem]">
    <PageHeading title="Financeiro" className="print:hidden" help={<HelpButton place={"finance/" + section} />}>{access["finance.record"] && section !== "pay" && section !== "staff" && <Button variant="contained" color="primary" onClick={() => setCreating(true)}>Nova despesa</Button>}<Button disabled={!online} onClick={() => { setMessage(""); setRefresh(refresh + 1) }}>Atualizar</Button></PageHeading>
    <FilterGroup label="Áreas do Financeiro" className="mb-3 print:hidden">{shown.map(g => <FilterButton key={g.label} pressed={g === group} onClick={() => { if (g !== group) open(g.sections[0].key) }}>{g.label}</FilterButton>)}</FilterGroup>
    {group.sections.length > 1 && <nav aria-label={group.label} className="mb-4 flex flex-wrap gap-x-1 border-0 border-b border-solid border-rule print:hidden">{group.sections.map(s => <Button key={s.key} variant="text" aria-current={s.key === section ? "page" : undefined} className={`rounded-none px-3 ${s.key === section ? "text-accent shadow-[inset_0_-3px_var(--color-accent)]" : "text-muted"}`} onClick={() => open(s.key)}>{s.label}</Button>)}</nav>}
    <div role="status" className="print:hidden">{message && <p className="mb-3 font-semibold text-ok">{message}</p>}</div>
    {!online && <Notice severity="warning">Sem conexão com o servidor. Os números podem estar desatualizados.</Notice>}
    <div key={section + visit.id}>{section === "overview" ? <Overview /> : section === "pay" ? <Bills /> : section === "series" ? <SeriesPanel /> : section === "staff" ? <Staff /> : section === "loans" ? <Loans /> : section === "receive" ? <Bills receivable /> : section === "deposits" ? <ReceivablesPanel refresh={refresh} /> : section === "credit" ? <CreditPanel online={online} refresh={refresh} />
      : section === "accounts" ? <Accounts /> : section === "movements" ? <Movements /> : section === "flow" ? <Flow /> : section === "reconcile" ? <Reconcile /> : section === "orders" ? <Orders /> : section === "suppliers" ? <Suppliers /> : section === "result" ? <Result /> : section === "cmv" ? <Cmv /> : section === "margins" ? <Margins /> : section === "breakeven" ? <BreakEvenPanel /> : section === "budget" ? <Budget /> : section === "forecast" ? <Forecast />
      : section === "sales" ? <FinancePanel refresh={refresh} /> : section === "closing" ? <Closing /> : section === "reports" ? <Reports /> : section === "history" ? <History /> : <Setup />}</div>
    {creating && <BillForm close={() => setCreating(false)} />}
  </div></FinanceContext>
}
