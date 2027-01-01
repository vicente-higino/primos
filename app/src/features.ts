import { customerGroups, openCrm, promotionGroups } from "./crm/sections.ts"
import { openFinance } from "./financial/sections.ts"
import { managementAreas, openPages, openStoreTabs, storeLabel, type ManagementPage, type StoreTab } from "./management.ts"
import type { Access } from "./permissions.ts"
import { matchesAll, normalize, searchTerms } from "./search.ts"
import { settingGroups, type ServiceId } from "./settings.ts"

// Everything the search of the top bar can open. Sections come from the lists the screens themselves use.

/** Addresses of the workspace views, as in #/caixa. */
export const viewPaths = { screens: "telas", messaging: "whatsapp", ifood: "ifood", online: "pedidos-online", courier: "minhas-entregas", orders: "pedidos", kitchen: "cozinha", delivery: "entregas", cash: "caixa", menu: "cardapio", stock: "estoque", finance: "financeiro", customers: "clientes", promotions: "promocoes", manager: "gestao" } as const
export type View = keyof typeof viewPaths

export const stockTabs = ["Saldos", "Contagem", "Produção", "Comprar em breve", "Compras", "Fornecedores", "Movimentos", "Custos"] as const
export type StockTab = typeof stockTabs[number]
/** Vencendo is Saldos with that filter on. */
export type StockStart = StockTab | "Vencendo"
/** Whoever manages suppliers in Financeiro has them only there. */
export const openStockTabs = (access: Access) => stockTabs.filter(tab => tab !== "Fornecedores" || !access["finance.suppliers"])
export const menuTabs = ["Produtos", "Grupos", "Ingredientes"] as const
export type MenuTab = typeof menuTabs[number]
export const deliveryTabs = ["Em aberto", "Para acerto", "Concluídas", "Entregadores", "Mapa", "Áreas"] as const
export type DeliveryTab = typeof deliveryTabs[number]

export type Feature = {
  id: string
  label: string
  /** Where it is, as in Gestão › Equipe e acesso. Empty for a view. */
  trail: string
  /** Other names people may type. Never shown. */
  words?: string
  view: View
  /** Choices kept in the browser history, for screens that read them there. */
  params?: Record<string, string>
  /** Tab of Estoque, Cardápio or Entregas. */
  tab?: string
}

const viewWords: Partial<Record<View, string>> = {
  orders: "comandas fila venda", online: "loja site", kitchen: "kds preparo produção", delivery: "entregador motoboy despacho",
  cash: "receber pagamento sangria suprimento abrir fechar turno", menu: "preço produto pizza sabor adicional combo", stock: "ingrediente inventário",
  messaging: "conversas mensagens textos frases saudação respostas prontas perguntas atendente virtual robô ia clientes", finance: "dinheiro despesa", customers: "crm cadastro", promotions: "oferta desconto", manager: "configurações administração painel gerente",
}
const pageWords: Record<ManagementPage, string> = {
  Hoje: "resumo do dia painel", Vendas: "relatório faturamento produtos mais vendidos pico horário", Turnos: "caixa fechamento histórico sangria", Tempos: "atraso prazo preparo demora",
  "Loja online": "site delivery", "Formas de pagamento": "pix cartão crédito débito dinheiro vale taxa maquininha conta cortesia", Repasses: "cartão depósito operadora conciliar",
  "Pagamentos online": "mercado pago pix cartão histórico loja totem whatsapp devolução reembolso contestação cobrança",
  Fiado: "dívida conta cliente limite", Equipe: "funcionário usuário senha login conta pin", Funções: "permissão cargo acesso", Dispositivos: "aprovar telefone fora remoto tela tablet celular computador revogar kds totem terminal",
  Registro: "auditoria histórico alterações", Estações: "cozinha forno chapa kds", Impressoras: "imprimir via cupom térmica usb comanda caixa entrega cozinha",
  Integrações: "remoto fora casa chave api google mapa cloudflare domínio rede https e-mail resend whatsapp atendente virtual robô ia openai endereço internet", Dados: "backup cópia restaurar importar exportar planilha", Diagnóstico: "saúde do sistema servidor banco de dados falha conexão disco atualização versão erro aviso problema",
}
const storeWords: Partial<Record<StoreTab, string>> = {
  status: "abrir fechar publicar pausar", identity: "nome logo cor telefone", content: "banner aviso texto perguntas", photos: "imagem", drawings: "ingrediente camada ordem ícone sanduíche pizza cor visual", products: "cardápio destaque descrição",
  hours: "feriado agendamento funcionamento", delivery: "área pedido mínimo taxa", sales: "aceite automático limite pagamento", links: "qr code mesa divulgação", indicators: "visitas conversão", feedback: "nota comentário",
}
const serviceWords: Partial<Record<ServiceId, string>> = {
  restaurant: "rota entregador saída retorno mapa coordenadas endereço localização restaurante",
  store: "site domínio ligar desligar internet", "mercado-pago": "pix cartão access token webhook cobrança", email: "resend login código", "store-map": "chave api google", google: "chave api endereço número cep",
}
const financeWords: Record<string, string> = {
  pay: "despesa boleto vencida pagar", series: "aluguel mensal fixa", staff: "salário folha adiantamento funcionário entregador motoboy", loans: "financiamento parcela retirada aporte lucro", receive: "receita",
  deposits: "cartão operadora", credit: "dívida", accounts: "banco saldo transferência", movements: "extrato lançamento", flow: "previsão entradas saídas", reconcile: "extrato banco ofx",
  orders: "compra mercadoria lista recebimento", suppliers: "preço", result: "resultado lucro prejuízo", cmv: "custo mercadoria ingrediente aumento preço compra fornecedor perda desperdício", margins: "lucro margem produto atenção alerta simular preço canal cardápio engenharia", budget: "orçamento limite",
  forecast: "futuro", sales: "faturamento relatório", closing: "fechar reabrir mensal", reports: "exportar csv excel", history: "auditoria", setup: "categoria centro de custo comissão ifood porcentagem",
}
const crmWords: Record<string, string> = {
  people: "cadastro telefone endereço", duplicates: "juntar duplicado unir", sheets: "importar exportar csv", segments: "grupo público", tags: "marcador", insights: "rfm frequência recorrência retenção segunda compra valor ritmo inativos recuperados", opportunities: "vender mais comprados juntos combo sugestão adicional acompanhamento dias fracos ticket", loyaltyResults: "pontos cashback recompensas usadas vencidas retorno participantes",
  loyalty: "pontos cashback selos", rewards: "prêmio troca", referrals: "indicar amigo", contact: "consentimento lgpd autorização mensagem", reviews: "suspeita fraude", history: "auditoria",
  calendar: "data semana mês", coupons: "código desconto", simulator: "testar", results: "retorno", limits: "desconto máximo",
}
const tabWords: Record<string, string> = {
  "stock/Saldos": "quantidade perda ingrediente validade vencendo", "stock/Contagem": "inventário conferir contar", "stock/Produção": "receita massa lote", "stock/Comprar em breve": "previsão falta mínimo reposição", "stock/Compras": "entrada nota mercadoria",
  "stock/Movimentos": "histórico perda ajuste", "stock/Custos": "preço margem simular simulador reajuste", "menu/Produtos": "preço esgotado planilha combo", "menu/Grupos": "opções adicionais sabores", "menu/Ingredientes": "falta esgotado disponível",
  "delivery/Entregadores": "motoboys", "delivery/Para acerto": "dinheiro troco", "delivery/Áreas": "bairro taxa entrega raio", "delivery/Mapa": "localização",
}

