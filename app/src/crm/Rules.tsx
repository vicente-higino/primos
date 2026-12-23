import { useState } from "react"
import Button from "@mui/material/Button"
import { sourceLabels, typeLabels } from "../ticketLabels"
import type { OrderSource } from "../domain"
import { formRow, summaryClass } from "../styles"
import { ChoiceGroup, Field, FilterButton, FilterGroup, SelectField } from "../ui"
import { useCrm } from "./context"
import { Check, CountInput, MoneyInput, Picks } from "./Inputs"
import { categoriesOf, namesOf, optionsOf } from "./names"
import { describeCondition, everyItem, weekdayNames, wholeOrder, type Condition, type ConditionKind, type OrderType, type Rules, type Selector } from "./offers"

const sources = (Object.keys(sourceLabels) as OrderSource[]).map(id => ({ id, name: sourceLabels[id] }))
const types = (Object.keys(typeLabels) as OrderType[]).map(id => ({ id, name: typeLabels[id] }))

/** Which items: all of them, or chosen categories, products and options, with exceptions. */
export function ItemPicker({ label, value, change, all = "Todos os itens" }: { label: string; value: Selector; change: (value: Selector) => void; all?: string }) {
  const { lists } = useCrm(), [open, setOpen] = useState(!wholeOrder(value))
  const products = lists.products.map(p => ({ id: p.id, name: p.name, detail: p.category })), categories = categoriesOf(lists)
  const exceptions = value.notCategories.length + value.notProducts.length
  return <div className="grid min-w-0 gap-3">
    <ChoiceGroup label={label} value={open ? "some" : "all"} options={[["all", all], ["some", "Escolher"]]} change={next => { setOpen(next === "some"); if (next === "all") change(everyItem) }} />
    {open && <div className="grid min-w-0 gap-3 border-0 border-s-4 border-solid border-rule ps-3">
      <Picks label="Categorias" options={categories} value={value.categories} change={next => change({ ...value, categories: next })} />
      <Picks label="Produtos" options={products} value={value.products} change={next => change({ ...value, products: next })} />
      <details open={value.options.length > 0 || undefined}><summary className={summaryClass}>Só com tamanho, sabor ou adicional{value.options.length > 0 && ` · ${value.options.length}`}</summary>
        <Picks label="Opções" options={optionsOf(lists, value)} value={value.options} change={next => change({ ...value, options: next })} /></details>
      <details open={exceptions > 0 || undefined}><summary className={summaryClass}>Exceto{exceptions > 0 && ` · ${exceptions}`}</summary>
        <div className="grid gap-3"><Picks label="Categorias de fora" options={categories} value={value.notCategories} change={next => change({ ...value, notCategories: next })} />
          <Picks label="Produtos de fora" options={products} value={value.notProducts} change={next => change({ ...value, notProducts: next })} /></div></details>
    </div>}
  </div>
}

const kinds: { group: string; items: [ConditionKind, string][] }[] = [
  { group: "Pedido", items: [["subtotal", "Valor dos itens"], ["items", "Tem determinados itens"], ["source", "Canal"], ["type", "Tipo de pedido"], ["method", "Forma de pagamento"], ["area", "Área de entrega"]] },
  { group: "Quando", items: [["weekday", "Dia da semana"], ["hours", "Horário"]] },
  { group: "Cliente", items: [["identified", "Cliente cadastrado"], ["first", "Primeira compra"], ["purchases", "Quantidade de compras"], ["spent", "Quanto já gastou"], ["away", "Dias sem comprar"], ["tier", "Nível"], ["segment", "Segmento"], ["tag", "Etiqueta"], ["birthday", "Aniversário"], ["anniversary", "Aniversário de cadastro ou compra"]] },
]
const fresh: Record<ConditionKind, Condition> = {
  subtotal: { kind: "subtotal" }, items: { kind: "items", of: everyItem }, source: { kind: "source", in: [] }, type: { kind: "type", in: [] }, method: { kind: "method", in: [] }, area: { kind: "area", in: [] }, weekday: { kind: "weekday", in: [] }, hours: { kind: "hours", from: "18:00", to: "20:00" },
  identified: { kind: "identified" }, tag: { kind: "tag", in: [] }, segment: { kind: "segment", in: [] }, tier: { kind: "tier", in: [] }, first: { kind: "first" }, purchases: { kind: "purchases" }, spent: { kind: "spent" }, away: { kind: "away", days: 30 }, birthday: { kind: "birthday", before: 0, after: 7 }, anniversary: { kind: "anniversary", of: "registration", before: 0, after: 7 },
}
const titleOf = (kind: ConditionKind) => kinds.flatMap(g => g.items).find(([k]) => k === kind)![1]

