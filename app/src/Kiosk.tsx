import { useLive } from "./live"
import FullscreenButton from "./FullscreenButton"
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import type { Menu } from "./catalog"
import type { NewRestaurantOrder } from "./domain"
import { draftTotal, previewLine, takesPackaging, withoutPackaging, type Draft } from "./recipes"
import { ApiError, submitKioskOrder } from "./api"
import { noBenefits, type TotemQuote } from "./crm/model"
import { quoteLines } from "./crm/quoteBody"
import useQuote from "./crm/useQuote"
import { money } from "./ticketLabels"
import { MenuPicker } from "./MenuPicker"
import { entryForm } from "./styles"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { Brand } from "./ui"

const center = "fixed inset-0 grid overflow-auto border-0 border-t-8 border-solid border-accent bg-canvas p-[clamp(18px,5vw,60px)]"
const panel = "m-auto grid w-[min(100%,720px)] gap-[clamp(18px,4vh,42px)] text-center [&_p]:text-[clamp(1.1rem,2vw,1.4rem)]"
const heading = "text-[clamp(2rem,6vw,4rem)] leading-[1.1]"
const large = "min-h-16 touch-manipulation text-[1.25rem]"

type Service = "Dine in" | "Pickup"
type Props = { menu: Menu; newId: () => string; /** Some promotion is in force: ask the server for the price. */ offers: boolean }
type Receipt = { number: string; total: number }

function ServiceChoices({ choose, disabled, selected, big = false }: {
  choose: (type: Service) => void; disabled: boolean; selected?: Service; big?: boolean
}) {
  const choice = `touch-manipulation border-2 border-ok text-ok hover:bg-ok hover:text-white aria-pressed:bg-ok aria-pressed:text-white ${big
    ? "min-h-[clamp(94px,18vh,170px)] text-[clamp(1.3rem,3vw,2rem)]" : "min-h-16 text-[1.25rem]"}`
  return <div className="grid grid-cols-[repeat(auto-fit,minmax(min(235px,100%),1fr))] gap-4">
    <Button type="button" className={choice} disabled={disabled} aria-pressed={selected === "Dine in"} onClick={() => choose("Dine in")}>Comer aqui</Button>
    <Button type="button" className={choice} disabled={disabled} aria-pressed={selected === "Pickup"} onClick={() => choose("Pickup")}>Para levar</Button>
  </div>
}

