import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import CashBoard from "../../src/CashBoard"
import { LiveContext } from "../../src/live"
import { permissionList } from "../../src/permissions"
import fixture from "../../shared/demo-orders.json"

// A courier back with three fictional deliveries to settle, and one still on the road.
const clock = Date.now()
const couriers = [{ id: 1, name: "Ana Teste", active: true }]
const delivered = (number, collection, total, state = "delivered") => ({
  ...fixture[0], id: "d" + number, number: String(number), customer: "Cliente " + number, orderType: "Delivery", status: "ready", paid: false, total, revision: 0,
  delivery: { phone: "(21) 99999-0000", address: "Rua Fictícia, 1", reference: "", collection, fee: 5, arrival: new Date(clock + number * 60_000).toISOString(),
    state, version: 3, courierId: 1, tendered: collection === "cash" ? total + 10 : null, events: [] },
})
const orders = [delivered(21, "cash", 40), delivered(22, "pix", 30), delivered(23, "card", 25), delivered(24, "cash", 50, "dispatched")]
// Settled earlier in the shift: two by Ana, one reversed, and a counter sale. Order "old" is not in the live list.
const receipt = (id, orderId, method, amount, courier, reversal = null) => ({ id, orderId, number: String(id), method, amount, tendered: amount, courier,
  recordedBy: "caixa", refunded: false, completed: true, paidAt: new Date(clock).toISOString(), reversal })
const receipts = [receipt(11, "old", "cash", 42.5, "Ana Teste"), receipt(12, "old2", "pix", 18, "Ana Teste"),
  receipt(13, "old3", "card", 9, "Ana Teste", { actor: "gerente", reason: "Teste", at: new Date(clock).toISOString() }), receipt(14, "old4", "cash", 12)]
const drawer = { id: 7, openedBy: "caixa", openedAt: new Date(clock).toISOString(), opening: 100, totals: { cash: 0, pix: 0, card: 0 },
  expected: 100, refunds: [], receipts, correctionCount: 0, movements: [], deposits: 0, withdrawals: 0, closedAt: null, closedBy: null, counted: null, difference: null }
const staff = { login: "caixa", role: { id: 1, name: "Gerente" }, permissions: permissionList }

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}>
      <LiveContext.Provider value={{ online: true, clock, couriers }}>
        <CashBoard couriers={couriers} orders={orders} finished={[]} drawer={drawer} staff={staff} initialOrder={new URLSearchParams(location.search).get("order") ?? "d22"}
          correct={() => {}} />
      </LiveContext.Provider>
    </ThemeProvider>
  </StyledEngineProvider>,
)
