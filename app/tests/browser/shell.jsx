import { StrictMode, useState } from "react"
import { useHistoryView } from "../../src/navigation"
import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import { Connection, Operator, Page, PageFooter, Screen, TopBar, ViewNav } from "../../src/Shell"
import { Brand } from "../../src/ui"
import FeatureSearch from "../../src/FeatureSearch"
import PasswordButton from "../../src/PasswordDialog"
import PinButton from "../../src/PinDialog"
import ManagerPanel from "../../src/ManagerPanel"
import { LiveContext } from "../../src/live"

// A fictional manager who sees every view. ?views=3 trims the list, ?name= sets the login, ?state=offline changes the connection,
// ?tall=1 makes each view long enough to scroll (?tall=cash only that one), ?many=1 adds channels, other screens and search, ?manager=1 shows the real Gestão sections.
const params = new URLSearchParams(location.search)
const all = [
  { view: "orders", label: "Pedidos" },
  ...params.has("many") ? [
    { view: "online", label: "Pedidos online", group: "Canais" }, { view: "messaging", label: "WhatsApp", group: "Canais" },
    { view: "finance", label: "Financeiro", group: "Administração" }, { view: "customers", label: "Clientes", group: "Clientes e ofertas" },
    { view: "promotions", label: "Promoções", group: "Clientes e ofertas" },
  ] : [],
  { view: "kitchen", label: "Cozinha" }, { view: "delivery", label: "Entregas" }, { view: "cash", label: "Caixa" },
  { view: "menu", label: "Cardápio", group: "Produtos" }, { view: "stock", label: "Estoque", group: "Produtos" },
  { view: "manager", label: "Gestão", group: "Administração" },
]
const views = all.slice(0, Number(params.get("views") ?? all.length))
const paths = Object.fromEntries(all.map(v => [v.view, v.label.normalize("NFD").replace(/[^a-z]/gi, "").toLowerCase()]))

const operations = params.has("operations")
const clock = Date.now()
const tickets = [-7, 4, 6, -10, -20, -30].map((minutes, i) => ({
  id: String(i), number: 100 + i, promisedAt: new Date(clock + minutes * 60000).toISOString(),
  status: i >= 4 ? "ready" : i ? "new" : "preparing", heldUntil: i === 3 ? "later" : undefined,
  stationTasks: ["Pizza", "Packing"].map(station => ({ station, status: "pending" })),
  lines: [], readyAt: i >= 4 ? new Date(clock - 7 * 60000).toISOString() : undefined, orderType: i >= 4 ? "Delivery" : "Pickup",
  delivery: i >= 4 ? { state: i === 4 ? "waiting" : "assigned", arrival: new Date(clock + 40 * 60000).toISOString(), events: [] } : undefined,
}))

function Fixture() {
  const [active, setActive] = useHistoryView(paths, "orders", true)
  const [loggedOut, setLoggedOut] = useState(false)
  return <Screen>
    <TopBar>
      <Brand />
      <ViewNav items={views} active={active} select={setActive} />
      <Connection state={params.get("state") ?? "online"} compact={params.has("many")} />
      {params.has("many") && <FeatureSearch views={views} access={{}} go={feature => setActive(feature.view)} />}
      <Operator name={params.get("name") ?? "ana.teste"} role="Gerente" logout={() => setLoggedOut(true)}><PinButton /><PasswordButton /></Operator>
    </TopBar>
    <Page><h1>{all.find(v => v.view === active).label}</h1>
      {params.has("manager") && active === "manager" && <LiveContext value={{ online: operations, clock, lowStock: 2 }}>
        <ManagerPanel orders={operations ? tickets : []} drawer={null} open={setActive}
          staff={{ login: "ana.teste", role: { id: 1, name: "Gerente" }, permissions: params.has("can") ? params.get("can").split(",") : operations ? ["reports.view", "orders.view", "kitchen.view", "stock.manage", "printers.manage", "data.manage"] : ["reports.view", "staff.manage"] }} />
      </LiveContext>}{loggedOut && <p>Saiu</p>}
      {["1", active].includes(params.get("tall")) && Array.from({ length: 80 }, (_, i) => <p key={i}>Linha {i + 1}</p>)}</Page>
    <PageFooter version="0.0.0" />
  </Screen>
}

// StrictMode, as in main.tsx: under the Vite dev server effects mount twice, which history entries must survive.
createRoot(document.getElementById("root")).render(<StrictMode>
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}><Fixture /></ThemeProvider>
  </StyledEngineProvider>
</StrictMode>)
