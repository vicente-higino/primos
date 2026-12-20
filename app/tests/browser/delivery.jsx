import { useState } from "react"
import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import { menuItems } from "../../src/catalog"
import { initialChoices, previewLine } from "../../src/recipes"
import { MenuPicker } from "../../src/MenuPicker"
import DeliveryFields, { Collection } from "../../src/DeliveryFields"
import { collectionIssue, placeIssue } from "../../src/delivery"
import { initialPlan } from "../../src/areas"

// A phone delivery with one complete item, as App wires it: address first, Recebimento as the last step.
// Seed items get their ids from the database; the fixture numbers them.
const items = menuItems.map((row, index) => ({ ...row, id: "m" + index }))
const lineFor = row => ({ id: "d1", productId: row.id, name: row.name, quantity: 1, changes: initialChoices(row, items) })
const complete = row => { try { return !previewLine(lineFor(row), items).missing.length } catch { return false } }
const item = items.find(complete)
const start = { phone: "", address: "", reference: "", fee: "5,00", minutes: 30, collection: "prepaid", tendered: "" }

function Order() {
  const [lines, setLines] = useState([lineFor(item)])
  const [delivery, setDelivery] = useState(start)
  const [saved, setSaved] = useState(null)
  const total = 40
  const issue = placeIssue(delivery)
  const payment = delivery.collection === "prepaid" && !delivery.paid ? "Escolha o recebimento." : collectionIssue(delivery, total - 5)
  return <form noValidate className="grid h-dvh grid-rows-[auto_minmax(0,1fr)_auto]" onSubmit={event => {
    event.preventDefault()
    setSaved({ collection: delivery.collection, paid: delivery.paid ?? null, tendered: delivery.tendered, address: delivery.address })
  }}>
    <MenuPicker startDetails menuItems={items} lines={lines} update={setLines} newId={() => "d" + Date.now()} close={() => {}}
      summary="Telefone · Entrega" total={total} issue={issue} fee={5} saving={false} blocked={false}
      notice={saved && <output data-testid="saved">{JSON.stringify(saved)}</output>}
      checkout={{ title: "Recebimento", issue: payment, content: <Collection value={delivery} update={setDelivery} total={total} takesCash /> }}>
      <DeliveryFields plan={initialPlan} value={delivery} update={setDelivery} total={total} />
    </MenuPicker>
  </form>
}

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}>
      <Order />
    </ThemeProvider>
  </StyledEngineProvider>)
