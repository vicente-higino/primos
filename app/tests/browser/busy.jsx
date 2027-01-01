import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import DeliveryBoard from "../../src/DeliveryBoard"
import KitchenBoard from "../../src/KitchenBoard"
import KitchenDisplay from "../../src/KitchenDisplay"
import Operations from "../../src/Operations"
import OrdersBoard from "../../src/OrdersBoard"
import { LiveContext } from "../../src/live"
import { busyCouriers, busyKitchen, busyStations } from "../busy-kitchen"

// A busy fictional restaurant. ?screen=board|kds|orders|delivery|now, ?count= orders, ?stations= of the KDS,
// ?paper=1 for slips only, ?offline=1 without the server. A test replaces the orders or the time with a "busy" event.
const params = new URLSearchParams(location.search)
const screen = params.get("screen") ?? "board"
const [station, ...otherStations] = (params.get("stations") ?? "Grill").split(",")
const access = Object.fromEntries(["orders.view", "orders.create", "orders.editAny", "kitchen.view", "kitchen.advance", "delivery.dispatch"].map(id => [id, true]))
const start = Date.now()
const all = busyKitchen(Number(params.get("count") ?? 24), start)

function Fixture() {
  const [orders, setOrders] = useState(all)
  const [clock, setClock] = useState(start)
  const [online, setOnline] = useState(!params.has("offline"))
  useEffect(() => {
    const change = event => {
      const { change, minutes, online } = event.detail
      if (change) setOrders(list => change(list))
      if (minutes) setClock(now => now + minutes * 60_000)
      if (online !== undefined) setOnline(online)
    }
    addEventListener("busy", change)
    return () => removeEventListener("busy", change)
  }, [])
  const open = (...to) => { document.title = "open " + JSON.stringify(to) }
  return <LiveContext.Provider value={{ online, connection: online ? "online" : "offline", clock, stations: busyStations, couriers: busyCouriers, paper: params.has("paper"),
    seenAt: start, lowStock: 0, demo: true, retry: () => {}, setError: () => {} }}>
    {screen === "kds" ? <KitchenDisplay orders={orders.filter(o => o.status !== "ready")} screen={{ station, otherStations }} />
      : <div className="p-4">{screen === "orders" ? <OrdersBoard orders={orders} history={[]} access={access} openDelivery={() => open("delivery")}
        receive={id => open("receive", id)} finish={async id => {
          open("finish", id)
          if (params.has("refuse")) return false
          setOrders(list => list.filter(o => o.id !== id))
          return true
        }} />
        : screen === "delivery" ? <DeliveryBoard orders={orders} couriers={busyCouriers} areas={false} plan={{ version: 0, areas: [] }} newId={() => "x"} access={access} correct={() => {}} />
        : screen === "now" ? <Operations orders={orders} open={open} section={open} refresh={0} staff={{ login: "ana.teste", role: { id: 1, name: "Gerente" }, permissions: Object.keys(access) }} />
        : <KitchenBoard orders={orders} canAdvance />}</div>}
  </LiveContext.Provider>
}

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}><Fixture /></ThemeProvider>
  </StyledEngineProvider>,
)
