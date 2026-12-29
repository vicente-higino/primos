import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import DeliveryBoard from "../../src/DeliveryBoard"
import { LiveContext } from "../../src/live"
import fixture from "../../shared/demo-orders.json"

// Fictional deliveries, one per dispatch step, listed out of order on purpose.
const clock = Date.now()
const at = minutes => new Date(clock + minutes * 60_000).toISOString()
const event = (id, state, courierId, minutes) => ({ id, state, courierId, actor: "Teste", reason: null, createdAt: at(minutes) })
const couriers = [{ id: 1, name: "Ana Teste", active: true }, { id: 2, name: "Bruno Teste", active: true, pay: 6, login: "bruno.antigo" }, { id: 3, name: "Caio Antigo", active: false }, { id: 4, name: "Dora Arquivada", active: false, archived: true }]
const delivery = (number, state, status, extra = {}) => ({
  ...fixture[0], total: 40, id: "d" + number, number: String(number), customer: "Cliente " + number, orderType: "Delivery", status, paid: false,
  stationTasks: [{ station: "Packing", status: status === "ready" || status === "completed" ? "ready" : "pending" }],
  delivery: {
    phone: "(21) 99999-00" + number, address: "Rua Fictícia, " + number, reference: "", collection: "cash", fee: 5, arrival: at(30),
    state, version: 1, courierId: null, tendered: null, events: [], ...extra,
  },
})
const orders = [
  delivery(11, "dispatched", "ready", { courierId: 1, arrival: at(-5), events: [event(1, "dispatched", 1, -22)], latitude: -22.9, longitude: -43.2 }),
  delivery(12, "waiting", "preparing", { arrival: at(10) }),
  delivery(13, "delivered", "ready", { courierId: 2, tendered: 50, changeFloat: 10, courierPay: 6 }),
  delivery(14, "assigned", "ready", { courierId: 2, arrival: at(40) }),
  delivery(15, "waiting", "ready", { arrival: at(50), latitude: -22.903, longitude: -43.205 }),
  delivery(16, "assigned", "ready", { courierId: 2, arrival: at(45), version: 4, tendered: 50 }),
]

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}>
      <LiveContext.Provider value={{ online: true, clock, couriers }}>
        <DeliveryBoard orders={orders} couriers={couriers} areas={false} plan={{ version: 0, areas: [] }} newId={() => "x"}
          access={{ "orders.create": true, "orders.editAny": true, "delivery.dispatch": true, "delivery.couriers": true, "orders.cancel": true }}
          receive={id => { document.title = "receive " + id }}
          correct={(order, action) => { document.title = action + " " + order.id }} />
      </LiveContext.Provider>
    </ThemeProvider>
  </StyledEngineProvider>,
)
