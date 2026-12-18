import type { ReactNode } from "react"
import Alert, { type AlertProps } from "@mui/material/Alert"
import Button from "@mui/material/Button"

export type ConnectionState = "connecting" | "online" | "offline"

const connectionTone: Record<ConnectionState, string> = {
  online: "text-ok",
  connecting: "text-muted",
  offline: "text-danger",
}

export function Connection({ state }: { state: ConnectionState }) {
  // "connection" stays for the KDS header layout until that screen is migrated.
  return <span role="status" className={`connection inline-flex items-center gap-[7px] text-sm before:size-2 before:shrink-0 before:rounded-full before:bg-current before:content-[''] ${connectionTone[state]}`}>
    {state === "online" ? "Servidor conectado" : state === "connecting" ? "Conectando…" : "Servidor indisponível"}
  </span>
}

/** Top bar. Terminals get a compact bar with the terminal name instead of navigation. */
export function TopBar({ terminal = false, children }: { terminal?: boolean, children: ReactNode }) {
  return <header className={`flex flex-wrap items-center justify-between border-b border-rule bg-white px-[4%] ${terminal
    ? "gap-4 py-2.5 max-[760px]:gap-2"
    : "gap-x-[2vw] gap-y-1.5 max-[940px]:pt-2"}`}>
    {children}
  </header>
}

export function TerminalTitle({ children }: { children: ReactNode }) {
  return <strong className="mr-auto border-l border-rule pl-4">{children}</strong>
}

export type NavItem<View extends string> = { view: View, label: string, open?: () => void }

// Phones use a grid so every view stays one tap away; the column count keeps rows even.
function phoneColumns(count: number) {
  if (count === 2 || count === 4) return "max-[540px]:grid-cols-2"
  if (count === 7) return "max-[540px]:grid-cols-4 max-[364px]:grid-cols-3"
  return "max-[540px]:grid-cols-3"
}

export function ViewNav<View extends string>({ items, active, select }: {
  items: NavItem<View>[]
  active: View
  select: (view: View) => void
}) {
  const wideLast = items.length === 7 ? "max-[540px]:col-span-2 max-[364px]:col-span-full" : ""
  return <nav aria-label="Visualização" className={`mr-auto flex flex-wrap items-center gap-3 max-[940px]:order-3 max-[940px]:w-full max-[940px]:gap-2 max-[540px]:grid max-[540px]:pb-2 ${phoneColumns(items.length)}`}>
    {items.map((item, index) => <Button key={item.view} variant="text" aria-pressed={active === item.view}
      onClick={() => { item.open?.(); select(item.view) }}
      className={`rounded-none px-4 py-[18px] text-muted aria-pressed:text-accent aria-pressed:shadow-[inset_0_-3px_var(--color-accent)]
        max-[940px]:flex-auto max-[940px]:px-2 max-[940px]:py-2.5
        max-[540px]:rounded-[5px] max-[540px]:bg-chip max-[540px]:px-0.5 max-[540px]:text-[.92rem]
        max-[540px]:aria-pressed:bg-pressed max-[540px]:aria-pressed:text-white max-[540px]:aria-pressed:shadow-none
        ${index === items.length - 1 ? wideLast : ""}`}>
      {item.label}
    </Button>)}
  </nav>
}

export function Operator({ name, role, logout }: { name: string, role: string, logout: () => void }) {
  return <div className="ml-auto flex items-center gap-3 text-[.9rem] [overflow-wrap:anywhere] max-[540px]:w-full max-[540px]:justify-between">
    <span>{name} · {role}</span>
    <Button onClick={logout}>Sair</Button>
  </div>
}

/** Page body below the top bar. "queue" stays for screen layouts that still target it. */
export function Page({ children }: { children: ReactNode }) {
  return <main className="queue mx-auto my-7 w-[min(92%,1600px)] max-[660px]:mt-[18px]">{children}</main>
}

/** A notice above the page content, with an optional action beside the message. */
export function Notice({ severity, action, children, role }: {
  severity: AlertProps["severity"]
  action?: ReactNode
  role?: "alert" | "status"
  children: ReactNode
}) {
  return <Alert severity={severity} role={role ?? (severity === "error" ? "alert" : "status")} action={action}
    className="mb-4 flex-wrap [overflow-wrap:anywhere] [&_.MuiAlert-action]:py-0 [&_.MuiAlert-message]:flex-[1_1_12rem]">
    {children}
  </Alert>
}

export function PageFooter({ children }: { children?: ReactNode }) {
  return <footer className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-rule py-4 text-[.9rem] text-muted">
    Protótipo local
    {children}
  </footer>
}
