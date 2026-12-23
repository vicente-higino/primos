import { useState } from "react"
import { Panel, Submit } from "../financial/parts"
import { formRow } from "../styles"
import { ChoiceGroup } from "../ui"
import { useCommand, useCrm } from "./context"
import { Check, CountInput, MoneyInput, PercentInput } from "./Inputs"
import { everyItem, wholeOrder } from "./offers"
import { ItemPicker } from "./Rules"

export default function Limits() {
  const { lists } = useCrm(), { version } = lists.config
  // Saved elsewhere or here, the form starts again from what is in force.
  return <LimitsForm key={version} />
}
function LimitsForm() {
  const { lists } = useCrm(), command = useCommand(), [c, setConfig] = useState(lists.config)
  const set = (part: Partial<typeof c>) => setConfig({ ...c, ...part }), guard = (part: Partial<typeof c.guard>) => set({ guard: { ...c.guard, ...part } }), rfm = (part: Partial<typeof c.rfm>) => set({ rfm: { ...c.rfm, ...part } })
  const issue = c.rfm.stale <= c.rfm.recent ? "“Sumido” precisa de mais dias que “comprou há pouco”." : !c.activeDays || !c.recoveredDays || c.rfm.days < 30 || c.rfm.often < 2 || c.rfm.minimum < 5 ? "Complete os números das análises." : ""
  function save() {
    const { cashbackPolicy: _policy, version, ...values } = c, { exclude, ...rest } = c.guard
    void command.send("settings", { ...values, version, guard: { ...rest, ...(exclude && !wholeOrder(exclude) ? { exclude } : {}) } }, undefined, "Limites salvos.")
  }
  return <form noValidate className="grid min-w-0 gap-4" onSubmit={e => { e.preventDefault(); if (!issue) save() }}>
    <Panel title="Proteção dos pedidos"><div className="grid min-w-0 gap-4"><div className={formRow}><PercentInput label="Desconto máximo por pedido" value={c.guard.maxPercent} change={v => guard({ maxPercent: v || undefined })} /><MoneyInput label="Desconto máximo por pedido" value={c.guard.maxCents} change={v => guard({ maxCents: v || undefined })} />
      <MoneyInput label="Pedido mínimo para promoções" value={c.guard.minCents} change={v => guard({ minCents: v || undefined })} /><MoneyInput label="Orçamento diário de promoções" value={c.dailyBudget ?? undefined} change={v => set({ dailyBudget: v || null })} /></div>
      <ItemPicker label="Itens que nunca recebem desconto" all="Nenhum" value={c.guard.exclude ?? everyItem} change={exclude => guard({ exclude })} /></div></Panel>
    <Panel title="Margem"><div className="grid min-w-0 gap-4"><PercentInput label="Margem mínima depois dos ingredientes" value={c.marginPercent ?? undefined} change={v => set({ marginPercent: v ?? null })} />
      {c.marginPercent !== null && <ChoiceGroup label="Abaixo da margem" value={c.marginHard ? "hard" : "warn"} options={[["warn", "Só avisar ao criar"], ["hard", "Não aplicar no pedido"]]} change={v => set({ marginHard: v === "hard" })} />}</div></Panel>
    <Panel title="Desconto da equipe"><PercentInput label="Até quanto sem outra aprovação" zero value={c.manualPercent} change={v => set({ manualPercent: v ?? 0 })} /></Panel>
    <Panel title="Recibo"><div className="grid"><Check label="Mostrar o nome das ofertas" value={c.printOffers} change={printOffers => set({ printOffers })} /><Check label="Mostrar pontos do pedido e saldo" value={c.printPoints} change={printPoints => set({ printPoints })} /></div></Panel>
    <Panel title="Análises de clientes"><div className={formRow}><CountInput label="Ativo: comprou nos últimos dias" required least={1} most={365} value={c.activeDays} change={v => set({ activeDays: v ?? 0 })} /><CountInput label="Recuperado: voltou depois de quantos dias" required least={1} most={730} value={c.recoveredDays} change={v => set({ recoveredDays: v ?? 0 })} />
      <CountInput label="Grupos: período em dias" required least={30} most={1095} value={c.rfm.days} change={v => rfm({ days: v ?? 0 })} /><CountInput label="Comprou há pouco: até quantos dias" required least={1} most={365} value={c.rfm.recent} change={v => rfm({ recent: v ?? 0 })} />
      <CountInput label="Sumido: mais de quantos dias" required least={2} most={730} value={c.rfm.stale} change={v => rfm({ stale: v ?? 0 })} /><CountInput label="Compra sempre: a partir de quantas compras" required least={2} most={1000} value={c.rfm.often} change={v => rfm({ often: v ?? 0 })} />
      <MoneyInput label="Gasta bem: a partir de" value={c.rfm.spentCents} change={v => rfm({ spentCents: v ?? 0 })} /><CountInput label="Mínimo de clientes para formar grupos" required least={5} most={1000} value={c.rfm.minimum} change={v => rfm({ minimum: v ?? 0 })} />
      <CountInput label="Mensagens por cliente no mês, no futuro" zero most={31} value={c.maxMessagesPerMonth} change={v => set({ maxMessagesPerMonth: v ?? 0 })} /></div></Panel>
    <Submit error={command.error || issue} busy={command.busy} disabled={command.blocked || !!issue}>Salvar limites</Submit>
  </form>
}
