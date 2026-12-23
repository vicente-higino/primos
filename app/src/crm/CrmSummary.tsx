import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import type { Access } from "../permissions"
import { managementPanel, managementRow } from "../styles"
import { money } from "../ticketLabels"
import { useLive } from "../live"
import { useReport } from "../useReport"
import type { CustomerSection, PromotionSection } from "./context"
import type { Overview } from "./reports"

/** What needs a look in Clientes and Promoções. With nothing in force it takes no room. */
export default function CrmSummary({ access, refresh, open }: { access: Access; refresh: number; open: (section: CustomerSection | PromotionSection) => void }) {
  const { online } = useLive(), { data } = useReport<Overview>("/api/crm/overview", online, refresh)
  if (!data) return null
  const rows: [string, string, (CustomerSection | PromotionSection)?][] = []
  if (data.reviews > 0) rows.push(["Casos a conferir", String(data.reviews), "reviews"])
  if (data.campaigns > 0) rows.push(["Campanhas no ar", String(data.campaigns), access["promotions.view"] ? "campaigns" : undefined])
  if (data.couponsToday > 0) rows.push(["Cupons usados hoje", String(data.couponsToday), access["promotions.view"] || access["coupons.manage"] ? "coupons" : undefined])
  if (data.spentMonthCents) rows.push(["Descontos neste mês", money(data.spentMonthCents / 100), "results"])
  if (data.expiringCents > 0) rows.push(["Cashback vencendo em 15 dias", money(data.expiringCents / 100)])
  if (!rows.length) return null
  return <section className={managementPanel + " mb-[18px]"} aria-labelledby="crm-summary"><Typography variant="h2" id="crm-summary">Clientes e promoções</Typography>
    {rows.map(([label, value, section]) => <div key={label} className={managementRow}><span>{label}</span><span className="flex items-center gap-3"><b>{value}</b>{section && <Button aria-label={"Ver " + label.toLowerCase()} onClick={() => open(section)}>Ver</Button>}</span></div>)}
  </section>
}
