import { useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { AddressEditor } from "../AddressEditor"
import type { AddressDraft } from "../addresses"
import { ApiError, request } from "../api"
import { AreaPicker } from "../AreaPicker"
import { locate, quote, type DeliveryPlan } from "../areas"
import type { Menu } from "../catalog"
import type { DeliveryInput } from "../delivery"
import type { RestaurantOrder } from "../domain"
import { Dialog } from "../financial/parts"
import { HelpButton } from "../help/Help"
import { TicketLine } from "../Ingredients"
import { useLive } from "../live"
import { SavedAddresses } from "../CustomerLink"
import { sameAddress } from "../customers"
import { MenuPicker } from "../MenuPicker"
import { channelItems } from "../channelPrices"
import { draftTotal, previewLine, type Draft } from "../recipes"
import { repeatOrder } from "../review"
import { Notice } from "../Shell"
import { entryForm, modalActions, reviewContent } from "../styles"
import { money } from "../ticketLabels"
import { ChoiceGroup, Field, Modal } from "../ui"
import { useReport } from "../useReport"
import { ChatAlerts } from "./WhatsappMessages"
import { newId, type ChatAlert, type ChatPlace, type ChatProfile, type ChatView, type OrderPlace, type WhatsappOrder as Sent } from "./model"
import { deliveryPlace } from "./places"

/** What the chat has, in the terms of the address editor of Entregas. Phone and payment stay in the chat. */
function placeOf({ address, point, area }: ChatView["draft"], plan: DeliveryPlan): DeliveryInput {
  const base: DeliveryInput = { phone: "", address: "", reference: address?.reference ?? "", fee: "0", minutes: plan.minutes, collection: "", tendered: "" }
  const { street = "", number = "", complement = "", district = "", city = "" } = address ?? {}, match = street && district && city ? { street, district, city } : undefined
  const draft: AddressDraft = { text: street, number, extra: complement, ...(match ? { match } : {}) }
  return locate(plan, { ...base, draft, address: [street, number].filter(Boolean).join(", ") }, point ?? undefined, area ?? undefined)
}
/** "Rua das Flores, 12, fundos" typed in one go. */
const inOne = /^(.+?),\s*(\d+[\w-]*|s\/n|sem número)\s*(?:,\s*(.*))?$/i
function addressOf({ draft, reference }: DeliveryInput, district: string): OrderPlace | null {
  const text = draft?.match?.street ?? draft?.text.trim() ?? "", typed = draft?.match || draft?.number ? null : inOne.exec(text)
  if (!text) return null
  return { street: (typed?.[1] ?? text).slice(0, 90), number: (typed?.[2] ?? draft?.number ?? "").trim().slice(0, 12), complement: (draft?.extra || typed?.[3] || "").trim().slice(0, 60),
    district: (draft?.match?.district ?? district).trim().slice(0, 60), city: (draft?.match?.city ?? "").slice(0, 60), reference: reference.trim().slice(0, 120) }
}

const lineOf = (p: OrderPlace) => [p.street, p.number, p.complement, p.district].join(", ")
/** The addresses shown before asking for the others. */
const few = 3
/** The order as it opens. Repeating brings back how it went and where to, but never over what this conversation already says. */
function startOf({ draft }: ChatView, previous?: RestaurantOrder, chosen?: ChatPlace) {
  // Tapped in the customer's own list, so it wins.
  if (chosen) return { old: null, type: "Delivery" as const, kept: false, from: { ...draft, address: chosen.place, point: chosen.point, area: chosen.area } }
  const old = previous?.delivery && previous.orderType === "Delivery" ? deliveryPlace(previous.delivery) : null
  const type = draft.type ?? (previous?.orderType === "Delivery" || previous?.orderType === "Pickup" ? previous.orderType : null)
  const told = !!draft.address?.street || !!draft.point
  return { old, type, kept: told && type === "Delivery" && !!old && !(draft.address && sameAddress(lineOf(draft.address), lineOf(old.place))), from: old && !told ? { ...draft, address: old.place, point: old.point, area: old.area } : draft }
}

/** The order of a chat, corrected by the team. Then the customer confirms it, or it goes to the kitchen at once. */
export default function WhatsappOrder({ chat, version, alerts, conversation, menu, previous, chosen, canSend, close, done }: { chat: ChatView; /** Moves with new messages while the draft stays the same. */ version: number; /** As they are now, and not when it was opened. */ alerts: ChatAlert[]; conversation: { content: ReactNode; count: number }; menu: Menu; previous?: RestaurantOrder; chosen?: ChatPlace; /** May put the agent back in the chat. */ canSend: boolean; close: () => void; /** `discarded`: the version the draft was thrown away at. */ done: (message: string, discarded?: number) => void }) {
  const { online, plan } = useLive(), [items] = useState(() => channelItems(menu.items, "WhatsApp"))
  const [repeat] = useState(() => previous && repeatOrder(previous, "WhatsApp", menu, newId))
  const [lines, setLines] = useState<Draft[]>(() => repeat?.lines ?? chat.draft.lines.filter(line => {
    try { previewLine(line, items); return true } catch { return false }
  }))
  const [lost] = useState(() => repeat?.unavailable ?? chat.draft.lines.filter(line => !lines.includes(line)).map(l => l.name))
  const [discard, setDiscard] = useState(false), { returned } = chat, [used, setUsed] = useState(false)
  const [start] = useState(() => startOf(chat, previous, chosen))
  const [form, setForm] = useState(() => ({ type: start.type, district: start.from.address?.district ?? "", method: chat.draft.method ?? "", tender: chat.draft.tender, name: chat.draft.name || chat.name || chat.customer.slice(0, 40) }))
  const [place, setPlace] = useState(() => placeOf(start.from, plan))
  const [review, setReview] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("")
  const set = (change: Partial<typeof form>) => setForm(now => ({ ...now, ...change })), delivery = form.type === "Delivery"
  const methods = chat.methods.filter(m => !form.type || m.types.includes(form.type)), method = methods.find(m => m.id === form.method)
  const address = addressOf(place, form.district), found = quote(plan, place.point, place.areaId), feeCents = delivery && plan.version && found.resolved && (place.point || place.areaId) ? found.feeCents : null
  const { data: known, failed: unknown } = useReport<ChatProfile>("/api/whatsapp/profile?id=" + chat.id, true, 0), [all, setAll] = useState(false)
  // The address of the repeated order is always at hand, however old the order is.
  const places = [...(start.old && !known?.places.some(p => sameAddress(p.address, start.old!.address)) ? [{ ...start.old, label: "Pedido #" + previous!.number }] : []), ...known?.places ?? []]
  const using = (p: ChatPlace) => !!address && sameAddress(lineOf(address), lineOf(p.place)), other = !!address && !places.some(using)
  const total = draftTotal(lines, items), checking = !delivery ? "" : place.draft?.pending ? "Aguarde a localização do endereço." : place.point && place.draft?.review ? "Confirme o ponto no mapa." : "", badTender = !!form.tender && !/^\d{1,4}([.,]\d{1,2})?$/.test(form.tender)
  const missing = [!form.type && "entrega ou retirada", delivery && !address && "endereço", delivery && address && !address.number && "número", !method && "pagamento", !form.name.trim() && "nome"].filter(text => !!text)
  /** Starts the address again, with nothing left of the one before. */
  const [editor, setEditor] = useState(0)
  function choose(p: ChatPlace | null) {
    setEditor(n => n + 1)
    set({ district: p?.place.district ?? "" })
    setPlace(placeOf({ ...chat.draft, address: p?.place ?? null, point: p?.point ?? null, area: p?.area ?? null }, plan))
  }
  async function removeDraft() {
    if (!online || busy) return
    setBusy(true); setError("")
    try {
      await request("/api/whatsapp", { method: "POST", body: JSON.stringify({ action: "discardDraft", chatId: chat.id, version }), signal: AbortSignal.timeout(20_000) })
      done("Rascunho descartado.", version)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Feche e confira a conversa.")
      setBusy(false)
    }
  }
  async function send(to: Sent["send"]) {
    if (busy || !online) return
    setBusy(true); setError("")
    const body: Sent = { chatId: chat.id, version, send: to, type: form.type, name: form.name.trim(), method: method?.id ?? null, tender: method?.cash ? form.tender : "",
      address: delivery ? address : null, point: delivery ? place.point ?? null : null, area: delivery ? place.areaId ?? null : null,
      lines: lines.map(({ id, productId, name, quantity, changes, notes }) => ({ id, productId, name, quantity, changes, ...(notes?.trim() ? { notes: notes.trim() } : {}) })) }
    try {
      const { number, told } = await request<{ number: string | null; told: boolean }>("/api/whatsapp/order", { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(25_000) })
      done(to === "draft" ? "Rascunho salvo. Nada foi enviado." : number ? `Pedido #${number} registrado. ${told ? "O cliente recebe o número." : "Avise o cliente pelo celular."}` : "Pedido enviado ao cliente. O atendente voltou para a conversa.")
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Feche e confira a conversa antes de repetir.")
      setBusy(false)
    }
  }
  return <Modal variant={review ? "card" : "workspace"} aria-labelledby={review ? "whatsapp-order-review" : "new-title"} onCancel={event => { if (busy) event.preventDefault(); else close() }}>
    {!review ? <form noValidate className={entryForm} onKeyDown={event => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault() }} onSubmit={event => { event.preventDefault(); setError(""); setReview(true) }}>
      <MenuPicker aside={{ title: "Conversa", ...conversation }} title={previous ? "Repetir pedido #" + previous.number : chat.cart.length ? "Corrigir pedido" : "Montar pedido"} submitLabel="Conferir pedido" lines={lines} update={setLines} menuItems={items} newId={newId} total={total + (feeCents ?? 0) / 100} fee={feeCents === null ? null : feeCents / 100} packed
        flags={repeat?.flags}
        cartNotice={previous ? <Notice severity="info">Itens aos preços de hoje.{delivery && start.kept ? " O endereço é o desta conversa, não o do pedido repetido." : ""} Confira entrega e pagamento.{chat.cart.length > 0 && " Ao salvar ou enviar, eles substituem os itens do rascunho."}</Notice> :
          chat.cart.length > 0 && <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <strong>{lines.length ? "Rascunho" : "Sem itens. Descarte para remover o rascunho."}</strong>
            <Button type="button" variant="outlined" color="error" onClick={() => { setError(""); setDiscard(true) }}>Descartar rascunho</Button>
          </div>}
        summary={[form.name, form.type && (delivery ? "Entrega" : "Retirada"), method?.name].filter(Boolean).join(" · ")} issue={checking || (badTender ? "Confira o valor do troco." : "")} saving={false} blocked={!online} close={close}
        notice={<><ChatAlerts alerts={alerts} className="mb-2 overflow-hidden rounded-md" />{lost.length > 0 && <Notice severity="warning">Item ou opção indisponível · {lost.join(", ")}. Confira antes de continuar.</Notice>}
          {returned && !previous && !used && <Notice severity="info"><b>O cliente escolheu na loja</b><ul className="my-1 ps-5">{returned.text.map((text, i) => <li key={i}>{text}</li>)}</ul>
            <Button type="button" variant="outlined" onClick={() => { setUsed(true); setLines(returned.lines.filter(line => { try { previewLine(line, items); return true } catch { return false } })) }}>Usar estes itens</Button></Notice>}</>}>
        <Field label="Nome" value={form.name} input={{ maxLength: 40 }} onChange={event => set({ name: event.target.value })} />
        <ChoiceGroup label="Tipo" value={form.type ?? ""} change={type => set({ type: type as "Delivery" | "Pickup" })} options={[["Delivery", "Entrega"], ["Pickup", "Retirada"]]} />
        {delivery && <>
          <SavedAddresses title="Endereços anteriores" addresses={(all ? places : places.slice(0, few)).map(p => ({ label: p.label, address: p.address, reference: p.place.reference, point: p.point ?? undefined }))}
            selected={(_, i) => using(places[i])} choose={(_, i) => choose(places[i])} other={places.length ? { pressed: other, choose: () => { if (!other) choose(null) } } : undefined} />
          {places.length > few && !all && <Button type="button" onClick={() => setAll(true)}>Mais {places.length - few} {places.length - few === 1 ? "endereço" : "endereços"}</Button>}
          {unknown && !known && <p role="alert" className="m-0">Não foi possível carregar os endereços anteriores.</p>}
          <AddressEditor key={editor} value={place} plan={plan} update={setPlace} />
          {!place.draft?.match && <Field label="Bairro" value={form.district} input={{ maxLength: 60 }} onChange={event => set({ district: event.target.value })} />}
          <Field label="Referência (opcional)" value={place.reference} input={{ maxLength: 120 }} onChange={event => setPlace({ ...place, reference: event.target.value })} />
          {!!plan.version && <AreaPicker plan={plan} value={place} update={setPlace} />}
        </>}
        <ChoiceGroup label="Pagamento" maxButtons={6} value={method?.id ?? ""} change={method => set({ method })} options={methods.map(m => [m.id, m.name] as const)} />
        {method?.cash && <Field label="Troco para (R$)" value={form.tender} error={badTender} input={{ inputMode: "decimal", maxLength: 7 }} placeholder="Sem troco" onChange={event => set({ tender: event.target.value.trim() })} />}
      </MenuPicker>
    </form> : <div className={reviewContent}>
      <div className="flex items-center justify-between gap-3"><Typography variant="h2" id="whatsapp-order-review" tabIndex={-1} ref={heading => heading?.focus()}>Conferir pedido</Typography><HelpButton guide="whatsapp-correct" /></div>
      <ChatAlerts alerts={alerts} className="overflow-hidden rounded-md" />
      <ul className="my-0 p-0">{lines.map(line => <TicketLine demo={false} key={line.id} line={{ ...line, ...previewLine(line, items) }} />)}</ul>
      <strong>Itens · {money(total)}{feeCents !== null && <><br />Entrega · {feeCents ? money(feeCents / 100) : "grátis"}{found.area && " · " + found.area.name}</>}</strong>
      <p className="m-0 [overflow-wrap:anywhere]">{[form.name, form.type && (delivery ? "Entrega" : "Retirada"), address && delivery && [address.street, address.number, address.complement, address.district].filter(Boolean).join(", "), method && method.name + (method.cash ? form.tender ? ", troco para R$ " + form.tender : ", sem troco" : "")].filter(Boolean).join(" · ")}</p>
      {missing.length > 0 && <Notice severity="info">Falta {missing.join(", ")}. {canSend ? "Se enviar ao cliente, o atendente pergunta." : ""}</Notice>}
      {method?.ahead && <Notice severity="info">{method.name}: o cliente paga pela conversa depois de confirmar.</Notice>}
      {error && <Notice severity="error">{error}</Notice>}
      <div className={modalActions}>
        <Button className="shrink-0" disabled={busy} onClick={() => { setError(""); setReview(false) }}>Voltar</Button>
        <Button variant="outlined" disabled={busy || !online} onClick={() => void send("draft")}>Salvar rascunho</Button>
        <Button variant="outlined" disabled={busy || !online || missing.length > 0 || !!method?.ahead} onClick={() => void send("kitchen")}>Registrar pedido</Button>
        {canSend && <Button variant="contained" color="primary" disabled={busy || !online} onClick={() => void send("customer")}>{busy ? "Enviando…" : "Enviar para o cliente confirmar"}</Button>}
      </div>
    </div>}
    {discard && <Dialog title="Descartar rascunho?" busy={busy} close={() => setDiscard(false)}>
      <p>O resumo anterior perde a validade. A conversa e os pedidos registrados ficam no histórico. Nenhuma mensagem será enviada.</p>
      {error && <Notice severity="error">{error}</Notice>}
      <div className={modalActions}>
        <Button disabled={busy} onClick={() => setDiscard(false)}>Manter rascunho</Button>
        <Button color="error" variant="contained" disabled={!online || busy} onClick={() => void removeDraft()}>Sim, descartar</Button>
      </div>
    </Dialog>}
  </Modal>
}
