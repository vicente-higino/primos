import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import Alert, { type AlertProps } from "@mui/material/Alert"
import Button from "@mui/material/Button"
import useMediaQuery from "@mui/material/useMediaQuery"

export type ConnectionState = "connecting" | "online" | "offline"

const connectionTone: Record<ConnectionState, string> = {
  online: "text-ok",
  connecting: "text-muted",
  offline: "text-danger",
}

/** Keep the online status accessible when space is tight. Problems are always written out. */
export function Connection({ state, compact = false }: { state: ConnectionState; compact?: boolean }) {
  // "connection" stays for the KDS header layout until that screen is migrated.
  return <span role="status" className={`connection inline-flex items-center gap-[7px] text-sm before:size-2 before:shrink-0 before:rounded-full before:bg-current before:content-[''] ${connectionTone[state]}
    ${state === "online" ? "" : "max-[1220px]:in-[.staff]:order-1 max-[1220px]:in-[.staff]:w-full"}`}>
    <span className={`max-[540px]:hidden ${state === "online" ? "min-[730px]:max-[1220px]:in-[.staff]:sr-only" : ""}`}>{state === "online" ? "Servidor conectado" : state === "connecting" ? "Conectando…" : "Servidor indisponível"}</span>
    <span className={`hidden max-[540px]:inline ${compact && state === "online" ? "max-[540px]:sr-only" : ""}`}>{state === "online" ? "Conectado" : state === "connecting" ? "Conectando…" : "Sem servidor"}</span>
  </span>
}

/** Top bar. Terminals get a compact bar with the terminal name instead of navigation. */
export function TopBar({ terminal = false, children }: { terminal?: boolean, children: ReactNode }) {
  return <header className={`flex flex-wrap items-center border-b border-rule bg-white ${terminal
    ? "justify-between gap-4 px-[4%] py-2.5 max-[760px]:gap-2"
    : "staff gap-x-2 gap-y-1.5 px-[2%] py-2 min-[1220px]:gap-x-3 [&>[role=status]]:ml-auto max-[730px]:[&>strong]:mr-auto"}`}>
    {children}
  </header>
}

export function TerminalTitle({ children }: { children: ReactNode }) {
  return <strong className="mr-auto border-l border-rule pl-4">{children}</strong>
}

const sections = ["Canais", "Produtos", "Clientes e ofertas", "Administração"] as const
/** Ungrouped views stay on the bar. A short menu needs no second tap. */
export type NavItem<View extends string> = { view: View, label: string, open?: () => void, group?: typeof sections[number], count?: number }

function pendingDescription({ view, count }: NavItem<string>) {
  if (!count) return
  if (view === "online") return count === 1 ? "1 pedido online aguarda resposta" : `${count} pedidos online aguardam resposta`
  if (view === "messaging") return count === 1 ? "1 conversa do WhatsApp precisa da equipe" : `${count} conversas do WhatsApp precisam da equipe`
}

/** Keep the button name and position stable. Its accessible description gives the full count. */
function PendingCount({ count, inPanel = false }: { count?: number, inPanel?: boolean }) {
  if (!count) return null
  return <span aria-hidden="true" className={`pointer-events-none inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-xs font-bold text-white tabular-nums ring-1 ring-white ${inPanel ? "ml-auto shrink-0" : "absolute -top-1 right-0.5"}`}>
    {count > 99 ? "99+" : count}
  </span>
}

const tab = `flex-auto px-2 text-muted aria-pressed:bg-accent/10 aria-pressed:text-accent aria-pressed:shadow-[inset_0_-3px_var(--color-accent)]
  max-[540px]:bg-chip max-[540px]:px-0.5 max-[540px]:text-[clamp(.75rem,3.75vw,.94rem)] max-[540px]:aria-pressed:bg-pressed
  max-[540px]:aria-pressed:text-white max-[540px]:aria-pressed:shadow-none`

