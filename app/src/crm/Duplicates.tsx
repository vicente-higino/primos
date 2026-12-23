import { useState } from "react"
import Button from "@mui/material/Button"
import { DataTable, Loaded, Panel, reais, Submit } from "../financial/parts"
import { Notice } from "../Shell"
import { managementRow } from "../styles"
import { sourceLabels } from "../ticketLabels"
import { ChoiceGroup, Empty } from "../ui"
import { query, useCommand, useCrm, useData } from "./context"
import { CustomerPicker, phoneText } from "./customerParts"
import { channels, customerStatuses, type CustomerRow, type DuplicatePair, type MergePreview, type MergeSide, type ProfileFields } from "./model"

type Pair = { target: number; source: number }
const choices = { name: "Nome", phone: "Telefone principal", preferredName: "Como chamar", whatsapp: "WhatsApp", email: "E-mail", document: "CPF ou CNPJ", birthday: "Aniversário", origin: "Como conheceu", preferredSource: "Canal preferido", preferredMethod: "Pagamento preferido", status: "Situação", business: "Tipo" } as const
type Choice = keyof typeof choices

/** What each side has, in words. Empty when the profile says nothing. */
function shown(f: ProfileFields, key: Choice, method: (id: string) => string): string {
  if (key === "birthday") return f.birthday ? [f.birthday.day, f.birthday.month, f.birthday.year].filter(Boolean).map(n => String(n).padStart(2, "0")).join("/") : ""
  if (key === "business") return f.business ? "Empresa" : "Pessoa"
  if (key === "status") return customerStatuses[f.status]
  if (key === "preferredSource") return f.preferredSource ? sourceLabels[f.preferredSource] : ""
  if (key === "preferredMethod") return f.preferredMethod ? method(f.preferredMethod) : ""
  return key === "phone" || key === "whatsapp" ? phoneText(f[key]) : f[key]
}

function Join({ pair, back, swap }: { pair: Pair; back: () => void; swap: () => void }) {
  const { data, failed, problem } = useData<MergePreview>("merge?" + query(pair))
  return <Loaded what="cadastros" data={data} failed={failed} problem={problem || "Um dos cadastros já foi unido ou anonimizado."}>{preview => <JoinForm key={`${preview.target.id}:${preview.target.version}:${preview.source.version}`} preview={preview} back={back} swap={swap} />}</Loaded>
}

