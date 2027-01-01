import { linked } from "./linked.ts"
import "./store.css"
import { createRoot } from "react-dom/client"
import App from "./App.tsx"
import WhatsappStart from "./WhatsappStart.tsx"

createRoot(document.getElementById("root")!).render(linked ? <WhatsappStart><App /></WhatsappStart> : <App />)
