// What `npm test` runs, and which part of it a change needs. scripts/test.ts runs the plan.
import { readdirSync } from "node:fs"
import { join } from "node:path"

export type Suite = {
  /** Such as "payments", "live:roles", "store:email", "script:maps", "fixtures", "unit" or "package". */
  name: string
  /** Seconds measured on 2026-12-23 with other tests at the same time. Longer ones start first. */
  seconds: number
}
/** Read the clock, so nothing else may run beside them. */
export const alone = ["crm-intelligence-performance", "crm-performance", "financial-performance", "profitability-performance", "store-performance", "live:order-speed"]
/** Need the built Windows package. */
export const packaged = ["package", "package-recovery", "update-recovery"]
/** Each scenario needs an empty database of its own. */
export const separate = ["couriers", "crash"]
/** Left out: whatsapp-eval asks a paid service, and the drill of the installer needs an administrator. */
export const never = ["whatsapp-eval"]

const measured: Record<string, number> = {
  "update-recovery": 490, endurance: 130, "script:outage": 40, recovery: 20, crash: 30, "print-safety": 6, "package-recovery": 190, package: 125, "crm-simulation": 108, "financial-simulation": 89, data: 75, "store-simulation": 65, partial: 64,
  "crm-performance": 58, "crm-intelligence-performance": 25, "crm-intelligence": 10, network: 54, "crm-access": 32, shift: 32, "financial-access": 29, "print-agent": 28, health: 23, "financial-performance": 21, "crm-loyalty": 21, "crm-people": 21,
  "store-email": 21, http: 21, "store-tunnel": 20, "manager-tunnel": 20, "crm-orders": 19, halves: 18, tunnel: 18, access: 17, approval: 17, "crm-review": 17, links: 17, "menu-sheet": 17, "financial-backup": 17,
  fixtures: 43, "script:crm-intelligence": 60, "script:ingredients": 37, "script:maps": 32, "script:quantities": 26, "script:editing": 24, "script:group-board": 22, "script:area-points": 21,
  "whatsapp-reliability": 8, "whatsapp-inbox": 8, "whatsapp-live": 9, "whatsapp-texts": 6, "whatsapp-stock": 7, "whatsapp-answers": 8, "whatsapp-quality": 35, "whatsapp-attendant": 40, "live:access": 10, "live:benefits": 13, "live:combinations": 14, "live:courier-offline": 38, "live:crm-forms": 6, "live:crm-sizes": 11, "live:customers-crm": 13, "live:data": 39, "live:drafts": 41,
  "live:financeiro": 29, "live:health": 33, "live:ifood": 10, "live:interface": 8, "live:keyboard": 9, "live:loading": 7, "live:messaging": 36, "live:order-entry": 24, "live:order-speed": 45, "live:payment-methods": 14,
  "live:printers": 13, "live:promotions": 13, "live:roles": 49, "live:settings": 15, "store:customer": 26, "store:sizes": 17, "store:email": 11, "store:staff": 9,
}
const guess = (name: string) => measured[name] ?? (name.startsWith("live:") || name.startsWith("store:") ? 5 : name.startsWith("script:") ? 18 : 10)

/** Every suite there is, read from the folders, so a new file is never forgotten. */
export function suites(app: string): Suite[] {
  const names = (folder: string, end: string) => readdirSync(join(app, folder)).filter(file => file.endsWith(end)).map(file => file.slice(0, -end.length))
  return ["unit", "fixtures", "shift",
    ...names("tests", ".integration.ts").filter(name => !never.includes(name)),
    ...names("tests", ".browser.ts").map(name => "script:" + name),
    ...names("tests/live", ".spec.ts").filter(name => name !== "shift").map(name => "live:" + name),
    ...names("tests/store", ".spec.ts").map(name => "store:" + name),
  ].map(name => ({ name, seconds: guess(name) })).sort((a, b) => b.seconds - a.seconds)
}

/** Shares suites among a few servers so each has about the same work. */
export function share(list: Suite[], parts: number): Suite[][] {
  const bins = Array.from({ length: Math.min(parts, list.length) }, () => ({ seconds: 0, list: [] as Suite[] }))
  for (const suite of list.toSorted((a, b) => b.seconds - a.seconds)) {
    const bin = bins.reduce((least, each) => each.seconds < least.seconds ? each : least)
    bin.list.push(suite)
    bin.seconds += suite.seconds
  }
  return bins.map(bin => bin.list)
}

