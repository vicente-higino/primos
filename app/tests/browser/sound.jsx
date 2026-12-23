import { useState } from "react"
import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import KitchenDisplay from "../../src/KitchenDisplay"
import KitchenBoard from "../../src/KitchenBoard"
import { LiveContext } from "../../src/live"
import fixture from "../../shared/demo-orders.json"

// Fictional tickets added one at a time. ?board shows Cozinha instead of a station screen.
const clock = Date.now()
const ticket = (id, stationTasks) => ({ ...fixture[0], id, number: id, status: "new", createdAt: new Date(clock).toISOString(),
  promisedAt: new Date(clock + 600_000).toISOString(), stationTasks })
const grill = [{ station: "Grill", status: "pending" }]
const board = new URLSearchParams(location.search).has("board")

function Screen() {
  const [orders, setOrders] = useState([ticket("901", grill)])
  const live = { online: true, clock, couriers: [], connection: "online", retry() {}, stations: undefined }
  return <LiveContext.Provider value={live}>
    <button onClick={() => setOrders(list => [...list, ticket(String(901 + list.length), grill)])}>Novo na chapa</button>
    <button onClick={() => setOrders(list => [...list, ticket(String(901 + list.length), [...grill, { station: "Packing", status: "pending" }])].map(o => ({ ...o })))}>Novo com embalagem</button>
    <button onClick={() => setOrders(list => list.map(o => ({ ...o })))}>Recarregar</button>
    {board ? <KitchenBoard orders={orders} canAdvance /> : <KitchenDisplay screen={{ station: "Grill" }} orders={orders} />}
  </LiveContext.Provider>
}

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}><Screen /></ThemeProvider>
  </StyledEngineProvider>,
)
