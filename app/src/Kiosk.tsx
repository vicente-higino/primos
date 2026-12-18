import FullscreenButton from "./FullscreenButton"
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import type { Menu } from "./catalog"
import type { NewRestaurantOrder } from "./domain"
import { draftTotal, previewLine, type Draft } from "./recipes"
import { ApiError, submitKioskOrder } from "./api"
import { money } from "./ticketLabels"
import { MenuPicker } from "./MenuPicker"
import { entryForm } from "./styles"
import "./Kiosk.css"

type Service = "Dine in" | "Pickup"
type Props = { menu: Menu; online: boolean; newId: () => string }
type Receipt = { number: string; total: number }

function ServiceChoices({ choose, disabled, selected }: {
  choose: (type: Service) => void; disabled: boolean; selected?: Service
}) {
  return <div className="service-choices">
    <button type="button" disabled={disabled} aria-pressed={selected === "Dine in"} onClick={() => choose("Dine in")}>Comer aqui</button>
    <button type="button" disabled={disabled} aria-pressed={selected === "Pickup"} onClick={() => choose("Pickup")}>Para levar</button>
  </div>
}

function KioskSale({ menu, online, newId, initial, finish, cancel }: Props & {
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
  const total = draftTotal(lines, catalog.items)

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
    if (busy.current || !online || !lines.length || (stale && !retry)) return
    if (!pending.current) {
      if (lines.some(line => previewLine(line, catalog.items).missing.length)) return
      pending.current = {
        id: newId(), source: "Kiosk", customer: "Totem", status: "new", orderType: service,
        createdAt: new Date().toISOString(), promisedAt: new Date(Date.now() + 1_200_000).toISOString(),
        total, menuVersion: catalog.version,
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
  return <form className="kiosk-sale" noValidate autoComplete="off" onSubmit={send} onKeyDown={event => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
  }}>
    <div className={entryForm} inert={blocked || saving}>
      <MenuPicker kiosk newId={newId} menuItems={stale ? catalog.items : menu.items} lines={lines} update={update}
        summary={service === "Pickup" ? "Para levar" : "Comer aqui"} saving={saving} total={total}
        blocked={!online || blocked} close={() => setPrompt("cancel")} fee={null} issue=""
        notice={(!online || error) && <p role="alert" className="late">{online ? error : "Sem conexão. Aguarde para confirmar."}</p>}>
        <h2>Onde vai comer?</h2>
        <ServiceChoices choose={setService} disabled={saving} selected={service} />
      </MenuPicker>
    </div>
    {blocked && <div className="kiosk-center" role="alertdialog" aria-modal="true" aria-labelledby="kiosk-prompt"
      onClick={event => {
        if (prompt && event.target === event.currentTarget) setPrompt(null)
      }}>
      <div>
        <h1 id="kiosk-prompt">{prompt === "idle" ? "Ainda está aí?" : prompt ? "Cancelar pedido?" :
          retry ? "Confirmação pendente" : "O cardápio mudou"}</h1>
        {prompt ? <>
          <p>Em 15 segundos, a tela volta ao início e limpa suas escolhas.</p>
          <button autoFocus type="button" className="primary" onClick={() => setPrompt(null)}>Continuar pedido</button>
          <button type="button" onClick={cancel}>Limpar e sair</button>
        </> : retry ? <>
          <p>Repita a confirmação do mesmo pedido ou peça ajuda no caixa antes de fazer outro.</p>
          <button autoFocus className="primary" disabled={!online || saving}>{saving ? "Confirmando…" : "Tentar novamente"}</button>
          <button type="button" disabled={saving} onClick={cancel}>Voltar ao início</button>
        </> : <>
          <p>Confira os novos preços e produtos antes de pedir. Nenhum pedido foi enviado.</p>
          <button type="button" autoFocus className="primary" onClick={cancel}>Recomeçar</button>
        </>}
      </div>
    </div>}
  </form>
}

export default function Kiosk(props: Props) {
  const [service, setService] = useState<Service | null>(null)
  const clearService = useCallback(() => setService(null), [])
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  useEffect(() => {
    if (!receipt) return
    const timeout = window.setTimeout(() => setReceipt(null), 20_000)
    return () => window.clearTimeout(timeout)
  }, [receipt])

  return <main className="kiosk">
    {service ? <KioskSale {...props} initial={service} cancel={clearService} finish={result => {
      setReceipt(result)
      setService(null)
    }} /> : <div className="kiosk-center">
      <div>
        <strong className="brand">PRIMOS<span>.</span></strong>
        {receipt ? <>
          <h1 role="status">Pedido <strong>#{receipt.number}</strong></h1>
          <p>Informe o número no caixa e pague <b>{money(receipt.total)}</b>.</p>
          <button autoFocus className="primary" onClick={() => setReceipt(null)}>Concluir</button>
        </> : <>
          <h1>Onde vai comer?</h1>
          <ServiceChoices choose={setService} disabled={!props.online || !props.menu.items.length} />
          <p role="status">{!props.online ? "Aguardando conexão com o restaurante…" :
            !props.menu.items.length ? "Cardápio indisponível. Procure o caixa." : "Escolha seus itens e pague no caixa."}</p>
        </>}
        <div className="kiosk-info">
          <small>Autoatendimento · Protótipo local</small>
          {!receipt && <FullscreenButton enterOnly />}
        </div>
      </div>
    </div>}
  </main>
}
