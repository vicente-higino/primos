import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import OrdersBoard from "../../src/OrdersBoard"
import { LiveContext } from "../../src/live"
import fixture from "../../shared/demo-orders.json"

const clock = Date.now()
const late = {
  ...fixture[0], source: "Counter", orderType: "Dine in",
  createdAt: new Date(clock - 900_000).toISOString(), promisedAt: new Date(clock - 600_000).toISOString(),
  stationTasks: [{ station: "Grill", status: "preparing" }],
}
const ready = {
  ...late, id: "ready", number: "999", customer: "Mesa sem identificação", status: "ready",
  stationTasks: [{ station: "Grill", status: "ready" }],
}

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}>
      <LiveContext.Provider value={{ online: true, clock, couriers: [] }}>
        <OrdersBoard orders={[late, ready]} history={[{ ...late, status: "completed" }]}
          access={{ "orders.create": true, "orders.editAny": true }}
          receive={id => { document.title = "payment " + id }}
          correct={(order, action) => { document.title = action + " " + order.id }} />
      </LiveContext.Provider>
    </ThemeProvider>
  </StyledEngineProvider>,
)