/** A condition still without its value. */
export function conditionIssue(c: Condition): string {
  if ("in" in c && !c.in.length) return `Complete a condição “${titleOf(c.kind)}”.`
  if ((c.kind === "subtotal" || c.kind === "purchases" || c.kind === "spent") && c.min === undefined && c.max === undefined) return `Informe o valor em “${titleOf(c.kind)}”.`
  if (c.kind === "hours" && c.from === c.to) return "O horário precisa começar e terminar em horas diferentes."
  return ""
}

function ConditionFields({ value: c, change }: { value: Condition; change: (value: Condition) => void }) {
  const { lists } = useCrm()
  switch (c.kind) {
    case "subtotal": case "spent": return <div className={formRow}><MoneyInput label="A partir de" value={c.min} change={min => change({ ...c, min })} /><MoneyInput label="Até" value={c.max} change={max => change({ ...c, max })} /></div>
    case "purchases": return <div className={formRow}><CountInput label="A partir de" zero value={c.min} change={min => change({ ...c, min })} /><CountInput label="Até" zero value={c.max} change={max => change({ ...c, max })} /></div>
    case "items": return <div className="grid gap-3"><ItemPicker label="Itens" value={c.of} change={of => change({ ...c, of })} all="Qualquer item" />
      <div className={formRow}><CountInput label="Quantidade mínima" least={1} most={1000} value={c.units} change={units => change({ ...c, units })} /><MoneyInput label="Valor mínimo destes itens" value={c.cents} change={cents => change({ ...c, cents })} /></div></div>
    case "source": return <Picks label="Canais" options={sources} value={c.in} change={next => change({ ...c, in: next })} />
    case "type": return <Picks label="Tipos" options={types} value={c.in} change={next => change({ ...c, in: next })} />
    case "method": return <Picks label="Formas de pagamento" options={lists.methods.filter(m => m.active || c.in.includes(m.id))} value={c.in} change={next => change({ ...c, in: next })} />
    case "area": return <Picks label="Áreas" options={lists.areas} value={c.in} change={next => change({ ...c, in: next })} />
    case "weekday": return <FilterGroup label="Dias da semana">{[1, 2, 3, 4, 5, 6, 7].map(d => <FilterButton key={d} type="button" className="capitalize" pressed={c.in.includes(d)} onClick={() => change({ ...c, in: c.in.includes(d) ? c.in.filter(x => x !== d) : [...c.in, d].sort((a, b) => a - b) })}>{weekdayNames[d]}</FilterButton>)}</FilterGroup>
    case "hours": return <div className={formRow}><Field label="Das" type="time" value={c.from} onChange={e => e.target.value && change({ ...c, from: e.target.value })} />
      <Field label="Às" type="time" value={c.to} hint={c.to < c.from ? "Termina no dia seguinte." : undefined} onChange={e => e.target.value && change({ ...c, to: e.target.value })} /></div>
    case "tag": return <Picks label="Etiquetas" options={lists.tags.filter(t => !t.archived || c.in.includes(t.id))} value={c.in} change={next => change({ ...c, in: next })} empty="Nenhuma etiqueta cadastrada em Clientes." />
    case "segment": return <Picks label="Segmentos" options={lists.segments} value={c.in} change={next => change({ ...c, in: next })} empty="Nenhum segmento cadastrado em Clientes." />
    case "tier": return <Picks label="Níveis" options={lists.tiers} value={c.in} change={next => change({ ...c, in: next })} empty="Nenhum nível ativo em Fidelidade." />
    case "away": return <CountInput label="Dias sem comprar" required least={1} most={3650} value={c.days} change={days => change({ ...c, days: days ?? 0 })} />
    case "birthday": case "anniversary": return <div className="grid gap-3">
      {c.kind === "anniversary" && <ChoiceGroup label="De" value={c.of} options={[["registration", "Cadastro"], ["purchase", "Primeira compra"]]} change={of => change({ ...c, of })} />}
      <div className={formRow}><CountInput label="Dias antes" zero most={60} value={c.before} change={before => change({ ...c, before: before ?? 0 })} /><CountInput label="Dias depois" zero most={60} value={c.after} change={after => change({ ...c, after: after ?? 0 })} /></div></div>
    default: return null
  }
}

