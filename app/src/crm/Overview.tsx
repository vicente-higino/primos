import { percent, reais, Loaded, Panel } from "../financial/parts"
import { useCrm, useData } from "./context"
import { Figure, figures } from "./customerParts"
import type { Overview as Report } from "./reports"

/** The last 30 days in numbers. Each one that has a list behind it opens it. */
export default function Overview() {
  const { access, open } = useCrm(), { data, failed, problem } = useData<Report>("overview")
  const promotions = access["promotions.view"], results = access["promotions.results"]
  return <Loaded what="resumo" data={data} failed={failed} problem={problem}>{o => <div className="grid gap-4">
    <Panel title="Clientes · 30 dias"><div className={figures}>
      <Figure label="Clientes cadastrados" value={o.identified.toLocaleString("pt-BR")} open={() => open("people")} />
      <Figure label="Novos" value={o.newCustomers.toLocaleString("pt-BR")} open={() => open("people", { sort: "recent" })} />
      <Figure label="Voltaram" value={o.returning.toLocaleString("pt-BR")} open={() => open("people", { sort: "recent" })} />
      <Figure label="Sem comprar há 30 dias" value={o.inactive.toLocaleString("pt-BR")} detail={o.segments.inactive ? undefined : "Criar segmento"} open={() => o.segments.inactive ? open("people", { segment: o.segments.inactive }) : open("segments", { suggestion: "Clientes inativos há 30 dias" })} />
      {o.moments && <><Figure label="Demorando para voltar" value={o.moments.late.toLocaleString("pt-BR")} open={() => open("insights")} /><Figure label="Aguardando a segunda compra" value={o.moments.waiting.toLocaleString("pt-BR")} open={() => open("people", { group: "waiting" })} /></>}
      <Figure label="Retenção" value={o.retention === null ? "Poucos dados" : percent(o.retention)} open={access["customers.insights"] ? () => open("insights") : undefined} />
      {access["crm.review"] && <Figure label="Casos a conferir" value={o.reviews} open={() => open("reviews")} />}
    </div></Panel>
    <Panel title="Fidelidade e promoções"><div className={figures}>
      <Figure label="Perto de uma recompensa" value={o.nearReward} open={() => open("loyalty")} />
      <Figure label="Cashback vencendo em 15 dias" value={reais(o.expiringCents)} open={() => open("segments", { suggestion: "Clientes com cashback disponível" })} />
      <Figure label="Campanhas no ar" value={o.campaigns} open={promotions ? () => open("campaigns") : undefined} />
      <Figure label="Cupons usados hoje" value={o.couponsToday} open={promotions ? () => open("coupons") : undefined} />
      {o.spentMonthCents !== null && <Figure label="Descontos neste mês" value={reais(o.spentMonthCents)} open={results ? () => open("results") : undefined} />}
      {o.salesMonthCents !== null && <Figure label="Vendas com promoção neste mês" value={reais(o.salesMonthCents)} open={results ? () => open("results") : undefined} />}
    </div></Panel>
  </div>}</Loaded>
}
