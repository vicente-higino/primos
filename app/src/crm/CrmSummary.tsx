import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import type { Access } from "../permissions"
import { managementPanel, managementRow } from "../styles"
import { money } from "../ticketLabels"
import { useLive } from "../live"
import { useReport } from "../useReport"
import type { CustomerSection, Focus, PromotionSection } from "./context"
import type { Overview } from "./reports"

/** What needs a look in Clientes and Promoções. With nothing in force it takes no room. */
export default function CrmSummary({ access, refresh, open }: { access: Access; refresh: number; open: (section: CustomerSection | PromotionSection, focus?: Focus) => void }) {
  const { online } = useLive(), { data } = useReport<Overview>("/api/crm/overview", online, refresh)
  if (!data) return null
  const rows: [string, string, (CustomerSection | PromotionSection)?][] = []
  if (data.reviews > 0) rows.push(["Casos a conferir", String(data.reviews), "reviews"])
  if (data.campaigns > 0) rows.push(["Campanhas no ar", String(data.campaigns), access["promotions.view"] ? "campaigns" : undefined])
  if (data.couponsToday > 0) rows.push(["Cupons usados hoje", String(data.couponsToday), access["promotions.view"] || access["coupons.manage"] ? "coupons" : undefined])
  if (data.spentMonthCents) rows.push(["Descontos neste mês", money(data.spentMonthCents / 100), "results"])
  if (data.expiringCents > 0) rows.push(["Cashback vencendo em 15 dias", money(data.expiringCents / 100)])
  const m = data.moments, count = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`, sees = access["customers.view"]
  const chances: [string, () => void][] = !m || !sees ? [] : [...(m.late ? [[count(m.late, "cliente demorando para voltar", "clientes demorando para voltar"), () => open("insights")]] : []), ...(m.waiting ? [[count(m.waiting, "cliente aguardando a segunda compra", "clientes aguardando a segunda compra"), () => open("people", { group: "waiting" })]] : []),
    ...(m.pairs ? [[count(m.pairs, "combinação de produtos para avaliar", "combinações de produtos para avaliar"), () => open("opportunities")]] : []), ...(m.combos ? [[count(m.combos, "ideia de combo", "ideias de combo"), () => open("opportunities", { view: "combos" })]] : []), ...(m.results ? [[count(m.results, "campanha com resultados", "campanhas com resultados"), () => open("results", { by: "campaign" })]] : [])] as [string, () => void][]
  const buying = m && sees && m.active > 0
  if (!rows.length && !chances.length && !buying) return null
  return <section className={managementPanel + " mb-[18px]"} aria-labelledby="crm-summary"><Typography variant="h2" id="crm-summary">Clientes e promoções</Typography>
    {buying && <div className={managementRow}><span>Compraram há pouco <b>{m.active.toLocaleString("pt-BR")}</b></span><span>Novos em 30 dias <b>{data.newCustomers.toLocaleString("pt-BR")}</b></span><span>Recuperados em 30 dias <b>{m.recovered.toLocaleString("pt-BR")}</b></span></div>}
    {chances.length > 0 && <div className="flex flex-wrap gap-2 py-3">{chances.map(([label, go]) => <Button key={label} onClick={go}>{label}</Button>)}</div>}
    {rows.map(([label, value, section]) => <div key={label} className={managementRow}><span>{label}</span><span className="flex items-center gap-3"><b>{value}</b>{section && <Button aria-label={"Ver " + label.toLowerCase()} onClick={() => open(section)}>Ver</Button>}</span></div>)}
  </section>
}
