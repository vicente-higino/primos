import { useState } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import QuickFill, { UntilDays } from "../QuickFill"
import ReasonField from "../ReasonField"
import { freeLabels, fullPhone, nextLabel, type Address } from "../customers"
import { Dialog, Money, read, Submit } from "../financial/parts"
import { checkLabel, formRow } from "../styles"
import { sourceLabels } from "../ticketLabels"
import { ChoiceGroup, Field, SelectField } from "../ui"
import type { OrderSource } from "../domain"
import { useCommand, useCrm } from "./context"
import { MultiChoice } from "./customerParts"
import { customerStatuses, origins, preferenceKinds, type CustomerStatus, type Preference, type PreferenceKind, type Profile, type ProfileFields, type SavedAddress } from "./model"

export const fieldsOf = (p: Profile | ProfileFields): ProfileFields => ({ name: p.name, phone: p.phone, shared: p.shared, preferredName: p.preferredName, business: p.business, whatsapp: p.whatsapp, email: p.email, document: p.document, birthday: p.birthday, origin: p.origin, preferredSource: p.preferredSource, preferredMethod: p.preferredMethod, status: p.status, phones: p.phones, addresses: p.addresses, preferences: p.preferences, tagIds: p.tagIds })
const months = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"]

export function ProfileForm({ profile, close }: { profile: Profile; close: () => void }) {
  const { lists } = useCrm(), { busy, blocked, error, send } = useCommand()
  const [f, setF] = useState(fieldsOf(profile))
  const [born, setBorn] = useState({ day: String(profile.birthday?.day ?? ""), month: String(profile.birthday?.month ?? ""), year: String(profile.birthday?.year ?? "") })
  const set = (part: Partial<ProfileFields>) => setF({ ...f, ...part })
  const day = Number(born.day), month = Number(born.month), year = born.year ? Number(born.year) : null
  const noBirthday = !born.day && !born.month && !born.year, badBirthday = !noBirthday && !(day >= 1 && day <= 31 && month >= 1 && (year === null || year >= 1900))
  const setPhone = (i: number, part: Partial<ProfileFields["phones"][number]>) => set({ phones: f.phones.map((p, j) => i === j ? { ...p, ...part } : p) })
  return <Dialog title="Editar cadastro" wide busy={busy} close={close}><form className="grid gap-4" onSubmit={e => {
    e.preventDefault()
    void send("saveProfile", { id: profile.id, version: profile.version, fields: { ...f, phones: f.phones.filter(p => p.phone.trim()), birthday: noBirthday ? null : { day, month, year } } }, close, "Cadastro salvo.")
  }}>
    <div className={formRow}>
      <Field label="Nome completo" required value={f.name} input={{ maxLength: 120 }} onChange={e => set({ name: e.target.value })} />
      <Field label="Como chamar" value={f.preferredName} input={{ maxLength: 60 }} onChange={e => set({ preferredName: e.target.value })} />
      <Field label="Telefone principal" required value={f.phone} error={!fullPhone(f.phone)} input={{ inputMode: "tel", maxLength: 24 }} onChange={e => set({ phone: e.target.value })} />
      <Field label="WhatsApp" value={f.whatsapp} input={{ inputMode: "tel", maxLength: 24 }} onChange={e => set({ whatsapp: e.target.value })} />
    </div>
    <label className={checkLabel}><Checkbox color="success" checked={f.shared} onChange={e => set({ shared: e.target.checked })} />Número compartilhado com outra pessoa</label>
    {f.phones.map((p, i) => <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-3 max-[660px]:grid-cols-1">
      <Field label={`Outro telefone ${i + 1}`} value={p.phone} input={{ inputMode: "tel", maxLength: 24 }} onChange={e => setPhone(i, { phone: e.target.value })} />
      <Field label={`De quem é o telefone ${i + 1}`} value={p.label} input={{ maxLength: 40 }} onChange={e => setPhone(i, { label: e.target.value })} />
      <Button type="button" onClick={() => set({ phones: f.phones.filter((_, j) => j !== i) })}>Retirar</Button>
    </div>)}
    {f.phones.length < 20 && <Button type="button" className="justify-self-start" onClick={() => set({ phones: [...f.phones, { phone: "", label: "" }] })}>Adicionar telefone</Button>}
    <div className={formRow}>
      <Field label="E-mail" value={f.email} input={{ inputMode: "email", maxLength: 160, autoCapitalize: "none" }} onChange={e => set({ email: e.target.value })} />
      <Field label="CPF ou CNPJ" value={f.document} input={{ inputMode: "numeric", maxLength: 24 }} onChange={e => set({ document: e.target.value })} />
    </div>
    <div className="grid grid-cols-[1fr_1fr_1fr] items-end gap-3 max-[660px]:grid-cols-1">
      <Field label="Dia do aniversário" value={born.day} error={badBirthday} input={{ inputMode: "numeric", maxLength: 2 }} onChange={e => setBorn({ ...born, day: e.target.value.replace(/\D/g, "") })} />
      <SelectField label="Mês do aniversário" value={born.month} onChange={e => setBorn({ ...born, month: String(e.target.value) })}><option value="">—</option>{months.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</SelectField>
      <Field label="Ano (opcional)" value={born.year} input={{ inputMode: "numeric", maxLength: 4 }} onChange={e => setBorn({ ...born, year: e.target.value.replace(/\D/g, "") })} />
    </div>
    <ChoiceGroup label="Tipo" value={f.business ? "business" : "person"} change={v => set({ business: v === "business" })} options={[["person", "Pessoa"], ["business", "Empresa"]]} />
    <ChoiceGroup label="Situação" value={f.status} change={(status: CustomerStatus) => set({ status })} options={Object.entries(customerStatuses) as [CustomerStatus, string][]} />
    <ChoiceGroup label="Como conheceu" value={f.origin || "none"} change={v => set({ origin: v === "none" ? "" : v })} options={[["none", "Não informado"], ...origins.map(o => [o, o] as const), ...(f.origin && !origins.some(o => o === f.origin) ? [[f.origin, f.origin] as const] : [])]} />
    <ChoiceGroup label="Canal preferido" value={f.preferredSource ?? "none"} change={v => set({ preferredSource: v === "none" ? null : v as OrderSource })} options={[["none", "Sem preferência"], ...Object.entries(sourceLabels)] as [string, string][]} />
    <ChoiceGroup label="Pagamento preferido" value={f.preferredMethod ?? "none"} maxButtons={7} change={v => set({ preferredMethod: v === "none" ? null : v })} options={[["none", "Sem preferência"], ...lists.methods.filter(m => m.active || m.id === f.preferredMethod).map(m => [m.id, m.name] as const)]} />
    <MultiChoice label="Etiquetas" values={f.tagIds} change={tagIds => set({ tagIds })} options={lists.tags.filter(t => !t.archived || f.tagIds.includes(t.id)).map(t => [t.id, t.name] as const)} />
    <Submit error={error} busy={busy} disabled={blocked || !f.name.trim() || !fullPhone(f.phone) || badBirthday} back={close}>Salvar cadastro</Submit>
  </form></Dialog>
}

export function PreferencesForm({ profile, close }: { profile: Profile; close: () => void }) {
  const { busy, blocked, error, send } = useCommand()
  const [list, setList] = useState<Preference[]>(profile.preferences), [kind, setKind] = useState<PreferenceKind>("favorite"), [text, setText] = useState("")
  const typed = text.trim() ? [...list, { kind, text: text.trim() }] : list
  return <Dialog title="Preferências" busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("saveProfile", { id: profile.id, version: profile.version, fields: { ...fieldsOf(profile), preferences: typed } }, close, "Preferências salvas.") }}>
    {list.map((p, i) => <div key={i} className="flex items-center justify-between gap-3"><span><b>{preferenceKinds[p.kind]}</b> · {p.text}</span><Button type="button" aria-label={"Retirar " + p.text} onClick={() => setList(list.filter((_, j) => i !== j))}>Retirar</Button></div>)}
    <ChoiceGroup label="Tipo" value={kind} change={setKind} options={Object.entries(preferenceKinds) as [PreferenceKind, string][]} />
    <Field label={preferenceKinds[kind]} value={text} input={{ maxLength: 120 }} onChange={e => setText(e.target.value)} />
    {kind === "allergy" && <p className="text-danger" role="note">Confirme com o cliente a cada pedido. A cozinha não garante ausência.</p>}
    <Button type="button" className="justify-self-start" disabled={!text.trim() || list.length >= 39} onClick={() => { setList(typed); setText("") }}>Adicionar outra</Button>
    <Submit error={error} busy={busy} disabled={blocked} back={close}>Salvar preferências</Submit>
  </form></Dialog>
}

