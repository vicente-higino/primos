import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { AddressEditor } from "../AddressEditor"
import type { AddressDraft } from "../addresses"
import { ApiError, request } from "../api"
import { AreaPicker } from "../AreaPicker"
import { locate, quote, type DeliveryPlan } from "../areas"
import type { Menu } from "../catalog"
import type { DeliveryInput } from "../delivery"
import { HelpButton } from "../help/Help"
import { TicketLine } from "../Ingredients"
import { useLive } from "../live"
import { MenuPicker } from "../MenuPicker"
import { draftTotal, previewLine, type Draft } from "../recipes"
import { Notice } from "../Shell"
import { entryForm, modalActions, reviewContent } from "../styles"
import { money } from "../ticketLabels"
import { ChoiceGroup, Field, Modal } from "../ui"
import { newId, type ChatView, type OrderPlace, type WhatsappOrder as Sent } from "./model"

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

/** The order of a chat, corrected by the team. Then the customer confirms it, or it goes to the kitchen at once. */
export default function WhatsappOrder({ chat, menu, canSend, close, done }: { chat: ChatView; menu: Menu; /** May put the agent back in the chat. */ canSend: boolean; close: () => void; done: (message: string) => void }) {
  const { online, plan } = useLive(), [items] = useState(() => menu.items.map(item => ({ ...item, base: item.prices.WhatsApp ?? item.base })))
  const [lines, setLines] = useState<Draft[]>(() => chat.draft.lines.filter(l => items.some(i => i.id === l.productId))), [lost] = useState(() => chat.draft.lines.filter(l => !items.some(i => i.id === l.productId)).map(l => l.name))
  const [form, setForm] = useState(() => ({ type: chat.draft.type, district: chat.draft.address?.district ?? "", method: chat.draft.method ?? "", tender: chat.draft.tender, name: chat.draft.name || chat.name }))
  const [place, setPlace] = useState(() => placeOf(chat.draft, plan))
  const [review, setReview] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("")
  const set = (change: Partial<typeof form>) => setForm(now => ({ ...now, ...change })), delivery = form.type === "Delivery"
  const methods = chat.methods.filter(m => !form.type || m.types.includes(form.type)), method = methods.find(m => m.id === form.method)
  const address = addressOf(place, form.district), found = quote(plan, place.point, place.areaId), feeCents = delivery && plan.version && found.resolved && (place.point || place.areaId) ? found.feeCents : null
  const total = draftTotal(lines, items), checking = !delivery ? "" : place.draft?.pending ? "Aguarde a localização do endereço." : place.point && place.draft?.review ? "Confirme o ponto no mapa." : "", badTender = !!form.tender && !/^\d{1,4}([.,]\d{1,2})?$/.test(form.tender)
  const missing = [!form.type && "entrega ou retirada", delivery && !address && "endereço", delivery && address && !address.number && "número", !method && "pagamento", !form.name.trim() && "nome"].filter(text => !!text)
  async function send(to: Sent["send"]) {
    if (busy || !online) return
    setBusy(true); setError("")
    const body: Sent = { chatId: chat.id, version: chat.version, send: to, type: form.type, name: form.name.trim(), method: method?.id ?? null, tender: method?.cash ? form.tender : "",
      address: delivery ? address : null, point: delivery ? place.point ?? null : null, area: delivery ? place.areaId ?? null : null,
      lines: lines.map(({ id, productId, name, quantity, changes, notes }) => ({ id, productId, name, quantity, changes, ...(notes?.trim() ? { notes: notes.trim() } : {}) })) }
    try {
      const { number, told } = await request<{ number: string | null; told: boolean }>("/api/whatsapp/order", { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(25_000) })
      done(number ? `Pedido #${number} registrado. ${told ? "O cliente recebe o número." : "Avise o cliente pelo celular."}` : "Pedido enviado ao cliente. O atendente voltou para a conversa.")
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Feche e confira a conversa antes de repetir.")
      setBusy(false)
    }
  }
  return <Modal variant={review ? "card" : "workspace"} aria-labelledby={review ? "whatsapp-order-review" : "new-title"} onCancel={event => { if (busy) event.preventDefault(); else close() }}>
    {!review ? <form noValidate className={entryForm} onKeyDown={event => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault() }} onSubmit={event => { event.preventDefault(); setError(""); setReview(true) }}>
      <MenuPicker title="Corrigir pedido" submitLabel="Conferir pedido" lines={lines} update={setLines} menuItems={items} newId={newId} total={total + (feeCents ?? 0) / 100} fee={feeCents === null ? null : feeCents / 100} packed
        summary={[form.name, form.type && (delivery ? "Entrega" : "Retirada"), method?.name].filter(Boolean).join(" · ")} issue={checking || (badTender ? "Confira o valor do troco." : "")} saving={false} blocked={!online} close={close}
        notice={lost.length > 0 && <Notice severity="warning">Fora do cardápio: {lost.join(", ")}.</Notice>}>
        <Field label="Nome" value={form.name} input={{ maxLength: 40 }} onChange={event => set({ name: event.target.value })} />
        <ChoiceGroup label="Tipo" value={form.type ?? ""} change={type => set({ type: type as "Delivery" | "Pickup" })} options={[["Delivery", "Entrega"], ["Pickup", "Retirada"]]} />
        {delivery && <>
          <AddressEditor value={place} plan={plan} update={setPlace} />
          {!place.draft?.match && <Field label="Bairro" value={form.district} input={{ maxLength: 60 }} onChange={event => set({ district: event.target.value })} />}
          <Field label="Referência (opcional)" value={place.reference} input={{ maxLength: 120 }} onChange={event => setPlace({ ...place, reference: event.target.value })} />
          {!!plan.version && <AreaPicker plan={plan} value={place} update={setPlace} />}
        </>}
        <ChoiceGroup label="Pagamento" maxButtons={6} value={method?.id ?? ""} change={method => set({ method })} options={methods.map(m => [m.id, m.name] as const)} />
        {method?.cash && <Field label="Troco para (R$)" value={form.tender} error={badTender} input={{ inputMode: "decimal", maxLength: 7 }} placeholder="Sem troco" onChange={event => set({ tender: event.target.value.trim() })} />}
      </MenuPicker>
    </form> : <div className={reviewContent}>
      <div className="flex items-center justify-between gap-3"><Typography variant="h2" id="whatsapp-order-review" tabIndex={-1} ref={heading => heading?.focus()}>Conferir pedido</Typography><HelpButton guide="whatsapp-correct" /></div>
      <ul className="my-0 p-0">{lines.map(line => <TicketLine demo={false} key={line.id} line={{ ...line, ...previewLine(line, items) }} />)}</ul>
      <strong>Itens · {money(total)}{feeCents !== null && <><br />Entrega · {feeCents ? money(feeCents / 100) : "grátis"}{found.area && " · " + found.area.name}</>}</strong>
      <p className="m-0 [overflow-wrap:anywhere]">{[form.name, form.type && (delivery ? "Entrega" : "Retirada"), address && delivery && [address.street, address.number, address.complement, address.district].filter(Boolean).join(", "), method && method.name + (method.cash ? form.tender ? ", troco para R$ " + form.tender : ", sem troco" : "")].filter(Boolean).join(" · ")}</p>
      {missing.length > 0 && <Notice severity="info">Falta {missing.join(", ")}. {canSend ? "Se enviar ao cliente, o atendente pergunta." : ""}</Notice>}
      {method?.ahead && <Notice severity="info">{method.name}: o cliente paga pela conversa depois de confirmar.</Notice>}
      {error && <Notice severity="error">{error}</Notice>}
      <div className={modalActions}>
        <Button disabled={busy} onClick={() => { setError(""); setReview(false) }}>Voltar</Button>
        <Button variant="outlined" disabled={busy || !online || missing.length > 0 || !!method?.ahead} onClick={() => void send("kitchen")}>Registrar pedido</Button>
        {canSend && <Button variant="contained" color="primary" disabled={busy || !online} onClick={() => void send("customer")}>{busy ? "Enviando…" : "Enviar para o cliente confirmar"}</Button>}
      </div>
    </div>}
  </Modal>
}