function KioskSale({ menu, online, newId, offers, initial, finish, cancel }: Props & {
  online: boolean
  initial: Service; finish: (receipt: Receipt) => void; cancel: () => void
}) {
  const [service, setService] = useState(initial)
  const [catalog] = useState(menu)
  const [lines, update] = useState<Draft[]>([])
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(false)
  const [prompt, setPrompt] = useState<"cancel" | "idle" | null>(null)
  const pending = useRef<NewRestaurantOrder | null>(null)
  const busy = useRef(false)
  const stale = menu.version !== catalog.version ||
    lines.some(l => !menu.items.some(i => i.id === l.productId))
  const unpacked = takesPackaging(service) ? withoutPackaging(lines, menu.items) : []
  const missing = lines.some(line => { try { return previewLine(line, catalog.items).missing.length > 0 } catch { return true } })
  const priced = useQuote<TotemQuote>(offers && lines.length && !missing && !stale ? { orderType: service, lines: quoteLines(lines) } : null, online, "/api/crm/totem")
  // Only a discount the customer is seeing is asked for. Without an answer the menu's price stands.
  const deal = priced.pending ? undefined : priced.quote
  const total = deal ? deal.totalCents / 100 : draftTotal(lines, catalog.items)

  useEffect(() => {
    if (saving) return
    if (prompt) {
      const timeout = window.setTimeout(cancel, 15_000)
      return () => window.clearTimeout(timeout)
    }
    let timer: number
    function reset() {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setPrompt("idle"), 75_000)
    }
    reset()
    window.addEventListener("pointerdown", reset)
    window.addEventListener("keydown", reset)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("pointerdown", reset)
      window.removeEventListener("keydown", reset)
    }
  }, [cancel, prompt, saving])

  async function send(event: FormEvent) {
    event.preventDefault()
    if (busy.current || !online || !lines.length || (unpacked.length && !retry) || priced.pending || (stale && !retry)) return
    if (!pending.current) {
      if (lines.some(line => previewLine(line, catalog.items).missing.length)) return
      pending.current = {
        id: newId(), source: "Kiosk", customer: "Totem", status: "new", orderType: service,
        createdAt: new Date().toISOString(), promisedAt: new Date(Date.now() + 1_200_000).toISOString(),
        total, menuVersion: catalog.version, ...(deal ? { benefits: { ...noBenefits, expectedCents: deal.totalCents } } : {}),
        lines: lines.map(line => ({ ...line, stations: previewLine(line, catalog.items).stations })),
      }
    }
    busy.current = true
    setSaving(true)
    setError("")
    try {
      finish(await submitKioskOrder(pending.current))
    } catch (reason) {
      if (reason instanceof ApiError && reason.status < 500) {
        pending.current = null
        setRetry(false)
        // The price may have changed with the hour.
        priced.again()
        setError(reason.message)
      } else {
        setRetry(true)
      }
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const blocked = retry || stale || !!prompt
  return <form className="h-dvh" noValidate autoComplete="off" onSubmit={send} onKeyDown={event => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
  }}>
    <div className={entryForm} inert={blocked || saving}>
      <MenuPicker kiosk packed={takesPackaging(service)} newId={newId} menuItems={stale ? catalog.items : menu.items} lines={lines} update={update}
        summary={service === "Pickup" ? "Para levar" : "Comer aqui"} saving={saving} total={total}
        blocked={!online || blocked || priced.pending || !!unpacked.length} close={() => setPrompt("cancel")} fee={null} issue=""
        benefits={!!deal?.items.length && <ul aria-label="Descontos" className="m-0 grid list-none gap-1 border-0 border-t-2 border-solid border-ok p-0 pt-3 font-semibold text-ok">
          {deal.items.map((item, i) => <li key={i} className="flex justify-between gap-3"><span>{item.name}</span><span className="shrink-0">− {money(item.cents / 100)}</span></li>)}
        </ul>}
        notice={(!online || error || !!unpacked.length) && <p role="alert" className="mb-2 text-danger">{!online ? "Sem conexão. Aguarde para confirmar." : error || "Hoje só para comer aqui: " + unpacked.join(", ") + "."}</p>}>
        <Typography variant="h2">Onde vai comer?</Typography>
        <ServiceChoices choose={setService} disabled={saving} selected={service} />
      </MenuPicker>
    </div>
    {blocked && <div className={center} role="alertdialog" aria-modal="true" aria-labelledby="kiosk-prompt"
      onClick={event => {
        if (prompt && event.target === event.currentTarget) setPrompt(null)
      }}>
      <div className={panel}>
        <Typography variant="h1" className={heading} id="kiosk-prompt">{prompt === "idle" ? "Ainda está aí?" : prompt ? "Cancelar pedido?" :
          retry ? "Confirmação pendente" : "O cardápio mudou"}</Typography>
        {prompt ? <>
          <p>Em 15 segundos, a tela volta ao início e limpa suas escolhas.</p>
          <Button autoFocus type="button" variant="contained" color="primary" className={large} onClick={() => setPrompt(null)}>Continuar pedido</Button>
          <Button type="button" className={large} onClick={cancel}>Limpar e sair</Button>
        </> : retry ? <>
          <p>Repita a confirmação do mesmo pedido ou peça ajuda no caixa antes de fazer outro.</p>
          <Button autoFocus type="submit" variant="contained" color="primary" className={large} disabled={!online || saving}>{saving ? "Confirmando…" : "Tentar novamente"}</Button>
          <Button type="button" className={large} disabled={saving} onClick={cancel}>Voltar ao início</Button>
        </> : <>
          <p>Confira os novos preços e produtos antes de pedir. Nenhum pedido foi enviado.</p>
          <Button type="button" autoFocus variant="contained" color="primary" className={large} onClick={cancel}>Recomeçar</Button>
        </>}
      </div>
    </div>}
  </form>
}

export default function Kiosk(props: Props) {
  const { online } = useLive()
  const [service, setService] = useState<Service | null>(null)
  const clearService = useCallback(() => setService(null), [])
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  useEffect(() => {
    if (!receipt) return
    const timeout = window.setTimeout(() => setReceipt(null), 20_000)
    return () => window.clearTimeout(timeout)
  }, [receipt])

  return <main className="h-dvh bg-white">
    {service ? <KioskSale {...props} online={online} initial={service} cancel={clearService} finish={result => {
      setReceipt(result)
      setService(null)
    }} /> : <div className={center}>
      <div className={panel}>
        <Brand className="text-[2rem]" />
        {receipt ? <>
          <Typography variant="h1" className={heading} role="status">Pedido <strong className="block text-[1.5em] text-ok">#{receipt.number}</strong></Typography>
          <p>Informe o número no caixa e pague <b>{money(receipt.total)}</b>.</p>
          <Button autoFocus variant="contained" color="primary" className={large} onClick={() => setReceipt(null)}>Concluir</Button>
        </> : <>
          <Typography variant="h1" className={heading}>Onde vai comer?</Typography>
          <ServiceChoices big choose={setService} disabled={!online || !props.menu.items.length} />
          <p role="status">{!online ? "Aguardando conexão com o restaurante…" :
            !props.menu.items.length ? "Cardápio indisponível. Procure o caixa." : "Escolha seus itens e pague no caixa."}</p>
        </>}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <small className="text-muted">Autoatendimento · Protótipo local</small>
          {!receipt && <FullscreenButton enterOnly />}
        </div>
      </div>
    </div>}
  </main>
}