const details = [["street", "Rua"], ["number", "Número"], ["complement", "Complemento"], ["district", "Bairro"], ["city", "Cidade"], ["state", "UF"], ["cep", "CEP"]] as const
/** `index` is the address being changed, or null for a new one. */
export function AddressForm({ profile, index, close }: { profile: Profile; index: number | null; close: () => void }) {
  const { lists } = useCrm(), { busy, blocked, error, send } = useCommand(), old = index === null ? null : profile.addresses[index]
  const [a, setA] = useState<SavedAddress>(old ?? { label: nextLabel(profile.addresses as Address[]), address: "", reference: "" })
  const set = (part: Partial<SavedAddress>) => setA({ ...a, ...part })
  function save() {
    // A pin belongs to the text it was made for.
    const next = old && old.address === a.address.trim() ? a : { ...a, point: undefined }
    const addresses = index === null ? [...profile.addresses, next] : profile.addresses.map((x, i) => i === index ? next : x)
    void send("saveProfile", { id: profile.id, version: profile.version, fields: { ...fieldsOf(profile), addresses } }, close, "Endereço salvo.")
  }
  return <Dialog title={old ? "Editar endereço" : "Novo endereço"} busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); save() }}>
    <Field label="Nome do endereço" required value={a.label} input={{ maxLength: 40 }} onChange={e => set({ label: e.target.value })} />
    <QuickFill label="Preencher nome" options={freeLabels(profile.addresses, index)} value={a.label} choose={label => set({ label })} />
    <Field label="Endereço completo" required value={a.address} input={{ maxLength: 240 }} onChange={e => set({ address: e.target.value })} />
    <Field label="Referência" value={a.reference} input={{ maxLength: 160 }} onChange={e => set({ reference: e.target.value })} />
    <Field label="Instruções de entrega" value={a.instructions ?? ""} input={{ maxLength: 240 }} onChange={e => set({ instructions: e.target.value })} />
    <details><summary className="min-h-12 cursor-pointer py-3 font-semibold text-ok">Rua, número, bairro e CEP</summary><div className={formRow}>
      {details.map(([key, label]) => <Field key={key} label={label} value={a[key] ?? ""} input={{ maxLength: key === "state" ? 2 : key === "cep" ? 9 : key === "number" ? 20 : 120, inputMode: key === "cep" ? "numeric" : "text" }} onChange={e => set({ [key]: e.target.value })} />)}
    </div></details>
    {lists.areas.length > 1 && <ChoiceGroup label="Área de entrega" maxButtons={6} value={a.areaId ?? "none"} change={v => set({ areaId: v === "none" ? undefined : v })} options={[["none", "Definir no pedido"], ...lists.areas.map(x => [x.id, x.name] as const)]} />}
    <Submit error={error} busy={busy} disabled={blocked || !a.label.trim() || a.address.trim().length < 4} back={close}>Salvar endereço</Submit>
  </form></Dialog>
}

