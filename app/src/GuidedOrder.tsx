import { useEffect, useState } from "react"
import Button from "@mui/material/Button"
import { customerOrders } from "./api"
import { quote, type DeliveryPlan } from "./areas"
import type { Menu } from "./catalog"
import { phoneKey, type Customer } from "./customers"
import { SavedAddresses } from "./CustomerLink"
import type { RestaurantOrder } from "./domain"
import { normalize } from "./search"
import type { CheckoutIntent, Guide, GuideCart } from "./guide"
import { useLive } from "./live"
import { usePayments } from "./usePayments"
import MessageAssist, { type AssistSource } from "./MessageAssist"
import type { Draft } from "./recipes"
import { MenuPicker } from "./MenuPicker"
import { draftTotal } from "./recipes"
import { reviewOrder } from "./review"
import { actionLine, entryForm, summaryClass } from "./styles"
import { money } from "./ticketLabels"
import { ChoiceGroup, Field, Modal } from "./ui"

type Props = {
  thread: { id: string; name: string; phone: string; version: number; guide?: Guide | null }
  profile?: Customer | null
  newId: () => string
  disabled: boolean
  source?: AssistSource
  canRecover: boolean
  canAsk: boolean
  ask: (question: string) => void
  release: () => Promise<boolean>
  failure: string
  applyAi: (data: object) => Promise<boolean>
  send: (data: object) => Promise<boolean>
}

export default function GuidedOrder(props: Props) {
  const { thread, disabled, profile, send } = props
  const { menu, plan } = useLive()
  const [intent, prepare] = useState<CheckoutIntent>()
  const [extra, edit] = useState<Draft[]>()
  const [assist, analyze] = useState<{ version: number; menu: Menu; message: number }>()
  const guide = thread.guide
  const source = !guide || guide.stage === "draft" ? props.source : undefined
  const action = (action: string) => send({ action, conversationId: thread.id, version: thread.version })
  return <section aria-label="Pedido guiado" className="border-b border-rule p-3">
    {guide && <div className="mb-2 grid gap-1">
      <strong role="status">{guide.stage === "confirmed" ? "Cliente confirmou · falta o aceite da equipe"
        : guide.stage === "review" ? "Confira o resumo como cliente" : "Rascunho salvo · " + guide.cart.lines.length + " itens"}</strong>
      {guide.stage === "review" && guide.recapId &&
        <p>Simule a resposta “Confirmo o pedido” como cliente ou use o botão de confirmação.</p>}
      {guide.summary && <details>
        <summary className={summaryClass}>Rever resumo{guide.total !== undefined && " · " + money(guide.total)}</summary>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{guide.summary}</p>
      </details>}
    </div>}
    {profile === undefined && <p role="status" className="text-sm">Aguardando consulta do cadastro para abrir o cardápio.</p>}
    <div className={actionLine}>
      {guide?.stage === "review" && <Button variant="contained" disabled={disabled}
        onClick={() => action("confirm")}>Confirmar como cliente</Button>}
      {guide?.stage === "confirmed" && <Button variant="contained" disabled={disabled}
        onClick={() => action("accept")}>Aceitar e enviar à cozinha</Button>}
      <Button variant="outlined" disabled={disabled || !menu || profile === undefined} onClick={() => edit([])}>
        {!guide ? "Simular pedido guiado" : guide.stage === "draft" ? "Continuar rascunho" : "Alterar pedido"}
      </Button>
      {source && menu && <Button disabled={disabled || profile === undefined}
        onClick={() => analyze({ version: thread.version, menu, message: source.id })}>
        {source.voice ? "Analisar transcrição" : "Analisar mensagem"}
      </Button>}
      {guide && <Button disabled={disabled} onClick={() => action("handoff")}>Chamar atendente</Button>}
    </div>
    {guide && <details>
      <summary className="min-h-12 cursor-pointer py-3 text-muted">Outras ações</summary>
      <Button color="error" disabled={disabled} onClick={() => {
        if (window.confirm("Descartar o pedido guiado sem enviar à cozinha?")) void action("discard")
      }}>Descartar rascunho</Button>
    </details>}
    {assist && source && assist.message === source.id && assist.version === thread.version &&
      menu?.version === assist.menu.version && menu.stockVersion === assist.menu.stockVersion &&
      <MessageAssist canRecover={props.canRecover} conversationId={thread.id} version={thread.version} source={source} menu={menu} newId={props.newId} disabled={disabled}
        checkout={value => { analyze(undefined); prepare(value); edit([]) }}
        applyAi={props.applyAi} saveError={props.failure} alreadyApplied={guide?.appliedMessageId === source.id}
        existing={guide?.cart.lines.length ?? 0} canAsk={props.canAsk} ask={props.ask}
        transfer={() => guide ? action("handoff") : props.release()} close={() => analyze(undefined)}
        addLines={lines => { analyze(undefined); edit(lines) }} />}
    {extra && menu && <Editor {...props} extra={extra} intent={intent} menu={menu} plan={plan} close={() => { edit(undefined); prepare(undefined) }} />}
  </section>
}

