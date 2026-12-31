import type { Access, Permission } from "./permissions.ts"
import { permissionList } from "./permissions.ts"
import { settingGroups, type ServiceId } from "./settings.ts"

/** Sections of Gestão. Any one of the permissions opens it. */
const needs = {
  Hoje: ["reports.view"], Vendas: ["reports.view"], Turnos: ["reports.view"], Tempos: ["reports.view"],
  "Loja online": permissionList.filter(p => p.startsWith("store.")),
  "Formas de pagamento": ["payments.manage"], "Pagamentos online": ["payments.manage", "payments.reconcile"], Repasses: ["payments.reconcile"], Fiado: ["credit.view", "credit.manage"],
  Equipe: ["staff.manage"], Funções: ["staff.manage"], Dispositivos: ["devices.manage"], Registro: ["audit.view"],
  Estações: ["stations.manage"], Impressoras: ["printers.manage"],
  Integrações: ["settings.manage"], Dados: ["data.manage"], "Diagnóstico": ["devices.manage", "printers.manage", "data.manage"],
} as const satisfies Record<string, readonly Permission[]>
export type ManagementPage = keyof typeof needs

/** How the home page groups the sections. Hoje has its own summary there instead of a card. */
export const managementAreas: readonly { name: string; pages: readonly ManagementPage[] }[] = [
  { name: "Relatórios", pages: ["Vendas", "Turnos", "Tempos"] },
  { name: "Loja online", pages: ["Loja online"] },
  { name: "Pagamentos", pages: ["Formas de pagamento", "Pagamentos online", "Repasses", "Fiado"] },
  { name: "Equipe e acesso", pages: ["Equipe", "Funções", "Dispositivos", "Registro"] },
  { name: "Cozinha e impressão", pages: ["Estações", "Impressoras"] },
  { name: "Sistema", pages: ["Integrações", "Dados", "Diagnóstico"] },
]

export const openPages = (access: Access) => (Object.keys(needs) as ManagementPage[]).filter(name => needs[name].some(p => access[p]))

/** Parts of Gestão → Loja online, in the groups its first page shows. */
export const storeGroups = [
  { name: "", tabs: ["status"] },
  { name: "Aparência", tabs: ["identity", "content", "photos", "drawings"] },
  { name: "Cardápio e pedidos", tabs: ["products", "hours", "delivery", "sales", "pix", "card"] },
  { name: "Divulgação", tabs: ["links", "indicators", "feedback"] },
] as const
export type StoreTab = typeof storeGroups[number]["tabs"][number]
const storeTabs: Record<StoreTab, { label: string; any: readonly Permission[] }> = {
  status: { label: "Situação", any: ["store.publish", "store.sales", "store.hours", "store.products", "store.content", "store.images", "store.delivery", "store.links"] },
  identity: { label: "Identidade", any: ["store.content"] },
  content: { label: "Conteúdo", any: ["store.content"] },
  photos: { label: "Fotos", any: ["store.images"] },
  drawings: { label: "Desenhos", any: ["store.products"] },
  products: { label: "Produtos", any: ["store.products"] },
  hours: { label: "Horários", any: ["store.hours"] },
  delivery: { label: "Entrega", any: ["store.delivery"] },
  sales: { label: "Venda", any: ["store.sales"] },
  pix: { label: "Pix agora", any: ["payments.manage"] },
  card: { label: "Cartão agora", any: ["payments.manage"] },
  links: { label: "Links e QR", any: ["store.links"] },
  indicators: { label: "Indicadores", any: ["store.analytics"] },
  feedback: { label: "Avaliações", any: ["store.feedback"] },
}
export const storeLabel = (tab: StoreTab) => storeTabs[tab].label
export const openStoreTabs = (access: Access) => storeGroups.flatMap(g => g.tabs as readonly StoreTab[]).filter(tab => storeTabs[tab].any.some(p => access[p]))

/** Where Gestão is: its home page, an area (phones), a section, a part of Loja online or a service of Integrações. Kept in the browser history. */
export type Place = "home" | `area/${string}` | `store/${StoreTab}` | `integrations/${ServiceId}` | ManagementPage
/** Every place this access may open. */
export function openPlaces(access: Access): Place[] {
  const pages = openPages(access)
  return ["home", ...managementAreas.filter(a => a.pages.some(p => pages.includes(p))).map(a => `area/${a.name}` as const),
    ...pages, ...(pages.includes("Loja online") ? openStoreTabs(access).map(tab => `store/${tab}` as const) : []),
    ...(pages.includes("Integrações") ? settingGroups.map(({ id }) => `integrations/${id}` as const) : [])]
}
