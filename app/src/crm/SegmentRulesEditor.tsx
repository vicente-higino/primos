import { useState } from "react"
import Button from "@mui/material/Button"
import { Money, read, typed } from "../financial/parts"
import { sourceLabels, typeLabels } from "../ticketLabels"
import { ChoiceGroup, Field, SelectField } from "../ui"
import { useCrm, type Lists } from "./context"
import { MultiChoice, plural, usePost } from "./customerParts"
import { channelList, channels } from "./model"
import type { Names } from "./offers"
import { rhythmList, rhythms } from "./rhythm"
import { complete, describeSegment, fields, type Field as FieldName, type SegmentRules, type Test } from "./segments"

export const namesOf = (lists: Lists): Names => {
  const find = (rows: { id: string | number; name: string }[]) => (id: string | number) => rows.find(r => r.id === id)?.name ?? "item removido"
  return { product: find(lists.products), method: find(lists.methods), area: find(lists.areas), tag: find(lists.tags), segment: find(lists.segments), tier: find(lists.tiers), offer: find(lists.offers) }
}
const first: Record<FieldName, Test> = {
  registered: { field: "registered", days: 30 }, purchases: { field: "purchases", min: 1 }, spent: { field: "spent", min: 10_000 }, ticket: { field: "ticket", min: 5_000 }, last: { field: "last", min: 30 }, recovered: { field: "recovered", gap: 60, days: 30 }, first: { field: "first", max: 90 }, visited: { field: "visited", max: 30 }, rhythm: { field: "rhythm", in: [] }, spendsLess: { field: "spendsLess" },
  product: { field: "product", in: [] }, category: { field: "category", in: [] }, source: { field: "source", in: [] }, type: { field: "type", in: [] }, method: { field: "method", in: [] }, area: { field: "area", in: [] },
  tier: { field: "tier", in: [] }, tag: { field: "tag", in: [] }, consent: { field: "consent", in: [] }, birthday: { field: "birthday" }, points: { field: "points", min: 1 }, cashback: { field: "cashback", min: 1 }, reward: { field: "reward" }, coupon: { field: "coupon" }, enrolled: { field: "enrolled" },
}
export const oneRule = (): SegmentRules => ({ all: true, groups: [{ all: true, items: [{ ...first.purchases }] }] })

type NumberProps = { label: string; value: number | undefined; change: (value: number | undefined) => void }
function Count({ label, value, change, optional }: NumberProps & { optional?: boolean }) {
  return <Field label={label} required={!optional} value={value === undefined ? "" : String(value)} input={{ inputMode: "numeric", maxLength: 6 }} onChange={e => {
    const text = e.target.value.replace(/\D/g, "")
    change(text ? Number(text) : optional ? undefined : 0)
  }} />
}
function Reais({ label, value, change }: NumberProps) {
  const [text, setText] = useState(value === undefined ? "" : typed(value))
  return <Money label={label} required={false} value={text} change={next => {
    setText(next)
    const units = read(next)
    if (units !== null) change(units)
    else if (!next.trim()) change(undefined)
  }} />
}
const pair = "grid grid-cols-2 gap-3 max-[420px]:grid-cols-1"