function Editor(props: Props & { extra: Draft[]; intent?: CheckoutIntent; menu: Menu; plan: DeliveryPlan; close: () => void }) {
  const { close, disabled, newId, send, failure } = props
  // Pin the menu for the open editor. Reopening reviews old choices at current prices.
  const [{ menu, plan, thread, profile }] = useState(props)
  const { intent } = props
  const [identity, identify] = useState("")
  const [verified, verify] = useState(false)
  const matches = profile && phoneKey(profile.phone) === phoneKey(thread.phone) &&
    normalize(identity) === normalize(profile.name)
  const previous = thread.guide?.cart
  const [restored] = useState(() => reviewOrder({ source: "WhatsApp", lines: [...previous?.lines ?? [], ...props.extra] }, menu, newId))
  const [warnings, warn] = useState(restored.warnings)
  const [cart, setCart] = useState<GuideCart>(() => ({
    type: "Pickup", notes: "", address: "", reference: "", method: "", ...previous,
    ...(intent?.type && { type: intent.type }),
    ...(intent?.method && { method: intent.method }),
    ...((intent?.address || intent?.saved || intent?.type === "Pickup") &&
      { address: intent.address ?? "", reference: "", savedLabel: undefined, areaId: undefined }),
    menuVersion: menu.version, areaVersion: plan.version, customerVersion: profile?.version, lines: restored.lines,
  }))
  const [history, setHistory] = useState<RestaurantOrder[]>()
  const [failed, setFailed] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [dirty, setDirty] = useState(props.extra.length > 0 || !!intent)
  function dismiss() {
    if (!dirty || window.confirm("Fechar sem salvar as alterações do pedido guiado?")) close()
  }
  useEffect(() => {
    if (!profile || !verified) return
    const controller = new AbortController()
    void customerOrders(profile.id, controller.signal).then(setHistory).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [profile, verified])
  const last = history?.find(o => !o.canceled && o.customerId === profile?.id)
  function update(changes: Partial<GuideCart>) {
    setDirty(true)
    setCart(value => ({ ...value, ...changes }))
  }
  const shipping = cart.type === "Delivery"
  const plans = usePayments().plansFor({ source: "WhatsApp", orderType: cart.type })
  const saved = profile?.addresses.find(a => a.label === cart.savedLabel)
  const route = quote(plan, saved?.point, cart.areaId)
  const fee = shipping ? route.feeCents / 100 : null
  const issue = shipping && cart.savedLabel && !verified ? "Confirme a identidade para usar o endereço salvo."
    : shipping && cart.address.trim().length < 4 ? "Informe o endereço."
    : shipping && cart.savedLabel && (!saved || cart.address !== saved.address || cart.reference !== saved.reference)
      ? "Confirme o endereço atualizado."
    : shipping && !route.resolved ? "Escolha a área de entrega."
    : !plans.some(m => m.id === cart.method) ? "Escolha a forma de pagamento." : ""
  const stale = props.thread.version !== thread.version || props.menu.version !== menu.version ||
    props.menu.stockVersion !== menu.stockVersion || props.plan.version !== plan.version || props.profile?.id !== profile?.id || props.profile?.version !== profile?.version
  async function persist(action: "save" | "review" | "handoff") {
    if (disabled || stale || (action === "review" && (issue || !cart.lines.length))) return
    setAttempted(true)
    if (await send({ action, conversationId: thread.id, version: thread.version, cart })) close()
  }
  return <Modal variant="workspace" aria-labelledby="new-title" onCancel={event => {
    event.preventDefault()
    if (!disabled) dismiss()
  }}>
    <form className={entryForm} noValidate onSubmit={event => { event.preventDefault(); void persist("review") }}
      onKeyDown={event => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault() }}>
      <MenuPicker title="Pedido guiado · Simulação" startDetails={intent || previous?.savedLabel ? "always" : true} menuItems={restored.items}
        lines={cart.lines} update={lines => update({ lines })} newId={newId}
        summary={"Cliente · " + (profile?.name ?? thread.name) + (shipping ? " · Entrega" : " · Retirada")}
        note={{ value: cart.notes, change: notes => update({ notes }) }}
        total={draftTotal(cart.lines, restored.items) + (fee ?? 0)} fee={fee}
        saving={disabled} blocked={stale} close={dismiss} detailsOnly={false} issue={issue} submitLabel="Gerar resumo"
        notice={<>
          {stale && <p role="alert">Os dados mudaram. Feche e reabra o pedido.</p>}
          {attempted && failure && <p role="alert" className="text-danger">{failure}</p>}
          {warnings.map((message, i) => <p role="alert" className="text-danger" key={i}>{message}</p>)}
          <div className={actionLine}>
            <Button disabled={disabled || stale} onClick={() => persist("save")}>Salvar rascunho</Button>
            <Button disabled={disabled || stale} onClick={() => persist("handoff")}>Chamar atendente</Button>
          </div>
        </>}>
        <p>Simulação · {profile?.name ?? thread.name}. Escolha os itens e gere o resumo para o cliente confirmar.</p>
        {profile && !verified && <div className="grid gap-2">
          <p>Para consultar pedidos e endereços salvos, peça o nome ao cliente fictício e confira o telefone da conversa.</p>
          <Field label="Nome informado pelo cliente" value={identity} input={{ maxLength: 120, autoComplete: "off" }}
            onChange={event => identify(event.target.value)} />
          <Button variant="outlined" disabled={!matches || stale} onClick={() => verify(true)}>Conferi nome e telefone</Button>
        </div>}
        {intent?.repeat && !cart.lines.length && !last && <p role="status">
          {!profile ? "Sem cadastro. Monte um novo pedido." : !verified ? "Confirme a identidade para repetir o pedido." :
            history ? "Nenhum pedido disponível para repetir." : !failed && "Buscando o último pedido…"}
        </p>}
        {last && !cart.lines.length && <Button variant="outlined" onClick={() => {
          const repeat = reviewOrder({ source: "WhatsApp", lines: last.lines }, menu, newId)
          update({ lines: repeat.lines })
          warn(repeat.warnings)
        }}>Repetir #{last.number} com preços de hoje</Button>}
        {failed && <p role="alert">Histórico indisponível. Escolha os itens no cardápio.</p>}
        <ChoiceGroup label="Como quer receber?" value={cart.type} options={[["Pickup", "Retirada"], ["Delivery", "Entrega"]]}
          change={type => update({ type })} />
        {shipping && <>
          {verified && !!profile?.addresses.length && <SavedAddresses title="Confirmar endereço" addresses={profile.addresses}
            selected={a => a.label === cart.savedLabel && a.address === cart.address && a.reference === cart.reference}
            choose={a => update({ savedLabel: a.label, address: a.address, reference: a.reference, areaId: undefined })}
            other={{ pressed: !cart.savedLabel, choose: () => update({ savedLabel: undefined, address: "", reference: "", areaId: undefined }) }} />}
          {!verified && cart.savedLabel && <Button onClick={() => update({ savedLabel: undefined, address: "", reference: "", areaId: undefined })}>Usar outro endereço</Button>}
          {!cart.savedLabel && <>
            <Field label="Rua, número e bairro" input={{ maxLength: 240 }} value={cart.address}
              onChange={e => update({ address: e.target.value, areaId: undefined })} />
            <Field label="Referência" input={{ maxLength: 160 }} value={cart.reference} onChange={e => update({ reference: e.target.value })} />
          </>}
          {route.review && <ChoiceGroup label="Área de entrega" maxButtons={6} value={cart.areaId ?? ""}
            options={[...route.options.map(a => [a.id, a.name] as const), ["default", "Padrão da loja"]]}
            change={areaId => update({ areaId })} />}
          {route.resolved && <p>Taxa de entrega · {money(route.feeCents / 100)} · {route.minutes} min de trajeto</p>}
        </>}
        <ChoiceGroup label={shipping ? "Pagamento na entrega" : "Pagamento na retirada"} value={plans.some(m => m.id === cart.method) ? cart.method : ""}
          options={plans.map(m => [m.id, m.name] as const)} change={method => update({ method })} />
        {issue && <p className="text-danger">{issue}</p>}
      </MenuPicker>
    </form>
  </Modal>
}