type Side = "add" | "take"
const adjustReasons = { add: ["Desculpas por um erro", "Compra não contada", "Saldo antigo"], take: ["Lançado por engano", "Compra cancelada"] }
export function AdjustForm({ profile, close }: { profile: Profile; close: () => void }) {
  const { access } = useCrm(), { busy, blocked, error, send } = useCommand(), { programs, cards } = profile.loyalty
  const kinds = [...(access["loyalty.adjust"] && programs.points ? [["points", "Pontos"] as const] : []), ...(access["loyalty.adjust"] && cards.length ? [["stamps", "Selos"] as const] : []), ...(access["cashback.adjust"] && programs.cashback ? [["cashback", "Cashback"] as const] : [])]
  const [currency, setCurrency] = useState<"points" | "stamps" | "cashback">(kinds[0]?.[0] ?? "points"), [side, setSide] = useState<Side>("add"), [value, setValue] = useState(""), [reason, setReason] = useState(""), [opening, setOpening] = useState(false), [cardId, setCard] = useState(String(cards[0]?.offerId ?? ""))
  const amount = currency === "cashback" ? read(value) ?? 0 : Number(value) || 0
  return <Dialog title="Ajustar saldo" busy={busy} close={close}><form className="grid gap-4" onSubmit={e => {
    e.preventDefault()
    void send("adjust", { customerId: profile.id, currency, amount: side === "add" ? amount : -amount, reason, ...(currency === "stamps" ? { cardId: Number(cardId) } : {}), ...(opening && side === "add" ? { opening: true } : {}) }, close, "Saldo ajustado.")
  }}>
    <ChoiceGroup label="Saldo" value={currency} change={v => { setCurrency(v); setValue("") }} options={kinds} />
    {currency === "stamps" && <ChoiceGroup label="Cartão" maxButtons={6} value={cardId} change={setCard} options={cards.map(c => [String(c.offerId), c.name] as const)} />}
    <ChoiceGroup label="Operação" value={side} change={next => { setSide(next); if (adjustReasons[side].includes(reason)) setReason("") }} options={[["add", "Somar"], ["take", "Retirar", { tone: "danger" }]]} />
    {currency === "cashback" ? <Money label="Valor (R$)" value={value} change={setValue} /> : <Field label="Quantidade" required value={value} input={{ inputMode: "numeric", maxLength: 8 }} onChange={e => setValue(e.target.value.replace(/\D/g, ""))} />}
    {side === "add" && <label className={checkLabel}><Checkbox color="success" checked={opening} onChange={e => setOpening(e.target.checked)} />É saldo trazido de um controle anterior</label>}
    <ReasonField reasons={adjustReasons[side]} value={reason} change={setReason} />
    <Submit error={error} busy={busy} disabled={blocked || amount <= 0 || !reason.trim()} danger={side === "take"} back={close}>{side === "add" ? "Somar" : "Retirar"}</Submit>
  </form></Dialog>
}
export function TierForm({ profile, close }: { profile: Profile; close: () => void }) {
  const { lists } = useCrm(), { busy, blocked, error, send } = useCommand()
  const [tier, setTier] = useState(profile.loyalty.tier?.id || "none"), [until, setUntil] = useState(""), [reason, setReason] = useState("")
  return <Dialog title="Definir nível" busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("setTier", { customerId: profile.id, tier: tier === "none" ? null : tier, until: until || null, reason }, close, "Nível definido.") }}>
    <ChoiceGroup label="Nível" value={tier} change={setTier} options={[["none", "Sem nível"], ...lists.tiers.map(t => [t.id, t.name] as const)]} />
    <Field type="date" label="Manter até (opcional)" value={until} input={{ min: lists.today }} onChange={e => setUntil(e.target.value)} />
    <UntilDays today={lists.today} value={until} choose={setUntil} />
    <ReasonField reasons={["Cliente fiel", "Acordo da gerência", "Correção"]} value={reason} change={setReason} />
    <Submit error={error} busy={busy} disabled={blocked || !reason.trim()} back={close}>Definir nível</Submit>
  </form></Dialog>
}
export function RewardForm({ profile, close }: { profile: Profile; close: () => void }) {
  const { lists } = useCrm(), { busy, blocked, error, send } = useCommand(), rewards = lists.offers.filter(o => o.kind === "reward" && o.status === "active")
  const [offerId, setOffer] = useState(""), [until, setUntil] = useState(""), [reason, setReason] = useState("")
  return <Dialog title="Dar recompensa" busy={busy} close={close}>{rewards.length ? <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("issueReward", { customerId: profile.id, offerId: Number(offerId), reason, expiresOn: until || null }, close, "Recompensa entregue.") }}>
    <ChoiceGroup label="Recompensa" maxButtons={6} value={offerId} change={setOffer} placeholder="Escolha a recompensa" options={rewards.map(r => [String(r.id), r.name] as const)} />
    <Field type="date" label="Válida até (opcional)" value={until} input={{ min: lists.today }} onChange={e => setUntil(e.target.value)} />
    <UntilDays today={lists.today} value={until} choose={setUntil} />
    <ReasonField reasons={["Desculpas por um erro", "Aniversário", "Cliente fiel"]} value={reason} change={setReason} />
    <Submit error={error} busy={busy} disabled={blocked || !offerId || !reason.trim()} back={close}>Dar recompensa</Submit>
  </form> : <p>Nenhuma recompensa ativa.</p>}</Dialog>
}
export function ReferrerForm({ profile, close }: { profile: Profile; close: () => void }) {
  const { busy, blocked, error, send } = useCommand(), [code, setCode] = useState("")
  return <Dialog title="Quem indicou" busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("setReferrer", { customerId: profile.id, code }, close, "Indicação registrada.") }}>
    <Field label="Código de quem indicou" required autoFocus value={code} input={{ maxLength: 20, autoCapitalize: "characters", autoComplete: "off" }} onChange={e => setCode(e.target.value)} />
    <Submit error={error} busy={busy} disabled={blocked || !code.trim()} back={close}>Registrar indicação</Submit>
  </form></Dialog>
}