function TestEditor({ test: t, change, remove }: { test: Test; change: (test: Test) => void; remove: () => void }) {
  const { lists } = useCrm(), set = (part: object) => change({ ...t, ...part } as Test)
  const options: Partial<Record<FieldName, readonly (readonly [string | number, string])[]>> = {
    product: lists.products.map(p => [p.id, p.name] as const), category: [...new Set(lists.products.map(p => p.category))].map(c => [c, c] as const), source: Object.entries(sourceLabels), type: Object.entries(typeLabels),
    method: lists.methods.map(m => [m.id, m.name] as const), area: lists.areas.map(a => [a.id, a.name] as const), tier: lists.tiers.map(x => [x.id, x.name] as const),
    tag: lists.tags.filter(x => !x.archived).map(x => [x.id, x.name] as const), consent: channelList.map(c => [c, channels[c]] as const), rhythm: rhythmList.map(r => [r, rhythms[r]] as const),
  }
  const recent = ["purchases", "spent", "product", "category", "source", "type", "method", "area"].includes(t.field)
  return <div className="grid gap-3 rounded-md border border-solid border-rule p-3">
    <div className="flex flex-wrap items-end gap-3">
      <SelectField label="Condição" className="min-w-0 flex-[1_1_220px]" value={t.field} onChange={e => change(structuredClone(first[e.target.value as FieldName]))}>{Object.entries(fields).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</SelectField>
      <Button type="button" onClick={remove}>Retirar condição</Button>
    </div>
    {"in" in t && <MultiChoice label={fields[t.field]} options={options[t.field] ?? []} values={t.in as (string | number)[]} change={values => set({ in: values })} />}
    {(t.field === "purchases" || t.field === "last" || t.field === "first" || t.field === "visited") && <div className={pair}>
      <Count optional label={t.field !== "purchases" ? "Há pelo menos (dias)" : "De"} value={t.min} change={min => set({ min })} />
      <Count optional label={t.field !== "purchases" ? "Há no máximo (dias)" : "Até"} value={t.max} change={max => set({ max })} />
    </div>}
    {(t.field === "spent" || t.field === "ticket") && <div className={pair}><Reais label="De (R$)" value={t.min} change={min => set({ min })} /><Reais label="Até (R$)" value={t.max} change={max => set({ max })} /></div>}
    {t.field === "registered" && <Count label="Nos últimos (dias)" value={t.days} change={days => set({ days })} />}
    {t.field === "recovered" && <div className={pair}><Count label="Ficou sem comprar (dias)" value={t.gap} change={gap => set({ gap })} /><Count label="Voltou nos últimos (dias)" value={t.days} change={days => set({ days })} /></div>}
    {t.field === "points" && <div className={pair}><Count label="Pontos, pelo menos" value={t.min} change={min => set({ min })} /><Count optional label="Vencendo em até (dias)" value={t.expiring} change={expiring => set({ expiring })} /></div>}
    {t.field === "cashback" && <div className={pair}><Reais label="Cashback, pelo menos (R$)" value={t.min} change={min => set({ min })} /><Count optional label="Vencendo em até (dias)" value={t.expiring} change={expiring => set({ expiring })} /></div>}
    {t.field === "reward" && <Count optional label="Vencendo em até (dias)" value={t.expiring} change={expiring => set({ expiring: expiring || undefined })} />}
    {recent && <Count optional label="Só nos últimos (dias)" value={"days" in t ? t.days : undefined} change={days => set({ days: days || undefined })} />}
    <ChoiceGroup label="O cliente" value={t.not ? "no" : "yes"} change={v => set({ not: v === "no" ? true : undefined })} options={[["yes", "Atende"], ["no", "Não atende"]]} />
  </div>
}

const joins = [["and", "Todas (E)"], ["or", "Qualquer uma (OU)"]] as const
/** Groups of conditions with a plain sentence and how many customers match now. */
export default function RulesEditor({ rules, change }: { rules: SegmentRules; change: (rules: SegmentRules) => void }) {
  const { lists } = useCrm(), ready = complete(rules)
  const { data, current, failed, problem } = usePost<{ count: number; sample: string[] }>(ready ? "segments/preview" : null, rules)
  type Group = SegmentRules["groups"][number]
  const setGroup = (i: number, group: Group | null) => change({ ...rules, groups: group ? rules.groups.map((g, j) => i === j ? group : g) : rules.groups.filter((_, j) => i !== j) })
  const setItem = (i: number, j: number, test: Test | null) => {
    const g = rules.groups[i], items = test ? g.items.map((x, k) => j === k ? test : x) : g.items.filter((_, k) => k !== j)
    setGroup(i, items.length ? { ...g, items } : null)
  }
  return <div className="grid gap-4">
    {rules.groups.length > 1 && <ChoiceGroup label="Entre os grupos, vale" value={rules.all ? "and" : "or"} change={v => change({ ...rules, all: v === "and" })} options={joins} />}
    {rules.groups.map((g, i) => <fieldset key={i} className="m-0 grid min-w-0 gap-3 border-0 border-s-4 border-solid border-rule p-0 ps-3">
      <legend className="font-semibold">Grupo {i + 1}</legend>
      {g.items.length > 1 && <ChoiceGroup label="Neste grupo, vale" value={g.all ? "and" : "or"} change={v => setGroup(i, { ...g, all: v === "and" })} options={joins} />}
      {g.items.map((t, j) => <TestEditor key={j + t.field} test={t} change={next => setItem(i, j, next)} remove={() => setItem(i, j, null)} />)}
      {g.items.length < 20 && <Button type="button" className="justify-self-start" onClick={() => setGroup(i, { ...g, items: [...g.items, { ...first.purchases }] })}>Adicionar condição</Button>}
    </fieldset>)}
    {rules.groups.length < 10 && <Button type="button" className="justify-self-start" onClick={() => change({ ...rules, groups: [...rules.groups, { all: true, items: [{ ...first.purchases }] }] })}>Adicionar grupo</Button>}
    <div role="status" className="rounded-md bg-chip p-3">{!ready ? "Complete as condições." : <>
      <span className="block">Cliente que: {describeSegment(rules, namesOf(lists))}</span>
      <strong>{failed ? problem || "Falha ao contar" : data && current ? plural(data.count, "cliente", "clientes") : "Contando…"}</strong>
      {data && current && data.sample.length > 0 && <span className="block">{data.sample.join(", ")}{data.count > data.sample.length && "…"}</span>}
    </>}</div>
  </div>
}
