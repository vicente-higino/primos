// Fixed permission catalog. Roles are data; every permission here has a server-side check.
// Add a permission only together with the code that enforces it.

export const areas = {
  orders: { label: "Pedidos", description: "Fila, novos pedidos, conversas, alterações e cancelamentos." },
  kitchen: { label: "Cozinha", description: "Preparo nas estações, ingredientes em falta, produção e perdas." },
  delivery: { label: "Entregas", description: "Despacho, entregadores e áreas de entrega." },
  customers: { label: "Clientes e promoções", description: "Cadastros, fidelidade, cashback, cupons e campanhas." },
  store: { label: "Loja online", description: "Pedidos feitos pela internet e tudo o que a loja mostra." },
  cash: { label: "Caixa", description: "Turnos, recebimentos, correções e fiado." },
  catalog: { label: "Cardápio e estoque", description: "Produtos, preços, saldos e compras." },
  finance: { label: "Financeiro", description: "Contas, despesas, custos, resultados e fechamento do mês." },
  management: { label: "Gestão", description: "Equipe, formas de pagamento, impressoras, telas, integrações e cópias." },
} as const

type Entry = { area: keyof typeof areas; label: string; description: string; sensitive?: boolean }

export const catalog = {
  "orders.view": { area: "orders", label: "Ver pedidos e clientes", description: "Fila completa com nomes, telefones e endereços." },
  "orders.create": { area: "orders", label: "Registrar pedidos", description: "Criar pedidos, buscar clientes e finalizar pedidos prontos." },
  "messaging.view": { area: "orders", label: "Ver conversas", description: "Conversas do WhatsApp com os clientes, em telas gerais. Requer Ver pedidos e clientes." },
  "messaging.reply": { area: "orders", label: "Responder conversas", description: "Assumir e responder clientes no WhatsApp e parar o atendente virtual. Na demonstração, simular mensagens. Requer Ver conversas." },
  "messaging.assign": { area: "orders", label: "Distribuir conversas", description: "Passar atendimentos entre funcionários e agir em conversas de outra pessoa." },
  "messaging.automate": { area: "orders", label: "Controlar o atendente virtual", description: "Devolver conversas ao atendente virtual e retomá-lo depois de uma parada. Na demonstração, controlar respostas e avisos simulados." },
  "messaging.recover": { area: "orders", label: "Resolver envios sem confirmação", description: "Dizer se uma mensagem chegou ou enviar de novo. Na demonstração, simular quedas e repetir eventos." },
  "orders.editOpen": { area: "orders", label: "Editar pedidos novos", description: "Alterar pedidos ainda não iniciados e não pagos." },
  "orders.editAny": { area: "orders", label: "Editar qualquer pedido aberto", description: "Alterar pedidos em preparo, prontos ou já pagos." },
  "orders.cancel": { area: "orders", label: "Cancelar pedidos", description: "Retirar pedidos das filas de preparo e entrega.", sensitive: true },
  "orders.refund": { area: "orders", label: "Registrar reembolsos", description: "Registrar devoluções de pedidos pagos.", sensitive: true },
  "orders.courtesy": { area: "orders", label: "Autorizar cortesias", description: "Dar de graça parte ou todo o valor de um pedido e desfazer cortesias.", sensitive: true },
  "kitchen.view": { area: "kitchen", label: "Ver a cozinha", description: "Painel de todas as estações, sem dados de clientes." },
  "kitchen.advance": { area: "kitchen", label: "Avançar tarefas da cozinha", description: "Iniciar e concluir tarefas pelo painel geral." },
  "ingredients.availability": { area: "kitchen", label: "Marcar ingredientes em falta", description: "Marcar ingredientes como esgotados ou disponíveis, o que bloqueia os produtos que dependem deles." },
  "stock.produce": { area: "kitchen", label: "Registrar produção", description: "Registrar massas, molhos e outros preparos feitos na casa pela Cozinha. Mostra quantidades, sem custos. Requer Ver a cozinha." },
  "stock.waste": { area: "kitchen", label: "Registrar perdas", description: "Registrar pela Cozinha o que queimou, caiu ou venceu. Mostra quantidades, sem custos. Requer Ver a cozinha." },
  "delivery.dispatch": { area: "delivery", label: "Despachar entregas", description: "Atribuir entregador e registrar saída, entrega, falha e retorno." },
  "delivery.couriers": { area: "delivery", label: "Gerenciar entregadores", description: "Cadastrar entregadores e alterar a disponibilidade." },
  "delivery.own": { area: "delivery", label: "Registrar as próprias entregas", description: "Tela do entregador: só as entregas atribuídas ao seu cadastro, para registrar entrega, falha e retorno." },
  "delivery.areas": { area: "delivery", label: "Gerenciar áreas de entrega", description: "Alterar limites, taxas e prazos de entrega." },
  "orders.discount": { area: "orders", label: "Dar descontos da equipe", description: "Desconto avulso em um pedido, com motivo, até o limite da loja.", sensitive: true },
  "customers.view": { area: "customers", label: "Ver o cadastro de clientes", description: "Perfis, histórico, etiquetas, saldos de fidelidade e segmentos." },
  "customers.edit": { area: "customers", label: "Editar clientes", description: "Dados, endereços, preferências, etiquetas e observações de atendimento." },
  "customers.insights": { area: "customers", label: "Ver gastos dos clientes", description: "Quanto cada cliente gastou, ticket médio, contribuição e indicadores.", sensitive: true },
  "customers.notes": { area: "customers", label: "Ver observações restritas", description: "Ler e escrever observações reservadas à gerência.", sensitive: true },
  "customers.consent": { area: "customers", label: "Registrar permissões de contato", description: "Registrar o que o cliente permitiu ou retirou e atender pedidos sobre os dados dele.", sensitive: true },
  "customers.merge": { area: "customers", label: "Unir cadastros", description: "Revisar cadastros repetidos, unir e desfazer uniões.", sensitive: true },
  "customers.export": { area: "customers", label: "Importar e exportar clientes", description: "Baixar dados de clientes e importar planilhas.", sensitive: true },
  "loyalty.manage": { area: "customers", label: "Gerenciar fidelidade", description: "Pontos, cashback, selos, níveis, recompensas e indicações: criar, ativar e pausar.", sensitive: true },
  "loyalty.adjust": { area: "customers", label: "Ajustar pontos e selos", description: "Somar ou retirar pontos e selos com motivo, definir níveis e lançar saldos iniciais.", sensitive: true },
  "cashback.adjust": { area: "customers", label: "Ajustar cashback", description: "Somar ou retirar cashback com motivo.", sensitive: true },
  "rewards.issue": { area: "customers", label: "Dar recompensas", description: "Entregar uma recompensa ou um cupom a um cliente sem cobrar pontos.", sensitive: true },
  "promotions.view": { area: "customers", label: "Ver promoções", description: "Promoções, campanhas, calendário e simulador." },
  "promotions.edit": { area: "customers", label: "Criar promoções", description: "Criar e alterar rascunhos de promoções. Não coloca nada no ar." },
  "promotions.publish": { area: "customers", label: "Publicar promoções", description: "Colocar promoções no ar, publicar alterações e arquivar.", sensitive: true },
  "promotions.pause": { area: "customers", label: "Pausar promoções", description: "Tirar uma promoção do ar na hora." },
  "promotions.override": { area: "customers", label: "Passar dos limites de desconto", description: "Autorizar desconto da equipe acima do limite da loja e mudar as proteções.", sensitive: true },
  "coupons.manage": { area: "customers", label: "Gerenciar cupons", description: "Criar, pausar, cancelar e exportar cupons, também em lote.", sensitive: true },
  "campaigns.manage": { area: "customers", label: "Gerenciar campanhas", description: "Criar, programar, pausar e encerrar campanhas.", sensitive: true },
  "promotions.results": { area: "customers", label: "Ver resultados das promoções", description: "Descontos, custos, margem e desempenho de promoções e campanhas.", sensitive: true },
  "crm.review": { area: "customers", label: "Revisar casos", description: "Conferir indicações e operações fora do comum.", sensitive: true },
  "crm.audit": { area: "customers", label: "Ver o histórico de clientes e promoções", description: "Quem alterou cadastros, saldos, promoções e permissões.", sensitive: true },
  "online.view": { area: "store", label: "Ver pedidos online", description: "Pedidos enviados pela loja online, com nome, telefone e endereço." },
  "online.accept": { area: "store", label: "Aceitar pedidos online", description: "Aceitar pedidos da loja e abrir mesas para pedidos pelo QR code." },
  "online.reject": { area: "store", label: "Recusar pedidos online", description: "Recusar pedidos da loja, com motivo.", sensitive: true },
  "online.times": { area: "store", label: "Mudar prazos da loja", description: "Somar minutos de preparo e de entrega para novos pedidos online." },
  "online.pause": { area: "store", label: "Pausar a loja", description: "Pausar e retomar pedidos online, entrega ou retirada." },
  "store.publish": { area: "store", label: "Publicar a loja", description: "Abrir e fechar a loja, publicar alterações e voltar a uma versão anterior.", sensitive: true },
  "store.sales": { area: "store", label: "Configurar venda online", description: "Tipos de pedido, formas de pagamento, aceite automático e limites.", sensitive: true },
  "store.hours": { area: "store", label: "Gerenciar horários da loja", description: "Horários, feriados e agendamento." },
  "store.products": { area: "store", label: "Gerenciar produtos da loja", description: "O que aparece na loja, ordem, descrições, destaques e sugestões." },
  "store.content": { area: "store", label: "Gerenciar conteúdo da loja", description: "Identidade, avisos, banners, textos e perguntas frequentes." },
  "store.images": { area: "store", label: "Gerenciar fotos da loja", description: "Enviar e arquivar fotos." },
  "store.delivery": { area: "store", label: "Gerenciar entrega online", description: "Áreas que vendem pela loja e pedido mínimo." },
  "store.links": { area: "store", label: "Gerenciar links e QR codes", description: "Links de divulgação, QR codes e mesas." },
  "store.analytics": { area: "store", label: "Ver indicadores da loja", description: "Visitas, conversão, vendas e motivos de recusa.", sensitive: true },
  "store.feedback": { area: "store", label: "Ver avaliações da loja", description: "Notas e comentários dos clientes.", sensitive: true },
  "store.customers": { area: "store", label: "Vincular contas de clientes", description: "Gerar no balcão o código que liga a conta da loja ao cadastro do cliente.", sensitive: true },
  "cash.operate": { area: "cash", label: "Operar o próprio caixa", description: "Abrir, receber e fechar o próprio turno." },
  "cash.allShifts": { area: "cash", label: "Operar todos os caixas", description: "Receber e fechar turnos de outros e ver todo o histórico." },
  "cash.correct": { area: "cash", label: "Corrigir o caixa", description: "Estornar recebimentos e registrar sangrias e suprimentos.", sensitive: true },
  "credit.view": { area: "cash", label: "Ver contas de fiado", description: "Dívidas, limites e extratos dos clientes. Com acesso ao caixa, receber pagamentos de fiado." },
  "credit.manage": { area: "cash", label: "Gerenciar fiado", description: "Abrir contas, mudar limites e prazos, bloquear clientes e ajustar dívidas.", sensitive: true },
  "menu.edit": { area: "catalog", label: "Editar o cardápio", description: "Publicar produtos e preços no computador do servidor ou pelo endereço da gerência e fixar combinações em Novo pedido." },
  "stock.manage": { area: "catalog", label: "Gerenciar o estoque", description: "Saldos, compras, fornecedores, contagens e custos." },
  "finance.view": { area: "finance", label: "Ver o resumo financeiro", description: "Visão geral, contas a pagar e a receber, compras e fluxo de caixa.", sensitive: true },
  "finance.balances": { area: "finance", label: "Ver saldos das contas", description: "Saldos, extratos e movimentações das contas financeiras.", sensitive: true },
  "finance.accounts": { area: "finance", label: "Gerenciar contas financeiras", description: "Cadastrar contas e saldos iniciais, transferir entre contas, ajustar saldos e editar categorias e centros de custo.", sensitive: true },
  "finance.record": { area: "finance", label: "Registrar despesas e receitas", description: "Lançar contas a pagar e a receber, recorrências e anexos." },
  "finance.edit": { area: "finance", label: "Corrigir lançamentos", description: "Alterar, renegociar e cancelar contas e recorrências.", sensitive: true },
  "finance.pay": { area: "finance", label: "Pagar e receber contas", description: "Registrar pagamentos, recebimentos, descontos, juros e estornos.", sensitive: true },
  "finance.suppliers": { area: "finance", label: "Gerenciar fornecedores", description: "Cadastro, histórico e preços dos fornecedores." },
  "finance.purchases": { area: "finance", label: "Gerenciar compras", description: "Listas, pedidos, recebimentos e devoluções de mercadoria." },
  "finance.costs": { area: "finance", label: "Ver custos e CMV", description: "Custo de produtos e ingredientes, valor do estoque e CMV.", sensitive: true },
  "finance.personnel": { area: "finance", label: "Ver despesas com pessoal", description: "Nomes e valores de salários, adiantamentos, benefícios e pagamentos a entregadores.", sensitive: true },
  "finance.results": { area: "finance", label: "Ver resultados e rentabilidade", description: "DRE gerencial, rentabilidade, ponto de equilíbrio e projeções.", sensitive: true },
  "finance.reconcile": { area: "finance", label: "Conciliar contas", description: "Importar extratos, conferir movimentações e desfazer conciliações.", sensitive: true },
  "finance.budgets": { area: "finance", label: "Gerenciar metas e orçamento", description: "Definir metas, limites e as premissas das projeções." },
  "finance.loans": { area: "finance", label: "Gerenciar empréstimos", description: "Empréstimos, financiamentos e parcelas.", sensitive: true },
  "finance.owners": { area: "finance", label: "Registrar movimentos dos sócios", description: "Aportes, retiradas e distribuição de lucros.", sensitive: true },
  "finance.close": { area: "finance", label: "Fechar o mês", description: "Registrar o fechamento financeiro mensal.", sensitive: true },
  "finance.reopen": { area: "finance", label: "Reabrir meses fechados", description: "Permitir novamente registros em um mês fechado.", sensitive: true },
  "finance.export": { area: "finance", label: "Exportar dados financeiros", description: "Baixar relatórios em CSV e Excel, dentro do que a função pode ver.", sensitive: true },
  "finance.audit": { area: "finance", label: "Ver o histórico financeiro", description: "Quem registrou, corrigiu e fechou cada item do Financeiro.", sensitive: true },
  "reports.view": { area: "management", label: "Ver o painel do gerente", description: "Vendas, custos agregados, resultado parcial, situação da operação e turnos fechados." },
  "payments.manage": { area: "management", label: "Gerenciar formas de pagamento", description: "Formas de pagamento, maquininhas, contas de recebimento, fiado e cortesias.", sensitive: true },
  "payments.fees": { area: "management", label: "Ver taxas de pagamento", description: "Taxas das operadoras e valores líquidos. Com Gerenciar formas de pagamento, também alterar." },
  "payments.reconcile": { area: "management", label: "Conciliar recebimentos", description: "Confirmar o que as operadoras depositaram e corrigir conciliações. Mostra a taxa e o valor líquido de cada recebimento.", sensitive: true },
  "staff.manage": { area: "management", label: "Gerenciar equipe e funções", description: "Criar contas, redefinir senhas e definir o que cada função pode fazer.", sensitive: true },
  "printers.manage": { area: "management", label: "Gerenciar impressoras", description: "Configurar destinos e consultar ou repetir vias com dados de clientes e do caixa.", sensitive: true },
  "settings.manage": { area: "management", label: "Gerenciar integrações", description: "Cadastrar, trocar e remover chaves e limites de serviços externos no computador do servidor ou pelo endereço da gerência.", sensitive: true },
  "data.manage": { area: "management", label: "Gerenciar dados e cópias", description: "Salvar, baixar, importar e restaurar cópias de todos os dados, exportar planilhas e importar clientes no computador do servidor ou pelo endereço da gerência.", sensitive: true },
  "stations.manage": { area: "management", label: "Gerenciar estações", description: "Criar, renomear, ordenar e arquivar as estações da cozinha." },
  "devices.manage": { area: "management", label: "Gerenciar dispositivos", description: "Configurar telas dedicadas, renomear e revogar dispositivos e encerrar sessões.", sensitive: true },
  "remote.access": { area: "management", label: "Usar o Primos fora do restaurante", description: "Entrar pelo endereço da gerência com tudo o que a função permite, também o que na rede do restaurante só abre no computador do servidor. Cada telefone precisa de aprovação.", sensitive: true },
  "audit.view": { area: "management", label: "Ver o registro de alterações", description: "Histórico de alterações de acesso." },
} as const satisfies Record<string, Entry>

