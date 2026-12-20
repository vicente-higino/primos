import { useState } from "react"
import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import { menuItems } from "../../src/catalog"
import { initialChoices } from "../../src/recipes"
import { Options } from "../../src/MenuPicker"

// One seed burger open in the item editor, with its removals and add-ons.
const item = menuItems.find(item => item.name === "Big primo")
function Picker() {
  const [line, setLine] = useState({ id: "l1", productId: item.id, name: item.name, quantity: 1, changes: initialChoices(item, menuItems) })
  return <main className="mx-auto max-w-[720px] p-4"><Options menuItems={menuItems} line={line} update={setLine} /></main>
}

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}><Picker /></ThemeProvider>
  </StyledEngineProvider>)
