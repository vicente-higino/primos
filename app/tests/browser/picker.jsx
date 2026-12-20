import { useState } from "react"
import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import { menuItems } from "../../src/catalog"
import { initialChoices } from "../../src/recipes"
import { Options } from "../../src/MenuPicker"

// A seed burger with a fictional Carnes group (2 included, up to 3), its removals and add-ons.
const meat = (id, label, price) => ({ id, label, price, parts: [{ name: label, amount: 1, unit: "un", station: "Grill" }] })
const base = menuItems.find(item => item.name === "X-duplo")
const item = { ...base, groups: [{ label: "Carnes", min: 2, max: 3, extraPrice: 6, defaultLabel: "Bovina",
  options: [meat("bovina", "Bovina", 0), meat("frango", "Frango", 0), meat("premium", "Premium", 5)] }] }
const items = menuItems.map(other => other.id === item.id ? item : other)
function Picker() {
  const [line, setLine] = useState({ id: "l1", productId: item.id, name: item.name, quantity: 1, changes: initialChoices(item, items) })
  return <main className="mx-auto max-w-[720px] p-4"><Options menuItems={items} line={line} update={setLine} /></main>
}

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}><Picker /></ThemeProvider>
  </StyledEngineProvider>)