/** The features this person may open, in the order of the menus. `views` are the views of the main menu. */
export function listFeatures(views: readonly { view: View; label: string }[], access: Access): Feature[] {
  return views.flatMap(({ view, label: name }) => {
    const top: Feature = { id: view, label: name, trail: "", words: viewWords[view], view }
    const inside = (key: string, label: string, group: string, words: string | undefined, target: Pick<Feature, "params" | "tab">): Feature =>
      ({ id: `${view}/${key}`, label, trail: group && group !== label && group !== name ? `${name} › ${group}` : name, words, view, ...target })
    const tabs = (list: readonly string[]) => list.map(tab => inside(tab, tab, "", tabWords[`${view}/${tab}`], { tab }))
    switch (view) {
      case "stock": return [top, ...tabs(openStockTabs(access))]
      case "menu": return [top, ...tabs(menuTabs)]
      case "delivery": return [top, ...tabs(deliveryTabs.filter(tab => tab !== "Áreas" || access["delivery.areas"]))]
      case "finance": return [top, ...openFinance(access).flatMap(g => g.sections.map(s => inside(s.key, s.label, g.label, financeWords[s.key], { params: { financeiro: s.key } })))]
      case "customers": return [top, ...openCrm(customerGroups, access).flatMap(g => g.sections.map(s => inside(s.key, s.label, g.label, crmWords[s.key], { params: { clientes: s.key } })))]
      // Promoções opens on its own list, so the list is not offered twice.
      case "promotions": return [top, ...openCrm(promotionGroups, access).flatMap(g => g.sections.filter(s => s.key !== "offers").map(s => inside(s.key, s.label, g.label, crmWords[s.key], { params: { promocoes: s.key } })))]
      case "manager": return [top,
        ...openPages(access).map(page => inside(page, page, managementAreas.find(a => a.pages.includes(page))?.name ?? "", pageWords[page], { params: { gestao: page } })),
        ...(openPages(access).includes("Loja online") ? openStoreTabs(access) : []).map(tab => inside(`store/${tab}`, storeLabel(tab), "Loja online", storeWords[tab], { params: { gestao: `store/${tab}` } })),
        // The others exist only on some computers, so the search offers Integrações itself for them.
        ...(openPages(access).includes("Integrações") ? settingGroups.filter(g => !g.demo && !g.installed) : []).map(({ id, title }) => inside(`integrations/${id}`, title, "Integrações", serviceWords[id], { params: { gestao: `integrations/${id}` } }))]
      default: return [top]
    }
  })
}

/** Matches in name, place or other names, the closest first. Without a query, only the views. */
export function findFeatures(features: Feature[], query: string): Feature[] {
  const terms = searchTerms(query), text = terms.join(" ")
  if (!terms.length) return features.filter(f => !f.trail)
  const rank = (f: Feature) => {
    const label = normalize(f.label)
    if (label === text) return 0
    if (label.startsWith(text)) return 1
    if (terms.every(term => label.split(/\s+/).some(word => word.startsWith(term)))) return 2
    if (matchesAll([f.label], terms)) return 3
    return matchesAll([f.label, f.trail], terms) ? 4 : 5
  }
  return features.filter(f => matchesAll([f.label, f.trail, f.words], terms)).map(f => ({ f, at: rank(f) })).sort((a, b) => a.at - b.at).map(({ f }) => f)
}
