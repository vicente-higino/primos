import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import Alert, { type AlertProps } from "@mui/material/Alert"
import Button from "@mui/material/Button"

export type ConnectionState = "connecting" | "online" | "offline"

const connectionTone: Record<ConnectionState, string> = {
  online: "text-ok",
  connecting: "text-muted",
  offline: "text-danger",
}

/** `compact` leaves only the dot on phones while connected. Any problem is still written out. */
export function Connection({ state, compact = false }: { state: ConnectionState; compact?: boolean }) {
  // "connection" stays for the KDS header layout until that screen is migrated.
  return <span role="status" className={`connection inline-flex items-center gap-[7px] text-sm before:size-2 before:shrink-0 before:rounded-full before:bg-current before:content-[''] ${connectionTone[state]}`}>
    <span className="max-[540px]:hidden">{state === "online" ? "Servidor conectado" : state === "connecting" ? "Conectando…" : "Servidor indisponível"}</span>
    <span className={`hidden max-[540px]:inline ${compact && state === "online" ? "max-[540px]:sr-only" : ""}`}>{state === "online" ? "Conectado" : state === "connecting" ? "Conectando…" : "Sem servidor"}</span>
  </span>
}

/** Top bar. Terminals get a compact bar with the terminal name instead of navigation. */
export function TopBar({ terminal = false, children }: { terminal?: boolean, children: ReactNode }) {
  return <header className={`flex flex-wrap items-center border-b border-rule bg-white px-[4%] ${terminal
    ? "justify-between gap-4 py-2.5 max-[760px]:gap-2"
    : "justify-end gap-x-[2vw] gap-y-1.5 max-[1180px]:pt-2 [&>[role=status]]:ml-auto"}`}>
    {children}
  </header>
}

export function TerminalTitle({ children }: { children: ReactNode }) {
  return <strong className="mr-auto border-l border-rule pl-4">{children}</strong>
}

/** `main` keeps the view on the first row of a phone when the rest go behind one button. */
export type NavItem<View extends string> = { view: View, label: string, open?: () => void, main?: boolean }

// Up to eight views, phones use a grid so every view stays one tap away; the column count keeps rows even.
function phoneColumns(count: number) {
  if (count === 2 || count === 4) return "max-[540px]:grid-cols-2"
  if (count === 7) return "max-[540px]:grid-cols-4 max-[364px]:grid-cols-3"
  return count > 8 ? "max-[540px]:grid-cols-16 max-[540px]:gap-x-1!" : "max-[540px]:grid-cols-3"
}

export function ViewNav<View extends string>({ items, active, select }: {
  items: NavItem<View>[]
  active: View
  select: (view: View) => void
}) {
  // More than eight would fill a phone: four stay in one row, and the last button opens the others below it.
  const folded = items.length > 8, [more, setMore] = useState(false)
  const main = folded ? [...items].sort((a, b) => Number(!!b.main) - Number(!!a.main)).slice(0, 4) : items
  const elsewhere = folded && items.find(item => item.view === active && !main.includes(item))
  const place = (item: NavItem<View>) => !folded ? "" : main.includes(item) ? "max-[540px]:order-1 max-[540px]:col-span-3 max-[540px]:min-w-0 max-[540px]:text-[.86rem]! max-[379px]:px-0! max-[379px]:text-[.78rem]! max-[339px]:text-[.72rem]!"
    : `max-[540px]:order-3 max-[540px]:col-span-8 ${more ? "" : "max-[540px]:hidden"}`
  const wideLast = items.length === 7 ? "max-[540px]:col-span-2 max-[364px]:col-span-full" : ""
  // Many views get their own row sooner, so the bar never wraps halfway through.
  const [ownRow, rowButton] = items.length > 8
    ? ["max-[1400px]:order-3 max-[1400px]:w-full max-[1400px]:gap-2 min-[541px]:max-[880px]:gap-0.5", "max-[1400px]:flex-auto max-[1400px]:px-2 max-[1400px]:py-2.5 min-[541px]:max-[880px]:px-0.5 min-[541px]:max-[880px]:text-[.86rem]"]
    : items.length > 5
    ? ["max-[1180px]:order-3 max-[1180px]:w-full max-[1180px]:gap-2", "max-[1180px]:flex-auto max-[1180px]:px-2 max-[1180px]:py-2.5"]
    : ["max-[940px]:order-3 max-[940px]:w-full max-[940px]:gap-2", "max-[940px]:flex-auto max-[940px]:px-2 max-[940px]:py-2.5"]
  return <nav aria-label="Visualização" className={`flex flex-wrap items-center gap-1 ${ownRow} max-[540px]:grid max-[540px]:pb-2 ${phoneColumns(items.length)}`}>
    {items.map((item, index) => <Button key={item.view} variant="text" aria-pressed={active === item.view}
      onClick={() => { setMore(false); item.open?.(); select(item.view) }}
      className={`rounded-none px-3 py-[18px] text-muted aria-pressed:text-accent aria-pressed:shadow-[inset_0_-3px_var(--color-accent)] ${rowButton}
        max-[540px]:rounded-[5px] max-[540px]:bg-chip max-[540px]:px-0.5 max-[540px]:text-[.92rem]
        max-[540px]:aria-pressed:bg-pressed max-[540px]:aria-pressed:text-white max-[540px]:aria-pressed:shadow-none
        ${index === items.length - 1 ? wideLast : ""} ${items.length > 11 ? "min-[541px]:max-[880px]:min-w-0 min-[541px]:max-[880px]:text-[.8rem]!" : ""} ${place(item)}`}>
      {item.label}
    </Button>)}
    {folded && <Button variant="text" aria-expanded={more} aria-label={elsewhere ? `Mais telas · ${elsewhere.label}` : "Mais telas"} onClick={() => setMore(!more)}
      className={`order-2 col-span-4 min-w-0 rounded-[5px] px-0.5 py-2.5 text-[.86rem] leading-tight max-[379px]:px-0 max-[379px]:text-[.78rem] max-[339px]:text-[.72rem] min-[541px]:hidden ${elsewhere ? "bg-pressed text-white" : "bg-chip text-muted"}`}>
      {elsewhere ? elsewhere.label : "Mais"}<span aria-hidden="true" className={`ml-1 text-[.6rem] ${more ? "rotate-180" : ""}`}>▼</span>
    </Button>}
  </nav>
}