export type Permission = keyof typeof catalog
export const permissionList = Object.keys(catalog) as Permission[]
export type Access = Record<Permission, boolean>

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && Object.hasOwn(catalog, value)
}

/** Unknown stored names grant nothing. The system role always holds the whole catalog. */
export function resolvePermissions(stored: readonly string[] | null | undefined, system = false): Permission[] {
  if (system) return [...permissionList]
  return permissionList.filter(permission => stored?.includes(permission))
}

export function accessFrom(granted: readonly Permission[]): Access {
  return Object.fromEntries(permissionList.map(permission => [permission, granted.includes(permission)])) as Access
}

/** Roles that open the courier screen. Their accounts need a courier on the roster. */
export function isCourierRole(permissions: readonly Permission[]) {
  return permissions.includes("delivery.own") && !permissions.includes("orders.view")
}

/** Gestão opens for anyone who can use at least one of its sections. */
export function canOpenManagement(access: Access) {
  return access["printers.manage"] || access["settings.manage"] || access["data.manage"] || access["reports.view"] || access["payments.manage"] || access["payments.reconcile"] || access["credit.view"] || access["credit.manage"] || access["staff.manage"] || access["devices.manage"] || access["stations.manage"] || access["audit.view"] || canOpenStore(access)
}

/** Clientes and Promoções open for anyone who can use at least one of their sections. */
export const canOpenCustomers = (access: Access) => access["customers.view"]
export const canOpenPromotions = (access: Access) => access["promotions.view"] || access["promotions.results"] || access["coupons.manage"] || access["campaigns.manage"]

/** Loja online opens for anyone who can use at least one of its sections. */
export const canOpenStore = (access: Access) => permissionList.some(permission => permission.startsWith("store.") && access[permission])

/** Financeiro opens for anyone who can use at least one of its sections. */
export const canOpenFinance = (access: Access) => permissionList.some(permission => permission.startsWith("finance.") && access[permission])