export function ViewNav<View extends string>({ items, active, select }: {
  items: NavItem<View>[]
  active: View
  select: (view: View) => void
}) {
  const wide = useMediaQuery("(min-width: 62rem)")
  const direct = items.filter(item => !item.group)
  const other = items.filter(item => item.group)
  const shortcuts = other.filter(item => items.length <= 4 || (wide && (item.view === "online" || item.view === "messaging")))
  const rest = other.filter(item => !shortcuts.includes(item))
  const hiddenCount = rest.reduce((sum, item) => sum + (item.count ?? 0), 0)
  const elsewhere = rest.find(item => item.view === active)
  const [more, setMore] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!more) return
    panel.current?.querySelector("button")?.focus({ preventScroll: true })
    const outside = (event: MouseEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !toggle.current?.contains(target)) setMore(false)
    }
    document.addEventListener("click", outside)
    return () => document.removeEventListener("click", outside)
  }, [more])

  function close() {
    setMore(false)
    toggle.current?.focus({ preventScroll: true })
  }
  function choose(item: NavItem<View>) {
    if (rest.includes(item)) close()
    else setMore(false)
    item.open?.()
    select(item.view)
  }

  // The expanded groups take a full row of the header, after the account controls.
  return <nav aria-label="Visualização" className="contents"
    onKeyDown={event => { if (event.key === "Escape" && more) close() }}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMore(false) }}>
    <div className="flex gap-1 in-[.staff]:mr-auto max-[730px]:order-2 max-[730px]:w-full">
      {[...direct, ...shortcuts].map(item => <Button key={item.view} variant="text" aria-pressed={active === item.view}
        aria-description={pendingDescription(item)} onClick={() => choose(item)} className={tab}>
        {item.label}<PendingCount count={item.count} />
      </Button>)}
      {rest.length > 0 && <Button ref={toggle} aria-expanded={more} aria-controls={more ? panelId : undefined}
        aria-label={elsewhere ? `Mais telas · ${elsewhere.label}` : "Mais telas"} aria-pressed={!!elsewhere}
        aria-description={hiddenCount ? rest.map(pendingDescription).filter(Boolean).join(" · ") : undefined}
        className={`${tab} gap-1.5 text-ink aria-expanded:border-ink max-[540px]:bg-white`}
        onClick={() => setMore(!more)}>
        Mais<span aria-hidden="true" className={`size-1.5 border-r-2 border-b-2 ${more ? "translate-y-0.5 rotate-225" : "-translate-y-0.5 rotate-45"}`} />
        <PendingCount count={hiddenCount} />
      </Button>}
    </div>
    {more && rest.length > 0 && <div id={panelId} ref={panel}
      className="order-last grid w-full grid-cols-[repeat(auto-fit,minmax(min(100%,155px),1fr))] gap-3 border-t border-rule py-3 max-[540px]:grid-cols-2 max-[540px]:gap-x-2">
      {sections.map(group => {
        const views = rest.filter(item => item.group === group)
        return views.length > 0 && <div key={group} role="group" aria-label={group} className="@container grid content-start gap-1.5">
          <strong className="text-sm">{group}</strong>
          {views.map(item => <Button key={item.view} variant="text" aria-pressed={active === item.view} onClick={() => choose(item)}
            aria-description={pendingDescription(item)}
            className="justify-start gap-1 bg-chip px-3 text-left text-ink aria-pressed:bg-pressed aria-pressed:text-white @max-[176px]:px-2 @max-[176px]:text-sm max-[540px]:px-2 max-[540px]:text-sm">
            {item.label}<PendingCount count={item.count} inPanel />
          </Button>)}
        </div>
      })}
    </div>}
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
      className="max-w-[16rem] gap-2 text-ink max-[1361px]:max-w-[9rem] max-[800px]:max-w-[8rem] max-[365px]:max-w-[7rem] max-[365px]:px-2">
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
