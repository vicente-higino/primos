import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import CashBoard from "../../src/CashBoard"
import { LiveContext } from "../../src/live"
import { defaultPayments } from "../../src/payments"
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
const names = { cash: "Dinheiro", pix: "Pix", card: "Cartão" }
const receipt = (id, orderId, method, amount, courier, reversal = null) => ({ id, orderId, number: String(id), method, methodName: names[method], amount, tendered: amount, courier,
  recordedBy: "caixa", refunded: false, completed: true, paidAt: new Date(clock).toISOString(), reversal })
const receipts = [receipt(11, "old", "cash", 42.5, "Ana Teste"), receipt(12, "old2", "pix", 18, "Ana Teste"),
  receipt(13, "old3", "card", 9, "Ana Teste", { actor: "gerente", reason: "Teste", at: new Date(clock).toISOString() }), receipt(14, "old4", "cash", 12)]
const drawer = { id: 7, openedBy: "caixa", openedAt: new Date(clock).toISOString(), opening: 100, totals: { cash: 0, pix: 0, card: 0 }, repaid: 0,
  methods: Object.keys(names).map(method => ({ method, name: names[method], category: method, amount: 0, count: 0 })),
  expected: 100, refunds: [], receipts, correctionCount: 0, movements: [], deposits: 0, withdrawals: 0, closedAt: null, closedBy: null, counted: null, difference: null, kept: null, differenceReason: null, differenceBy: null }
window.drawer = drawer
const query = new URLSearchParams(location.search)
const methods = defaultPayments.methods.map(m => m.id === "pix" && query.has("confirm") ? { ...m, confirm: true } : m)
if (query.has("fiado")) methods.push({ ...methods[0], id: "fiado", name: "Fiado", category: "customerCredit" })
const payments = { ...defaultPayments, methods }
// ?operator: may run their own drawer but not see every shift.
const staff = { login: "caixa", role: { id: 1, name: "Gerente" },
  permissions: query.has("operator") ? ["orders.view", "cash.operate"] : permissionList }

// ?counter: a counter sale whose payment comes back in the live list, as after a reload of the snapshot.
const sale = { ...fixture[0], id: "c30", number: "30", customer: "Cliente 30", orderType: "Pickup", status: "ready", paid: false, total: 12, revision: 0 }
const paidSale = { ...sale, paid: true, receipt: { id: 30, method: "pix", name: "Pix", remaining: 12 } }
function Caixa() {
  const [paid, setPaid] = useState(false)
  const [shift, setShift] = useState(drawer)
  useEffect(() => { window.setShift = change => setShift(now => ({ ...now, ...change })) }, [])
  useEffect(() => {
    if (!query.has("counter")) return
    window.payElsewhere = () => setPaid(true)
    const original = window.fetch
    window.fetch = async (...args) => {
      const response = await original(...args)
      if (String(args[0]).endsWith("/api/cash")) setTimeout(() => setPaid(true), 50)
      return response
    }
    return () => { window.fetch = original }
  }, [])
  const counter = query.has("counter")
  // ?refunds: more completed orders than fit in the list, from tables without a name.
  const finished = query.has("refunds") ? Array.from({ length: 12 }, (_, i) => ({ ...paidSale, id: "f" + i, number: String(50 + i), orderType: "Dine in",
    customer: i % 2 ? "" : "Cliente fictício com um nome bem comprido", status: "completed" })) : []
  return <CashBoard couriers={couriers} orders={counter ? [paid ? paidSale : sale] : orders} finished={finished} staff={staff} correct={(order, action) => { window.corrected = [order.id, action] }}
    drawer={paid ? { ...drawer, receipts: [receipt(30, "c30", "pix", 12)] } : shift} initialOrder={counter ? "" : query.get("order") ?? "d22"} />
}

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}>
      <LiveContext.Provider value={{ online: true, agent: query.has("agent") ? { drawer: query.get("agent") !== "closed", hours: true, open: true, change: null } : undefined, payments, clock, couriers, left: query.has("left") ? { shiftId: 6, amount: 200, by: "ana", at: new Date(clock).toISOString() } : null }}>
        <Caixa />
      </LiveContext.Provider>
    </ThemeProvider>
  </StyledEngineProvider>,
)