/** Suites by subject, for the files below. A star stands for any ending. */
export const subjects = {
  // The short check of orders, payments and login that every shared file gets.
  core: "http hono access payments corrections inventory store-orders live:access live:order-entry live:payments",
  orders: "additions packaging live:packaging approval catalog corrections crm-loyalty crm-orders customers details drafts extras financial-purchases frequent guide halves history ifood links messaging notices option-prices order-notes pins prepaid print-events profit remember returns shift shortcuts store-cards store-charges store-pix live:combinations live:drafts live:entregas live:handoff live:history live:payment-taps script:corrections script:details script:editing",
  money: "approval crm-orders delivery-payments financial-access financial-ledger manager payment-* prepaid profit receipts shift shift-follow store-cards store-charges store-pix live:benefits live:delivery-payments live:finance live:payment-methods live:payment-taps machine-charges live:machine-charges",
  login: "approval courier-actions crm-access financial-access manager-tunnel password print-agent roles setup store-security tunnel live:password live:roles live:setup",
  kitchen: "fixtures order-notes packing paper-kitchen live:paper-kitchen pizza-drinks print-events screen-stations stations times live:handoff live:interface live:kitchen-flow live:packing live:screen-stations live:stations live:times script:ingredients script:quantities",
  delivery: "fixtures areas courier-actions couriers delivery-payments ifood notices pins prepaid remember tunnel live:courier-offline live:couriers live:delivery-payments live:entregas script:areas",
  menu: "additions packaging live:packaging catalog extras flavours frequent guide halves links menu-sheet option-prices pizza-drinks shortcuts stations live:combinations live:menu-sheet live:option-prices script:editing script:flavours script:group-board script:ingredients script:quantities",
  stock: "catalog extras financial-purchases forecast packaging live:packaging production profit profitability live:profitability returns screen-production shortcuts stock-count stock-losses live:forecast live:production live:screen-production live:stock script:ingredients script:inventory",
  customers: "crm-access crm-people customers remember live:customers-crm script:customers",
  crm: "crm-intelligence script:crm-intelligence crm-access crm-loyalty crm-orders crm-people crm-review live:benefits live:crm-forms live:crm-sizes live:customers-crm live:promotions",
  finance: "production financial-access financial-backup financial-ledger financial-purchases manager profit profitability live:finance live:financeiro live:profitability",
  store: "store-cards store-charges store-copy whatsapp-payments store-email store-orders store-pix store-push store-security store-totem store-tunnel store-whatsapp store:*",
  messaging: "ai guide messaging notices relay live:messaging whatsapp-access whatsapp-answers whatsapp-attendant whatsapp-connect whatsapp-inbox whatsapp-live whatsapp-options whatsapp-payments whatsapp-performance whatsapp-quality whatsapp-reliability whatsapp-second whatsapp-stock whatsapp-store-session whatsapp-texts whatsapp-tunnel",
  management: "fixtures live:data live:feature-search live:finance live:health live:interface live:loading live:settings live:stations script:dialogs",
  // Most screens of the staff's app once, without the longest suites.
  screens: "fixtures live:benefits live:combinations live:couriers live:customers-crm live:delivery-payments live:entregas live:feature-search live:finance live:forecast live:handoff live:history live:ifood live:interface live:keyboard live:loading live:packing live:password live:payment-methods live:promotions live:settings live:stations script:dialogs store:staff",
}
type Subject = keyof typeof subjects
const pattern = (names: string) => new RegExp("^(?:" + names.trim().split(/ +/).join("|").replaceAll("*", ".*") + ")$")
const need = (chosen: Subject[], more = "") => pattern(chosen.map(subject => subjects[subject]).join(" ") + " " + more)

/**
 * What each file needs; one in several rows needs them all. Shared files get the core check and the subjects that use
 * them, and only their own area runs the long simulations, the speed tests and the Windows package (owner decision,
 * 2026-12-23): the full set before each release covers the rest. A file in no row needs everything, and tests/test-plan.test.ts
 * fails until it has one. Check what imports a file before choosing its row.
 */
