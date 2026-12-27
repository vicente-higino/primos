import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { ApiError, request } from "../api"
import type { Menu } from "../catalog"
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

const nowhere: OrderPlace = { street: "", number: "", complement: "", district: "", reference: "" }
const places: [keyof OrderPlace, string, number][] = [["street", "Rua", 90], ["number", "Número", 12], ["complement", "Complemento", 60], ["district", "Bairro", 60], ["reference", "Referência", 120]]

/** The order of a chat, corrected by the team. Then the customer confirms it, or it goes to the kitchen at once. */
export default function WhatsappOrder({ chat, menu, canSend, close, done }: { chat: ChatView; menu: Menu; /** May put the agent back in the chat. */ canSend: boolean; close: () => void; done: (message: string) => void }) {
  const { online, plan } = useLive(), [items] = useState(() => menu.items.map(item => ({ ...item, base: item.prices.WhatsApp ?? item.base })))
  const [lines, setLines] = useState<Draft[]>(() => chat.draft.lines.filter(l => items.some(i => i.id === l.productId))), [lost] = useState(() => chat.draft.lines.filter(l => !items.some(i => i.id === l.productId)).map(l => l.name))
  const [form, setForm] = useState(() => ({ type: chat.draft.type, address: chat.draft.address ?? nowhere, area: chat.draft.area ?? "", method: chat.draft.method ?? "", tender: chat.draft.tender, name: chat.draft.name || chat.name }))
  const [review, setReview] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("")
  const set = (change: Partial<typeof form>) => setForm(now => ({ ...now, ...change })), delivery = form.type === "Delivery"
  const methods = chat.methods.filter(m => !form.type || m.types.includes(form.type)), method = methods.find(m => m.id === form.method), areas = plan.areas.filter(a => a.active)
  const total = draftTotal(lines, items), badTender = !!form.tender && !/^\d{1,4}([.,]\d{1,2})?$/.test(form.tender)
  const missing = [!form.type && "entrega ou retirada", delivery && !form.address.street.trim() && "rua", delivery && !form.address.number.trim() && "número", !method && "pagamento", !form.name.trim() && "nome"].filter(text => !!text)
  async function send(to: Sent["send"]) {
    if (busy || !online) return
    setBusy(true); setError("")
    const { address, ...rest } = form, place = Object.fromEntries(Object.entries(address).map(([k, v]) => [k, v.trim()])) as OrderPlace
    const body: Sent = { chatId: chat.id, version: chat.version, send: to, ...rest, name: rest.name.trim(), area: delivery && rest.area ? rest.area : null, method: method?.id ?? null, tender: method?.cash ? rest.tender : "", address: delivery && place.street ? place : null,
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
      <MenuPicker title="Corrigir pedido" submitLabel="Conferir pedido" lines={lines} update={setLines} menuItems={items} newId={newId} total={total} fee={null} packed
        summary={[form.name, form.type && (delivery ? "Entrega" : "Retirada"), method?.name].filter(Boolean).join(" · ")} issue={badTender ? "Confira o valor do troco." : ""} saving={false} blocked={!online} close={close}
        notice={lost.length > 0 && <Notice severity="warning">Fora do cardápio: {lost.join(", ")}.</Notice>}>
        <Field label="Nome" value={form.name} input={{ maxLength: 40 }} onChange={event => set({ name: event.target.value })} />
        <ChoiceGroup label="Tipo" value={form.type ?? ""} change={type => set({ type: type as "Delivery" | "Pickup" })} options={[["Delivery", "Entrega"], ["Pickup", "Retirada"]]} />
        {delivery && <>
          {places.map(([key, label, maxLength]) => <Field key={key} label={label} value={form.address[key]} input={{ maxLength }} onChange={event => set({ address: { ...form.address, [key]: event.target.value } })} />)}
          {areas.length > 0 && <ChoiceGroup label="Área de entrega" maxButtons={6} value={form.area} change={area => set({ area })} options={[["", "Pelo endereço"], ...areas.map(a => [a.id, a.name, { detail: money((a.feeCents ?? plan.feeCents) / 100) }] as const)]} />}
        </>}
        <ChoiceGroup label="Pagamento" maxButtons={6} value={method?.id ?? ""} change={method => set({ method })} options={methods.map(m => [m.id, m.name] as const)} />
        {method?.cash && <Field label="Troco para (R$)" value={form.tender} error={badTender} input={{ inputMode: "decimal", maxLength: 7 }} placeholder="Sem troco" onChange={event => set({ tender: event.target.value.trim() })} />}
      </MenuPicker>
    </form> : <div className={reviewContent}>
      <div className="flex items-center justify-between gap-3"><Typography variant="h2" id="whatsapp-order-review" tabIndex={-1} ref={heading => heading?.focus()}>Conferir pedido</Typography><HelpButton guide="whatsapp-correct" /></div>
      <ul className="my-0 p-0">{lines.map(line => <TicketLine demo={false} key={line.id} line={{ ...line, ...previewLine(line, items) }} />)}</ul>
      <strong>Itens · {money(total)}</strong>
      <p className="m-0 [overflow-wrap:anywhere]">{[form.name, form.type && (delivery ? "Entrega" : "Retirada"), delivery && [form.address.street, form.address.number, form.address.complement, form.address.district].filter(Boolean).join(", "), method && method.name + (method.cash ? form.tender ? ", troco para R$ " + form.tender : ", sem troco" : "")].filter(Boolean).join(" · ")}</p>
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
