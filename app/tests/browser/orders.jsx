import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import OrdersBoard from "../../src/OrdersBoard"
import KitchenBoard from "../../src/KitchenBoard"
import KitchenDisplay, { Ticket } from "../../src/KitchenDisplay"
import { LiveContext } from "../../src/live"
import fixture from "../../shared/demo-orders.json"

const clock = Date.now()
const late = {
  ...fixture[0], source: "Counter", orderType: "Dine in",
  createdAt: new Date(clock - 900_000).toISOString(), promisedAt: new Date(clock - 600_000).toISOString(),
  preparingAt: new Date(clock - 300_000).toISOString(),
  stationTasks: [{ station: "Grill", status: "preparing" }],
}
const deadlines = [late, { ...late, id: "warning", number: "1101", promisedAt: new Date(clock + 300_000).toISOString() },
  { ...late, id: "later", number: "1102", promisedAt: new Date(clock + 360_000).toISOString() }]
const ready = {
  ...late, id: "ready", number: "999", customer: "Mesa sem identificação", status: "ready",
  stationTasks: [{ station: "Grill", status: "ready" }],
}

// ?scenario=wait: two ready tickets, one waiting past the alert, beside the late one.
const scenario = new URLSearchParams(location.search).get("scenario")
const readySince = minutes => new Date(clock - minutes * 60_000).toISOString()
// ?scenario=colors: one ticket per row colour, plus a new one that gets none.
const onTime = { promisedAt: new Date(clock + 20 * 60_000).toISOString() }
// ?scenario=just: a new and a ready ticket under a minute old, which show no minutes.
const orders = scenario === "just"
  ? [{ ...late, ...onTime, id: "just-new", number: "994", status: "new", createdAt: readySince(0), stationTasks: [{ station: "Grill", status: "pending" }] },
    { ...ready, ...onTime, id: "just-ready", number: "993", readyAt: readySince(0) }]
  : scenario === "wait"
  ? [late, { ...ready, id: "recent", number: "998", readyAt: readySince(3) }, { ...ready, id: "cold", number: "997", readyAt: readySince(14) }]
  : scenario === "colors"
  ? [late, { ...ready, readyAt: readySince(2) }, { ...late, ...onTime, id: "cooking", number: "996" },
    { ...late, ...onTime, id: "fresh", number: "995", status: "new", stationTasks: [{ station: "Grill", status: "pending" }] }]
  : [late, { ...ready, paid: scenario === "paid", receipt: scenario === "paid" ? { id: 2, method: "pix", remaining: 40,
    parts: [{ id: 2, method: "pix", remaining: 10 }, { id: 1, method: "cash", remaining: 30 }] } : undefined }]

// ?scenario=combo: two burgers with their own changes, then an option of the combo itself.
const comboPart = (component, name, instruction) => ({ station: "Grill", name, amount: 0, unit: "un", component, instruction })
const combo = { ...late, stationTasks: [{ station: "Grill", status: "pending" }], lines: [{
  id: "combo", name: "Combo casal", quantity: 1, stations: ["Grill", "Packing"], parts: [
    comboPart("duplo", "X-duplo", "1× X-duplo"),
    ...["Sem maionese", "Sem milho", "Carne: 2× Hambúrguer"].map(text => comboPart("duplo", text, text)),
    { station: "Grill", name: "Hambúrguer", amount: 2, unit: "un", component: "duplo" },
    comboPart("simples", "Hambúrguer", "1× Hambúrguer"),
    ...["Sem maionese", "Carne: Hambúrguer de picanha"].map(text => comboPart("simples", text, text)),
    comboPart(undefined, "Molho: Barbecue", "Molho: Barbecue"),
  ] }] }

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}>
      <LiveContext.Provider value={{ online: true, clock, couriers: [], connection: "online", demo: true }}>
        {scenario === "board" ? <KitchenBoard orders={deadlines} canAdvance={false} />
          : scenario === "station" ? <KitchenDisplay orders={deadlines} station="Grill" />
          : scenario === "combo" ? <Ticket station="Grill" clock={clock} online readOnly order={combo} /> : scenario === "kitchen" ? <Ticket station="Packing" clock={clock} online readOnly order={{
          ...late, revision: 1, notes: "Tudo sem sal", stationTasks: [{ station: "Packing", status: "pending" }],
          lines: late.lines.map((line, i) => ({ ...line, quantity: line.quantity + (i === 0 ? 1 : 0), prepared: { Packing: line.quantity } })),
        }} /> : <OrdersBoard orders={orders} history={[{ ...late, status: "completed" }]}
          access={{ "orders.create": true, "orders.editAny": true }}
          receive={(id, finish) => { document.title = (finish ? "payment " : "collect ") + id }}
          finish={async id => { document.title = "finish " + id }}
          correct={(order, action) => { document.title = action + " " + order.id }} />}
      </LiveContext.Provider>
    </ThemeProvider>
  </StyledEngineProvider>,
)
