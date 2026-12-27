import { createRoot } from "react-dom/client"
import GlobalStyles from "@mui/material/GlobalStyles"
import { StyledEngineProvider, ThemeProvider } from "@mui/material/styles"
import "../../src/index.css"
import { theme } from "../../src/theme"
import WhatsappAlert from "../../src/whatsapp/WhatsappAlert"
import WhatsappBoard from "../../src/whatsapp/WhatsappBoard"
import { HelpProvider } from "../../src/help/Help"
import { accessFrom, permissionList } from "../../src/permissions"
import { Page } from "../../src/Shell"
import { LiveContext } from "../../src/live"

// Fictional conversations served by the test itself. ?only= limits the permissions.
const who = new URLSearchParams(location.search), limited = who.get("only")?.split(",")
const access = accessFrom(limited ?? permissionList)
const live = { online: true, retry() {}, orders: [], clock: Date.now(), staff: { login: "gerente", permissions: limited ?? permissionList }, whatsapp: { on: true, waiting: 1, approvals: 1, problems: 1, alert: "Os créditos ou o limite da OpenAI acabaram" } }

createRoot(document.getElementById("root")).render(
  <StyledEngineProvider enableCssLayer>
    <GlobalStyles styles="@layer theme, base, mui, components, utilities;" />
    <ThemeProvider theme={theme}>
      <LiveContext.Provider value={live}>
        <HelpProvider views={[{ view: "messaging", label: "WhatsApp" }]} access={access}>
          <Page>
            <WhatsappAlert hidden={false} open={() => {}} />
            <WhatsappBoard access={access} order={({ number }, close) => <dialog open><p>Pedido aberto #{number}</p><button onClick={close}>Fechar</button></dialog>} />
          </Page>
        </HelpProvider>
      </LiveContext.Provider>
    </ThemeProvider>
  </StyledEngineProvider>,
)
