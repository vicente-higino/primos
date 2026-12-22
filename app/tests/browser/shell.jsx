import { StrictMode, useState } from "react"
import { useHistoryView } from "../../src/navigation"
import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import { Connection, Operator, Page, PageFooter, Screen, TopBar, ViewNav } from "../../src/Shell"
import { Brand } from "../../src/ui"
import PasswordButton from "../../src/PasswordDialog"
import PinButton from "../../src/PinDialog"
import ManagerPanel from "../../src/ManagerPanel"
import { LiveContext } from "../../src/live"

// A fictional manager who sees every view. ?views=3 trims the list, ?name= sets the login, ?state=offline changes the connection,
// ?tall=1 makes each view long enough to scroll (?tall=cash only that one), ?manager=1 shows the real Gestão sections (offline, so nothing loads).
const params = new URLSearchParams(location.search)
const all = [
  { view: "orders", label: "Pedidos" }, { view: "kitchen", label: "Cozinha" }, { view: "delivery", label: "Entregas" },
  { view: "cash", label: "Caixa" }, { view: "menu", label: "Cardápio" }, { view: "stock", label: "Estoque" }, { view: "manager", label: "Gestão" },
]
const views = all.slice(0, Number(params.get("views") ?? all.length))
const paths = Object.fromEntries(all.map(v => [v.view, v.label.normalize("NFD").replace(/[^a-z]/gi, "").toLowerCase()]))

function Fixture() {
  const [active, setActive] = useHistoryView(paths, "orders", true)
  const [loggedOut, setLoggedOut] = useState(false)
  return <Screen>
    <TopBar>
      <Brand />
      <ViewNav items={views} active={active} select={setActive} />
      <Connection state={params.get("state") ?? "online"} />
      <Operator name={params.get("name") ?? "ana.teste"} role="Gerente" logout={() => setLoggedOut(true)}><PinButton /><PasswordButton /></Operator>
    </TopBar>
    <Page><h1>{all.find(v => v.view === active).label}</h1>
      {params.has("manager") && active === "manager" && <LiveContext value={{ online: false, clock: Date.now() }}>
        <ManagerPanel orders={[]} drawer={null} open={setActive}
          staff={{ login: "ana.teste", role: { id: 1, name: "Gerente" }, permissions: ["reports.view", "staff.manage"] }} />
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
