import type { Access, Permission } from "../permissions.ts"
import type { Section } from "./context.ts"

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

/** Groups of Financeiro with the sections this access may open. */
export const openFinance = (access: Access) => groups.map(g => ({ ...g, sections: g.sections.filter(s => allowed(access, s)) })).filter(g => g.sections.length)