function JoinForm({ preview: { target, source, result, problem }, back, swap }: { preview: MergePreview; back: () => void; swap: () => void }) {
  const { lists, open } = useCrm(), { busy, blocked, error, send } = useCommand(), [sure, setSure] = useState(false)
  const method = (id: string) => lists.methods.find(m => m.id === id)?.name ?? id
  const text = (side: MergeSide, key: Choice) => shown(side.fields, key, method)
  const different = (Object.keys(choices) as Choice[]).filter(key => text(target, key) !== text(source, key))
  // The side that has something wins at first; the manager can change each one.
  const [picks, setPicks] = useState<Partial<Record<Choice, "a" | "b">>>(() => Object.fromEntries(different.map(key => [key, text(target, key) ? "a" : "b"])))
  const from = (key: Choice) => picks[key] === "b" ? source.fields : target.fields
  const fields: ProfileFields = { ...target.fields, ...Object.fromEntries(different.map(key => [key, from(key)[key]])), shared: from("phone").shared,
    preferences: [...target.fields.preferences, ...source.fields.preferences.filter(p => !target.fields.preferences.some(q => q.kind === p.kind && q.text === p.text))].slice(0, 40), tagIds: [...new Set([...target.fields.tagIds, ...source.fields.tagIds])] }
  const stamps = (side: MergeSide) => side.stamps.map(s => `${s.name}: ${s.amount}`).join(", ") || "—"
  const consents = (side: MergeSide) => side.consents.map(c => `${channels[c.channel]}: ${c.granted ? "sim" : "não"}`).join(", ") || "Sem registro"
  const lines: [string, string | number, string | number, string | number][] = [
    ["Pedidos", target.orders, source.orders, result.orders], ["Total pago", reais(target.spentCents), reais(source.spentCents), reais(target.spentCents + source.spentCents)],
    ["Pontos", target.points, source.points, result.points], ["Cashback", reais(target.cashback), reais(source.cashback), reais(result.cashback)], ["Selos", stamps(target), stamps(source), "Somados por cartão"],
    ["Recompensas", target.grants, source.grants, target.grants + source.grants], ["Cupons", target.coupons, source.coupons, target.coupons + source.coupons], ["Dívida de fiado", reais(target.debt), reais(source.debt), reais(result.debt)],
    ["Endereços", target.fields.addresses.length, source.fields.addresses.length, "Todos"], ["Outros telefones", target.fields.phones.length, source.fields.phones.length, "Todos"],
    ["Etiquetas", target.tags.join(", ") || "—", source.tags.join(", ") || "—", "Todas"], ["Observações", target.notes, source.notes, target.notes + source.notes],
    ["Permissões", consents(target), consents(source), result.consents.map(c => `${channels[c.channel]}: ${c.granted ? "sim" : "não"}`).join(", ") || "Sem registro"]]
  const submit = () => void send("merge", { targetId: target.id, sourceId: source.id, targetVersion: target.version, sourceVersion: source.version, fields, expected: { points: result.points, cashback: result.cashback, debt: result.debt } }, () => open("people", { customer: target.id }), "Cadastros unidos.")
  return <Panel title="Unir cadastros" action={<Button onClick={back}>Voltar</Button>}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); if (sure) submit(); else setSure(true) }}>
    <div className="flex flex-wrap items-center justify-between gap-3"><span>Fica <b>{target.fields.name}</b> · {phoneText(target.fields.phone)}<br />Entra <b>{source.fields.name}</b> · {phoneText(source.fields.phone)}</span><Button type="button" disabled={busy} onClick={swap}>Trocar qual fica</Button></div>
    {problem && <Notice severity="error">{problem}</Notice>}
    {different.map(key => <ChoiceGroup key={key} className="[&_button>span]:max-w-full [&_button>span]:[overflow-wrap:anywhere]" label={choices[key]} value={picks[key] ?? "a"} change={v => { setPicks({ ...picks, [key]: v }); setSure(false) }} options={[["a", text(target, key) || "Vazio", { detail: "Quem fica" }], ["b", text(source, key) || "Vazio", { detail: "Quem entra" }]]} />)}
    <DataTable label="Comparação" columns={[{ title: "Dado" }, { title: "Quem fica" }, { title: "Quem entra" }, { title: "Depois de unir" }]} rows={lines.map(([label, ...values]) => ({ key: label, cells: [label, ...values] }))} />
    {sure && <p role="status" className="font-semibold">{source.fields.name} deixa de aparecer separado. Os pedidos ficam como foram feitos.</p>}
    <Submit error={error} busy={busy} disabled={blocked || !!problem} back={sure ? () => setSure(false) : undefined}>{sure ? "Confirmar união" : "Unir cadastros"}</Submit>
  </form></Panel>
}

export default function Duplicates() {
  const { focus } = useCrm(), { data, failed, problem } = useData<DuplicatePair[]>("duplicates")
  const [pair, setPair] = useState<Pair | undefined>(focus.target && focus.source ? { target: Number(focus.target), source: Number(focus.source) } : undefined), [picked, setPicked] = useState<CustomerRow>()
  if (pair) return <Join key={pair.target + ":" + pair.source} pair={pair} back={() => { setPair(undefined); setPicked(undefined) }} swap={() => setPair({ target: pair.source, source: pair.target })} />
  return <div className="grid gap-4">
    <Panel title="Possíveis repetidos"><Loaded what="cadastros parecidos" data={data} failed={failed} problem={problem}>{rows => rows.length ? <ul aria-label="Possíveis repetidos" className="m-0 list-none p-0">{rows.map(r => <li key={r.a.id + ":" + r.b.id} className={managementRow}>
      <div className="min-w-0 flex-[1_1_260px]"><b>{r.a.name}</b> · {phoneText(r.a.phone)}<br /><b>{r.b.name}</b> · {phoneText(r.b.phone)}<small>{r.reasons.join(", ")}</small></div>
      <Button aria-label={`Comparar ${r.a.name} e ${r.b.name}`} onClick={() => setPair({ target: r.a.id, source: r.b.id })}>Comparar</Button></li>)}</ul> : <Empty>Nenhum cadastro parecido.</Empty>}</Loaded></Panel>
    <Panel title="Escolher dois cadastros">
      {picked && <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><span>Fica <b>{picked.name}</b> · {phoneText(picked.phone)}</span><Button onClick={() => setPicked(undefined)}>Trocar</Button></div>}
      <CustomerPicker key={picked?.id ?? 0} label={picked ? "Buscar o cadastro que entra" : "Buscar o cadastro que fica"} except={picked ? [picked.id] : []} choose={r => picked ? setPair({ target: picked.id, source: r.id }) : setPicked(r)} />
    </Panel>
  </div>
}
