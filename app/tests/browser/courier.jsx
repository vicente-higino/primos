import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import CourierScreen from "../../src/CourierScreen"
import { Page } from "../../src/Shell"
import { LiveContext } from "../../src/live"
import fixture from "../../shared/demo-orders.json"

// What the server sends a courier: only their own open deliveries, fictional data.
// ?login= and ?device= stand for another account or a phone registered again.
const who = new URLSearchParams(location.search)
const clock = Date.now()
const at = minutes => new Date(clock + minutes * 60_000).toISOString()
const stop = (number, state, collection, extra = {}) => ({
  ...fixture[0], id: "c" + number, number: String(number), customer: "Cliente " + number, orderType: "Delivery", status: "ready", total: 40,
  lines: [], stationTasks: [],
  delivery: { phone: "(21) 98888-00" + number, address: "Rua Fictícia, " + number, reference: "Portão azul", collection, fee: 5, arrival: at(15),
    state, version: 2, courierId: 1, tendered: null, events: [], ...extra },
})
const orders = [stop(31, "assigned", "pix", { address: "Rua Fictícia, 31, apto 2, Centro · Nova Iguaçu, CEP 26000-000", draft: { text: "Rua Fictícia", number: "31", extra: "apto 2", match: { street: "Rua Fictícia", district: "Centro", city: "Nova Iguaçu" } } }), { ...stop(32, "dispatched", "cash", { tendered: 50, changeFloat: 10, latitude: -22.805, longitude: -43.315 }), source: "WhatsApp" }, stop(33, "failed", "card", { arrival: at(-4) }),
  { ...stop(34, "dispatched", "prepaid", { arrival: at(-6), reference: "" }), source: "WhatsApp", simulatedChat: true }]

if (who.has("pins")) orders[3].delivery = { ...orders[3].delivery, latitude: -22.81, longitude: -43.32, arrival: at(20) }

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}>
      <LiveContext.Provider value={{ restaurant: who.has("home") ? { lat: -22.81, lng: -43.321 } : undefined, online: true, retry() {}, device: who.get("device") ?? "d1", staff: { login: who.get("login") ?? "ana" }, clock, couriers: [{ id: 1, name: "Ana Teste", active: true }] }}>
        <Page><CourierScreen orders={orders} /></Page>
      </LiveContext.Provider>
    </ThemeProvider>
  </StyledEngineProvider>,
)
