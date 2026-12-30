import type { Access, Permission } from "../permissions.ts"
import type { CustomerSection, PromotionSection } from "./context.ts"

/** Any one of `any` opens it. */
export type Group<Key extends string> = { label: string; sections: { key: Key; label: string; any: Permission[] }[] }

export const customerGroups: Group<CustomerSection>[] = [
  { label: "Visão geral", sections: [{ key: "overview", label: "Visão geral", any: ["customers.view"] }] },
  { label: "Cadastro", sections: [
    { key: "people", label: "Clientes", any: ["customers.view"] },
    { key: "duplicates", label: "Repetidos", any: ["customers.merge"] },
    { key: "sheets", label: "Planilhas", any: ["customers.export"] },
  ] },
  { label: "Segmentos", sections: [{ key: "segments", label: "Segmentos", any: ["customers.view"] }, { key: "tags", label: "Etiquetas", any: ["customers.view"] }] },
  { label: "Indicadores", sections: [{ key: "insights", label: "Indicadores", any: ["customers.insights"] }, { key: "opportunities", label: "Oportunidades", any: ["customers.insights"] }] },
  { label: "Fidelidade", sections: [
    { key: "loyalty", label: "Programas", any: ["customers.view"] },
    { key: "rewards", label: "Recompensas", any: ["customers.view"] },
    { key: "referrals", label: "Indicações", any: ["customers.view"] },
    { key: "loyaltyResults", label: "Resultados", any: ["customers.insights"] },
  ] },
  { label: "Contato", sections: [{ key: "contact", label: "Contato", any: ["customers.consent", "campaigns.manage"] }] },
  { label: "Conferência", sections: [{ key: "reviews", label: "Casos", any: ["crm.review"] }, { key: "history", label: "Alterações", any: ["crm.audit"] }] },
]

export const promotionGroups: Group<PromotionSection>[] = [
  { label: "Promoções", sections: [{ key: "offers", label: "Promoções", any: ["promotions.view"] }, { key: "calendar", label: "Calendário", any: ["promotions.view"] }] },
  { label: "Cupons", sections: [{ key: "coupons", label: "Cupons", any: ["coupons.manage", "promotions.view"] }] },
  { label: "Campanhas", sections: [{ key: "campaigns", label: "Campanhas", any: ["promotions.view", "campaigns.manage"] }] },
  { label: "Simulador", sections: [{ key: "simulator", label: "Simulador", any: ["promotions.view"] }] },
  { label: "Resultados", sections: [{ key: "results", label: "Resultados", any: ["promotions.results"] }] },
  { label: "Limites", sections: [{ key: "limits", label: "Limites", any: ["promotions.override"] }] },
]

/** The groups with the sections this access may open. */
export const openCrm = <Key extends string>(groups: Group<Key>[], access: Access) =>
  groups.map(g => ({ ...g, sections: g.sections.filter(s => s.any.some(p => access[p])) })).filter(g => g.sections.length)