/** One account button; its panel holds the role, account actions and Sair, kept away from the view buttons. */
export function Operator({ name, role, logout, children }: { name: string, role: string, logout: () => void, children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!wrapper.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener("pointerdown", outside)
    return () => document.removeEventListener("pointerdown", outside)
  }, [open])
  return <div ref={wrapper} className="relative"
    onKeyDown={event => {
      // Escape inside an account dialog (PIN) belongs to that dialog.
      if (event.key !== "Escape" || !open || (event.target as Element).closest("dialog")) return
      setOpen(false)
      toggle.current?.focus()
    }}>
    <Button ref={toggle} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}
      className="max-w-[16rem] gap-2 text-ink max-[540px]:max-w-[9.5rem] max-[340px]:max-w-[7.5rem]">
      <span className="truncate">{name}<span className="text-muted max-[1360px]:hidden"> · {role}</span></span>
      <span aria-hidden="true" className={`text-[.7rem] transition-transform ${open ? "rotate-180" : ""}`}>▼</span>
    </Button>
    {open && <div id={panelId} role="group" aria-label="Conta"
      className="absolute right-0 top-[calc(100%+6px)] z-20 grid w-[min(16rem,calc(100vw-2rem))] gap-3 rounded-[8px] border border-rule bg-white p-4 shadow-lg [overflow-wrap:anywhere]">
      <div className="grid">
        <strong>{name}</strong>
        <span className="text-[.9rem] text-muted">{role}</span>
      </div>
      {children && <div className="grid gap-2 [&>button]:w-full [&>button]:justify-start">{children}</div>}
      <div className="mt-2 border-t border-rule pt-3">
        <Button color="error" className="w-full justify-start" onClick={() => { setOpen(false); logout() }}>Sair</Button>
      </div>
    </div>}
  </div>
}

/** Top bar, page body and footer. At least as tall as the screen, so the footer stays at the bottom when the content is short. */
export function Screen({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh flex-col">{children}</div>
}

/** Page body below the top bar. */
export function Page({ children }: { children: ReactNode }) {
  return <main className="mx-auto my-7 w-[min(92%,1600px)] max-[660px]:mt-[18px]">{children}</main>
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

/** Goes after the page body, directly inside Screen. */
export function PageFooter({ version, children }: { version?: string; children?: ReactNode }) {
  return <footer className="mx-auto mt-auto flex w-[min(92%,1600px)] flex-wrap items-center justify-between gap-3 border-t border-rule py-4 text-[.9rem] text-muted">
    {version ? "Protótipo local · versão " + version : "Protótipo local"}
    {children}
  </footer>
}
