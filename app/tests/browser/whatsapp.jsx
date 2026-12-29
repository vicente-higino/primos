import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import AgentClosed from "../../src/whatsapp/AgentClosed"
import WhatsappAlert from "../../src/whatsapp/WhatsappAlert"
import { menuItems } from "../whatsapp-menu"
import WhatsappBoard from "../../src/whatsapp/WhatsappBoard"
import { HelpProvider } from "../../src/help/Help"
import { accessFrom, permissionList } from "../../src/permissions"
import { Page } from "../../src/Shell"
import { LiveContext } from "../../src/live"

// Fictional conversations served by the test itself. ?only= limits the permissions.
const who = new URLSearchParams(location.search), limited = who.get("only")?.split(",")
const access = accessFrom(limited ?? permissionList)
const minutes = Number(who.get("opens") ?? NaN)
const agent = who.has("agent") ? { drawer: who.get("agent") !== "closed", hours: !!minutes, open: minutes < 0, change: minutes > 0 ? new Date(Date.now() + minutes * 60_000).toISOString() : null } : undefined
const ids = options => options.map((option, i) => ({ ...option, id: "o" + i }))
const menu = { version: 1, canEdit: false, items: menuItems.map(p => ({ ...p, id: p.name, availability: "active", minutes: null, prices: {}, extras: ids(p.extras), groups: p.groups.map(g => ({ ...g, options: ids(g.options) })) })) }
// Both hold the fictional street, so the area has to be chosen.
const box = east => [{ lat: -22.7, lng: -43.5 }, { lat: -22.7, lng: east }, { lat: -22.8, lng: east }, { lat: -22.8, lng: -43.5 }]
const plan = { version: 1, feeCents: 700, minutes: 30, areas: [{ id: "a", name: "Centro", active: true, feeCents: 400, minutes: 30, points: box(-43.4) }, { id: "b", name: "Longe", active: true, feeCents: 900, minutes: 45, points: box(-43.3) }] }
const live = { menu, plan, agent, online: true, retry() {}, orders: [], clock: Date.now(), staff: { login: "gerente", permissions: limited ?? permissionList }, whatsapp: { on: true, waiting: 1, approvals: 1, problems: 1, alert: "Os créditos ou o limite da OpenAI acabaram" } }

// window.reload() stands for a notice of the server: the reports load again.
function Live({ children }) {
  const [orders, setOrders] = useState([])
  useEffect(() => { window.reload = () => setOrders([]) }, [])
  return <LiveContext.Provider value={{ ...live, orders }}>{children}</LiveContext.Provider>
}

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}>
      <Live>
        <HelpProvider views={[{ view: "messaging", label: "WhatsApp" }]} access={access}>
          <Page>
            <WhatsappAlert hidden={false} open={() => {}} />
            <section aria-label="Outra tela"><AgentClosed everywhere openCash={() => { document.title = "Caixa" }} /></section>
            <WhatsappBoard access={access} openCash={() => { document.title = "Caixa" }} order={({ number }, close) => <dialog open><p>Pedido aberto #{number}</p><button onClick={close}>Fechar</button></dialog>} />
          </Page>
        </HelpProvider>
      </Live>
    </ThemeProvider>
  </StyledEngineProvider>,
)
