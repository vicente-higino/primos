import { useState } from "react"
import Button from "@mui/material/Button"
import CreditPanel from "../CreditPanel"
import FinancePanel from "../FinancePanel"
import { useLive } from "../live"
import { useHistoryState } from "../navigation"
import type { Access, Permission } from "../permissions"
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
import { BreakEvenPanel, Budget, Cmv, Flow, Forecast, Margins, Result } from "./Results"

type Entry = { key: Section; label: string; any?: Permission[]; all?: Permission[] }
const groups: { label: string; sections: Entry[] }[] = [
  { label: "Resumo", sections: [{ key: "overview", label: "Resumo", all: ["finance.view"] }] },
  { label: "A pagar", sections: [{ key: "pay", label: "Contas", all: ["finance.view"] }, { key: "series", label: "Recorrentes", all: ["finance.view"] }, { key: "staff", label: "Pessoal", all: ["finance.personnel"] }, { key: "loans", label: "Empréstimos e sócios", any: ["finance.loans", "finance.owners"] }] },
  { label: "A receber", sections: [{ key: "receive", label: "Contas", all: ["finance.view"] }, { key: "deposits", label: "Repasses", all: ["payments.reconcile"] }, { key: "credit", label: "Fiado", any: ["credit.view", "credit.manage"] }] },
  { label: "Dinheiro", sections: [{ key: "accounts", label: "Contas financeiras", all: ["finance.balances"] }, { key: "movements", label: "Movimentações", all: ["finance.balances"] }, { key: "flow", label: "Fluxo de caixa", all: ["finance.view", "finance.balances"] }, { key: "reconcile", label: "Conciliação", all: ["finance.reconcile"] }] },
  { label: "Compras", sections: [{ key: "orders", label: "Pedidos", all: ["finance.purchases"] }, { key: "suppliers", label: "Fornecedores", any: ["finance.suppliers", "finance.purchases"] }] },
  { label: "Resultados", sections: [{ key: "result", label: "DRE", all: ["finance.results"] }, { key: "cmv", label: "Custos e CMV", all: ["finance.costs"] }, { key: "margins", label: "Rentabilidade", all: ["finance.results"] }, { key: "breakeven", label: "Ponto de equilíbrio", all: ["finance.results"] }, { key: "budget", label: "Metas", all: ["finance.budgets"] }, { key: "forecast", label: "Projeções", all: ["finance.results", "finance.balances"] }, { key: "sales", label: "Vendas", all: ["reports.view"] }] },
  { label: "Fechamento", sections: [{ key: "closing", label: "Mês", any: ["finance.close", "finance.reopen"] }, { key: "reports", label: "Relatórios", all: ["finance.export"] }, { key: "history", label: "Histórico", all: ["finance.audit"] }, { key: "setup", label: "Configurações", any: ["finance.accounts", "finance.budgets"] }] },
]
const allowed = (access: Access, e: Entry) => (!e.all || e.all.every(p => access[p])) && (!e.any || e.any.some(p => access[p]))

/** `start` is a section asked for by another screen. */
export default function FinanceBoard({ access, start, leave }: { access: Access; start?: { section: Section; focus?: Focus }; leave: (view: "cash" | "stock" | "delivery") => void }) {
  const { online, clock } = useLive(), shown = groups.map(g => ({ ...g, sections: g.sections.filter(s => allowed(access, s)) })).filter(g => g.sections.length), keys = shown.flatMap(g => g.sections.map(s => s.key))
  const [chosen, setSection] = useHistoryState<Section>("financeiro", start?.section ?? keys[0], (value): value is Section => keys.some(k => k === value)), section = keys.includes(chosen) ? chosen : keys[0], group = shown.find(g => g.sections.some(s => s.key === section))
  // Each visit to a section is a fresh one, with the filter that led to it.
  const [visit, setVisit] = useState<{ id: number; focus: Focus }>({ id: 0, focus: start?.focus ?? {} }), [refresh, setRefresh] = useState(0), [message, setMessage] = useState(""), [creating, setCreating] = useState(false)
  const day = Math.floor((clock - 3 * 3_600_000) / 86_400_000), { data: lists, failed, problem } = useReport<Lists>("/api/financial/lists", online, refresh, day)
  function open(next: Section, focus: Focus = {}) { if (!keys.includes(next)) return; setVisit({ id: visit.id + 1, focus }); setMessage(""); if (next !== section) { setSection(next); window.scrollTo({ top: 0 }) } }
  if (!section || !group) return <Notice severity="info">Sua função não abre nenhuma parte do Financeiro.</Notice>
  if (!lists) return failed ? <Notice severity="error">{problem || "Falha ao abrir o Financeiro."} <Button onClick={() => setRefresh(refresh + 1)}>Tentar novamente</Button></Notice> : online ? <Loading page>Carregando o Financeiro…</Loading> : <Empty>Aguarde a conexão.</Empty>
  return <FinanceContext value={{ access, lists, refresh, focus: visit.focus, open, leave, changed: text => { setRefresh(n => n + 1); if (text) setMessage(text) } }}><div className="mx-auto max-w-[1180px] [overflow-wrap:anywhere] max-[760px]:[&_h2]:text-[1.23rem]">
    <PageHeading title="Financeiro" className="print:hidden">{access["finance.record"] && section !== "pay" && section !== "staff" && <Button variant="contained" color="primary" onClick={() => setCreating(true)}>Nova despesa</Button>}<Button disabled={!online} onClick={() => { setMessage(""); setRefresh(refresh + 1) }}>Atualizar</Button></PageHeading>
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