type Group = Rules["groups"][number]
/** Conditions in groups. Inside a group and between groups, "e" asks for all of them and "ou" for any. */
export function RuleEditor({ value, change }: { value: Rules; change: (value: Rules) => void }) {
  const { lists } = useCrm(), names = namesOf(lists), groups = value.groups.length ? value.groups : [{ all: true, items: [] }]
  const setGroup = (at: number, group: Group | null) => change({ ...value, groups: groups.flatMap((g, i) => i === at ? group ? [group] : [] : [g]) })
  return <div className="grid min-w-0 gap-3">
    {groups.map((group, at) => <div key={at} className="grid min-w-0 gap-3">
      {at > 0 && <ChoiceGroup label="Entre os grupos" value={value.all ? "all" : "any"} options={[["all", "E"], ["any", "OU"]]} change={next => change({ ...value, groups, all: next === "all" })} className="max-w-[220px]" />}
      <fieldset className="m-0 grid min-w-0 gap-3 rounded-md border border-solid border-rule p-3">
        <legend className="px-1 font-semibold">{groups.length > 1 ? "Grupo " + (at + 1) : "Condições"}</legend>
        {group.items.length > 1 && <ChoiceGroup label="Precisa cumprir" value={group.all ? "all" : "any"} options={[["all", "Todas"], ["any", "Qualquer uma"]]} change={next => setGroup(at, { ...group, all: next === "all" })} />}
        {group.items.map((c, i) => {
          const set = (next: Condition) => setGroup(at, { ...group, items: group.items.map((x, j) => j === i ? next : x) })
          // The key holds the kind: fields keep what was typed only while the condition is the same.
          return <div key={i + c.kind + group.items.length} className="grid min-w-0 gap-3 border-0 border-t border-solid border-rule pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><b>{titleOf(c.kind)}</b>
              <Button type="button" color="error" aria-label={"Retirar condição " + titleOf(c.kind)} onClick={() => setGroup(at, { ...group, items: group.items.filter((_, j) => j !== i) })}>Retirar</Button></div>
            <ConditionFields value={c} change={set} />
            <Check label="Exceto nestes casos" value={!!c.not} change={not => set({ ...c, not: not || undefined })} />
            {!conditionIssue(c) && <small className="text-muted">{describeCondition(c, names)}</small>}
          </div>
        })}
        <SelectField label="Adicionar condição" value="" onChange={event => { const kind = event.target.value as ConditionKind; if (kind) setGroup(at, { ...group, items: [...group.items, fresh[kind]] }) }}>
          <option value="">Escolha</option>
          {kinds.map(k => <optgroup key={k.group} label={k.group}>{k.items.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</optgroup>)}
        </SelectField>
        {groups.length > 1 && <Button type="button" className="justify-self-start" onClick={() => setGroup(at, null)}>Retirar grupo</Button>}
      </fieldset>
    </div>)}
    {groups.at(-1)!.items.length > 0 && groups.length < 10 && <Button type="button" className="justify-self-start" onClick={() => change({ ...value, groups: [...groups, { all: true, items: [] }] })}>Adicionar grupo</Button>}
  </div>
}