const areas: { files: RegExp; suites: RegExp }[] = [
  { files: /^(docs\/|[^/]*\.md$|app\/(README|server\/http\/README)\.md$|\.claude\/|\.github\/|\.gitignore$)/, suites: /^$/ },
  { files: /^app\/tests\/[\w-]+\.test\.ts$/, suites: /^unit$/ },
  { files: /^app\/tests\/browser\//, suites: /^fixtures$/ },
  { files: /^app\/tests\/busy-kitchen\.ts$/, suites: /^(unit|fixtures)$/ },
  { files: /^app\/(installer\/|scripts\/(package|pack|release|release-key)\.ts$|server\/(launcher|service|trial|updateFiles|updates|releaseFile)\.ts$|tests\/(updates-prepare\.ts|updates\.ps1|installer\.ps1|update-recovery\.cs|package-ports\.ts)$)/,
    suites: /^(package|package-recovery|update-recovery|health|live:(data|health|loading))$/ },
  { files: /^app\/(src\/(updates\.ts|UpdatePanel\.tsx))$/, suites: /^(fixtures|update-recovery|live:(data|health|loading))$/ },
  // The online store's own pages. Its server side takes part in orders, so it is not here.
  { files: /^app\/store\//, suites: /^(store:.*|store-security|live:totem)$/ },
  // The Totem, made of the store's pages.
  { files: /^app\/(src\/totem\/|src\/Kiosk\.tsx$|server\/http\/totem\.ts$)/, suites: /^(store-(totem|security)|crm-totem|hono|http|store:totem|live:(totem|keyboard|health|loading))$/ },
  { files: /^app\/(server\/(maps|geocoder)\.ts|server\/http\/maps\.ts|src\/(AddressEditor|AreaManager|AreaOutline|AreaPicker|LocalMap|VectorMap)\.tsx|src\/(mapStyle|mapView)\.ts)$/,
    suites: /^(fixtures|areas|pins|hono|script:(maps|areas|area-points|entrances|customers|details)|remember|customers|store-orders|store-security|live:(order-entry|drafts|interface|entregas|couriers|courier-offline|delivery-payments|settings)|store:(customer|sizes))$/ },
  // server/printing itself takes part in orders and the Caixa.
  { files: /^app\/(agent\/|server\/http\/(printers|printAgents)\.ts$|src\/(PrintAgents|PrinterDestination|PrinterEditor|PrinterPanel|PrinterSetup)\.tsx$)/,
    suites: /^(fixtures|print-.*|stations|health|hono|shift|live:(printers|health|settings|loading))$/ },
  { files: /^app\/(server\/http\/ifood\.ts|src\/IfoodBoard\.tsx)$/, suites: /^(fixtures|ifood|hono|live:(ifood|loading))$/ },
  { files: /^app\/(server\/http\/(messaging|relay)\.ts|src\/(MessageAssist|AiDashboard)\.tsx)$/, suites: /^(messaging|relay|ai|guide|hono|live:(messaging|settings|loading|order-entry))$/ },
  { files: /^app\/(server\/(tunnel|managerTunnel|cloudflareAccess|tunnelEngine|network|cloudflare)\.ts|src\/network\.ts)$/, suites: /^(tunnel|manager-tunnel|whatsapp-tunnel|store-(copy|tunnel|security|email)|network|settings|hono|print-.*|package-recovery|live:(settings|loading))$/ },
  { files: /^app\/(server\/(backups|backupRecord|backupSchedule|backupHealth|restore|partial|outside|copyData|rehearsal)\.ts|server\/http\/data\.ts|src\/(DataPanel\.tsx|backups\.ts))$/,
    suites: /^(data|partial|health|hono|recovery|crash|financial-backup|crm-(access|people)|store-(charges|email|pix|security)|package|package-recovery|update-recovery|live:(data|health|loading|settings))$/ },
  { files: /^app\/src\/TimesPanel\.tsx$/, suites: /^(times|live:(times|loading))$/ },
  { files: /^app\/(server\/forecast\.ts|src\/(forecast\.ts|BuySoon\.tsx))$/, suites: /^(fixtures|forecast|inventory|production|financial-purchases|script:inventory|live:(forecast|production|finance|financeiro|loading))$/ },
]

areas.push(
  // Crashes, the loss of the server and a long shift use the real server in a process of its own.
  { files: /^app\/tests\/server-process\.ts$/, suites: /^(crash|recovery|endurance|script:outage)$/ },
  { files: /^app\/server\/printing\//, suites: /^(print-safety|crash)$/ },
  // What a screen does when the server or one of its files is gone.
  { files: /^app\/src\/(App|LiveProvider|ScreenGuard|Kiosk|LocalMap|KitchenDisplay)\.tsx$|^app\/src\/(api|live)\.ts$/, suites: /^(script:outage|live:(loading|totem))$/ },
  { files: /^app\/src\/attempts\.ts$/, suites: /^live:(production|screen-production|stock|financeiro|crm-forms)$/ },
)

/** The rows for the parts that others share. */
const shared: typeof areas = [
  // How everything starts, is built and is reached.
  { files: /^app\/(package(-lock)?\.json|prisma\.config\.ts|tsconfig[\w.]*\.json|vite\.config\.ts|index\.html|\.oxlintrc\.json|\.gitignore)$/, suites: need(["core"], "fixtures package live:loading") },
  { files: /^app\/(vite\.store\.config\.ts|playwright\.store\.config\.ts|tests\/store\/[\w-]+\.ts)$/, suites: /^store:/ },
  { files: /^app\/playwright\.config\.ts$/, suites: /^fixtures$/ },
  { files: /^app\/(playwright\.live\.config\.ts|tests\/live\/(ports|reach|serve|session|vite\.config)\.ts|tests\/management\.ts)$/, suites: need(["core", "screens"], "live:data live:roles") },
  { files: /^app\/tests\/browser\.ts$/, suites: need([], "script:dialogs script:corrections script:maps") },
  { files: /^app\/tests\/operations\.ts$/, suites: need(["core"], "additions approval packing prepaid receipts") },
  { files: /^app\/tests\/payment-tools\.ts$/, suites: /^payment-/ },
  { files: /^app\/tests\/financial-tools\.ts$/, suites: /^financial-(?!performance)/ },
  { files: /^app\/tests\/crm-tools\.ts$/, suites: /^crm-(?!(intelligence-)?performance)/ },
  { files: /^app\/tests\/crm-history\.ts$/, suites: /crm-intelligence/ },
  { files: /^app\/tests\/(store-tools|fake-mercado-pago)\.ts$/, suites: /^(store-(?!performance).*|machine-charges|live:machine-charges)$/ },
  { files: /^app\/(scripts\/(test|testPlan|store-demo|whatsapp-demo|whatsapp-eval|whatsapp-quality|whatsapp-compare|whatsapp-model|whatsapp-examples|whatsapp-words|chatWords|build-addresses|build-tiles|extract-map|maps|phone|local-db)\.\w+|tests\/(whatsapp-cases\.ts|whatsapp-eval\.integration\.ts|whatsapp-(stress|holdout|practice)(-cases(-\d+)?)?\.ts|whatsapp-variants(\.test)?\.ts|whatsapp-apart\.test\.ts)|src\/assets\/.*)$/, suites: /^unit$/ },
  { files: /^app\/scripts\/learnedFile\.ts$/, suites: /^(unit|whatsapp-(performance|quality))$/ },
  { files: /^app\/scripts\/db-(backup|restore)\.ts$/, suites: /^(data|partial|package-recovery)$/ },
  { files: /^app\/shared\//, suites: need(["core"], "fixtures") },
  { files: /^app\/public\//, suites: /^(live:(courier-offline|access|loading))$/ },
  { files: /^app\/prisma\//, suites: need(["core", "money"], "couriers data drafts financial-backup financial-migration partial setup stations crm-people live:data") },
  { files: /^app\/server\/(index|service|dev|db|initialize|lifetime|paths|httpTestNetwork|lan)\.ts$/, suites: need(["core"], "crash data health network package setup tunnel store-tunnel live:data script:outage") },
  { files: /^app\/server\/(import-sqlite|demo|seed-menu|devices|staff)\.ts$/, suites: need(["core"], "setup catalog") },
  // Requests, login and what each person may do.
  { files: /^app\/server\/http\/(app|context|common)\.ts$/, suites: need(["core", "login"], "health receipts settings") },
  { files: /^app\/(server\/(access|approval|manager|terminals)\.ts|server\/http\/(access|auth|management)\.ts|src\/(permissions|staff|terminals|manager)\.ts)$/, suites: need(["core", "login"], "screen-stations live:screen-stations couriers delivery-payments health manager payment-credit prepaid receipts stations live:health live:interface") },
  { files: /^app\/src\/(AccessPanel|DedicatedButton|PasswordDialog|PinDialog|RolesPanel|StaffLogin|ApproverField|ReasonField|StationChoices)\.tsx$/, suites: need(["core", "login"], "screen-stations live:screen-stations fixtures live:health live:couriers") },
  { files: /^app\/server\/(once|live|presence)\.ts$/, suites: need(["core"], "additions approval courier-actions health payment-credit payment-split prepaid receipts live:health") },
  { files: /^app\/(server\/http\/health\.ts|src\/(HealthPanel\.tsx|health\.ts))$/, suites: need(["management"], "health data hono") },
  { files: /^app\/(server\/(settings\.ts|http\/settings\.ts)|src\/(settings\.ts|SettingsPanel\.tsx))$/, suites: need(["messaging"], "data hono network partial settings store-copy store-email store-tunnel manager-tunnel tunnel live:settings live:loading") },
  // The staff's app around its screens.
  { files: /^app\/src\/(App\.tsx|LiveProvider\.tsx|Shell\.tsx|api\.ts|live\.ts|main\.tsx|navigation\.ts|savedView\.ts|ui\.tsx|dialog\.ts|styles\.ts|theme\.ts|index\.css|usePolling\.ts|useReport\.ts|search\.ts|FullscreenButton\.tsx|SearchField\.tsx|FeatureSearch\.tsx|features\.ts|FileButton\.tsx|help\/(Help\.tsx|context\.ts))$/, suites: need(["core", "screens"], "live:roles") },
  { files: /^app\/src\/(ManagementHome|ManagerPanel|Operations)\.tsx$|^app\/src\/management\.ts$/, suites: need(["core", "management"], "live:financeiro live:kitchen-flow live:payment-methods live:roles live:times store:staff") },
  // The words of the guides. Their checks are in the unit tests.
  { files: /^app\/src\/help\/(guides|office)\.ts$/, suites: /^(unit|live:help)$/ },
  // Orders and what they are made of.
  { files: /^app\/(server\/(orders|ready|receipts|drafts)\.ts|server\/http\/(orders|queue|drafts)\.ts|src\/(channelPrices|domain|drafts|kitchenFlow|orderDetails|orderQueue|review|sale|ticketLabels|recipes|useDrafts)\.ts)$/, suites: need(["core", "orders"], "areas paper-kitchen live:paper-kitchen courier-actions couriers crm-review forecast menu-sheet packing partial payment-credit payment-split pizza-drinks stations times fixtures live:interface live:packing") },
  { files: /^app\/src\/(DraftNotice|LeftoverBox|OrderCorrection|OrdersBoard|ReadyButton|SlipAlerts|MenuPicker|ShortcutCards|Ingredients)\.tsx$|^app\/src\/(cart|productSearch|shortcuts|useCustomerOrders)\.ts$/, suites: need(["core"], "fixtures paper-kitchen live:paper-kitchen drafts frequent shortcuts live:benefits live:combinations live:drafts live:handoff live:history live:interface live:packing live:payment-taps script:corrections script:customers script:details script:editing script:ingredients script:quantities") },
  { files: /^app\/(server\/(stations|times|load)\.ts|server\/http\/stations\.ts|src\/(KitchenBoard|KitchenDisplay|KitchenSummary|KitchenIngredients|MeasuredHint|StationsPanel|orderSound)\.tsx|src\/(kitchen|measuredTimes|queuePicks|stations|times|useStations)\.ts)$/, suites: need(["core", "kitchen"], "menu-sheet store-pix live:health") },
  { files: /^app\/(server\/(menu|menuSheet|shortcuts|copyIds)\.ts|server\/http\/catalog\.ts|src\/(ChannelSwitch|ExtrasEditor|FlavourEditor|FlavourJoin|GroupBoard|GroupEditor|IngredientBoard|MenuBulk|MenuComposition|MenuManager|MenuReviewDialog|MenuSheets|OptionBulk|PackagingEditor|PartFields|SourcePicker)\.tsx|src\/(catalog|csv|flavours|groupRules|menuChanges|menuGroups)\.ts)$/, suites: need(["core", "menu"], "fixtures financial-purchases ifood partial profit setup times live:interface live:order-entry store:customer") },
  { files: /^app\/(server\/(inventory|losses|packaging|production|stock|stockCount)\.ts|src\/(ExpiryDialog|KitchenLoss|CostSheet|PriceSimulator|StockBoard|StockCosts|StockCounting|StockDialog|StockProduction|ProduceForm)\.tsx|src\/(stock|useStockSave)\.ts)$/, suites: need(["core", "stock"], "ai details live:interface live:loading") },
  // Tap buttons shared by several screens.
  { files: /^app\/src\/(CashInput|ReasonField)\.tsx$/, suites: need(["core", "delivery"], "fixtures live:benefits live:handoff live:interface live:payment-methods live:payment-taps live:printers live:roles script:corrections script:details script:editing") },
  { files: /^app\/src\/(QuickFill\.tsx|phrases\.ts)$/, suites: need(["core", "stock"], "fixtures live:drafts live:financeiro live:payment-methods live:crm-forms live:production live:screen-production script:customers script:corrections") },
  // Money.
  { files: /^app\/(server\/(cash|balance|finance|profit|peaks)\.ts|server\/payments\/|server\/http\/(payments|settlement)\.ts|src\/(cash|credit|finance|machineCharge|onlinePayments|payments|pendingCash|receivables|usePayments|analysis)\.ts)/, suites: need(["core", "money", "finance"], "additions courier-actions couriers crm-loyalty crm-people details financial-simulation ifood notices print-events times live:entregas script:editing") },
  { files: /^app\/src\/(CashBoard|CashInput|CounterPayment|CourtesyDialog|CreditPanel|FinancePanel|PaymentFields|PaymentIcon|PaymentsPanel|PeakPanel|PendingPayment|ProductPanel|ReceivablesPanel|ShiftStatement|MachineCharging|MachineConnect)\.tsx$/, suites: need(["core"], "fixtures payment-credit payment-split receipts shift live:benefits live:delivery-payments live:finance live:financeiro live:payment-methods live:payment-taps live:settings script:editing") },
  { files: /^app\/(src\/(OnlinePaymentsPanel\.tsx|onlinePayments\.ts)|src\/store\/Returns\.tsx|server\/store\/(ledger|charges)\.ts)$/, suites: need(["core"], "online-payments store-charges store:charges") },
  { files: /^app\/(server\/financial\/|server\/http\/financial\.ts$|src\/financial\/)/, suites: need(["core", "finance"], "live:crm-forms live:interface") },
  { files: /^app\/(server\/financial\/|src\/financial\/\w+\.ts$)/, suites: /^financial-/ },
  // What each product left, read over a year.
  { files: /^app\/(server\/(profit|financial\/(attention|commission|prices))\.ts|src\/(analysis|financial\/profitability)\.ts)$/, suites: /^(profitability-performance|crm-simulation)$/ },
  // Deliveries and customers.
  { files: /^app\/(server\/(delivery|areas|entrances)\.ts|src\/(CourierScreen|DeliveryBoard|DeliveryFields)\.tsx|src\/(addresses|areas|courierRoute|delivery|outbox|useOutbox)\.ts)$/, suites: need(["core", "delivery"], "crm-loyalty packing payment-split shift store-pix live:drafts live:interface script:area-points script:details script:editing script:entrances script:maps") },
  { files: /^app\/(server\/(customers|exports)\.ts|src\/(CustomerBook|CustomerLink)\.tsx|src\/(customers|usePhoneMatch)\.ts)$/, suites: need(["core", "customers"], "data drafts guide menu-sheet notices live:data live:interface live:messaging script:details") },
  // The suggestions of Novo pedido.
  { files: /^app\/src\/(MenuPicker|App)\.tsx$/, suites: /^(crm-intelligence|script:crm-intelligence)$/ },
  // How many taps and how long common orders take.
  { files: /^app\/src\/(MenuPicker|ShortcutCards|CustomerLink)\.tsx$|^app\/src\/(cart|productSearch|shortcuts)\.ts$/, suites: /^live:order-speed$/ },
  // Clientes and Promoções.
  { files: /^app\/(server\/crm\/|server\/http\/crm\.ts$|src\/crm\/)/, suites: need(["core", "crm"], "store-security script:customers") },
  { files: /^app\/(server\/crm\/|src\/crm\/(baskets|engine|groups|habits|model|offers|reports|rhythm|second|segments|suggest|value)\.ts$)/, suites: /^(crm-.*|financial-ledger|print-events|profit|store-simulation)$/ },
  // The online store in the restaurant's system.
  { files: /^app\/(server\/store\/|server\/http\/store\.ts$|src\/store\/)/, suites: need(["core", "store"], "crm-orders live:loading live:settings") },
  { files: /^app\/(server\/store\/|src\/store\/(config|hours|model|pix|status)\.ts$)/, suites: /^store-/ },
  // Slips, iFood and WhatsApp, where they take part in orders.
  { files: /^app\/(server\/printing\/|src\/(ThermalPrint\.tsx|printing\.ts)$)/, suites: need(["core"], "fixtures health packing paper-kitchen live:paper-kitchen pizza-drinks print-* receipts shift stations live:health live:history live:printers") },
  { files: /^app\/(server\/ifood\/|src\/marketplace\.ts$)/, suites: need(["core"], "couriers ifood profit store-pix live:ifood") },
  // Real customers. The simulation and the pilot do not use these, and orders are created by the shared code.
  { files: /^app\/(server\/messaging\/live\/|server\/http\/whatsapp\.ts$|src\/whatsapp\/|tests\/whatsapp-(live-tools|menu)\.ts$)/, suites: need(["core"], "fixtures relay whatsapp-access whatsapp-answers whatsapp-attendant whatsapp-connect whatsapp-inbox whatsapp-live whatsapp-options whatsapp-payments whatsapp-performance whatsapp-quality whatsapp-reliability whatsapp-second whatsapp-stock whatsapp-store-session store-whatsapp whatsapp-texts whatsapp-tunnel data crm-people health settings live:messaging live:settings live:loading") },
  { files: /^app\/tests\/whatsapp-((baseline|learned)\.json|challenges\.ts)$/, suites: /^whatsapp-quality$/ },
  { files: /^app\/tests\/whatsapp-(attendant(-cases|-holdout(-[2345678])?)?|notation|quality-tools)\.ts$/, suites: /^whatsapp-(attendant|quality)$/ },
  { files: /^app\/server\/messaging\/ai\/(interpret|pilot)\.ts$/, suites: need(["core", "messaging"], "live:settings") },
  { files: /^app\/(server\/messaging\/|server\/http\/(guide|actionConnect)\.ts$|src\/(GuidedOrder|Messaging|OrderNotices)\.tsx$|src\/(guide|messageSuggestions)\.ts$)/, suites: need(["core", "messaging"], "live:loading live:settings") },
]
areas.push(...shared)

/** The names of the suites a change needs, or "all". Paths start at the repository's root. */
export function affected(files: string[], all: string[]): "all" | string[] {
  const chosen = new Set<string>()
  for (const file of files) {
    // A suite's own file.
    const own = /^app\/tests\/(?:(live|store)\/)?([\w-]+)\.(integration|browser|spec)\.ts$/.exec(file)
    const name = own && (own[1] ? own[1] + ":" : own[3] === "browser" ? "script:" : "") + own[2]
    if (name === "live:shift") { chosen.add("shift"); continue }
    if (name && all.includes(name)) { chosen.add(name); continue }
    const found = areas.filter(area => area.files.test(file))
    if (!found.length) return "all"
    for (const area of found) for (const suite of all) if (area.suites.test(suite)) chosen.add(suite)
  }
  // Quick, and they read files that no rule here knows about.
  return files.length ? all.filter(suite => suite === "unit" || chosen.has(suite)) : []
}
export const areaRules = areas
