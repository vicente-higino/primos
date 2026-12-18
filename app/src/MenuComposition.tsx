import { createContext, useContext, type ReactNode } from "react"
import type { CatalogIngredient, Group, MenuItem, Option, Portion } from "./catalog"
import { normalize } from "./search"
import { stations, type Station } from "./domain"
import { stationNames } from "./ticketLabels"
import { usesHalves } from "./recipes"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { Field, PlainInput, PlainSelect, SelectField } from "./ui"
import { checkLabel, editorSummary, formRow, helper } from "./styles"

const removeButton = "w-12 min-w-12 p-0 text-[1.3rem]"

type Props = { item: MenuItem; patch: (change: Partial<MenuItem>) => void }

function ingredient(station: Station): Portion {
  return { station, name: "", amount: 1, unit: "un" }
}

function replace<T>(list: T[], index: number, value: T) {
  return list.map((entry, i) => i === index ? value : entry)
}

function StationPicker({ value, onChange, label, className }: {
  value: Station; onChange: (value: Station) => void; label: string; className?: string
}) {
  return <PlainSelect className={className} label={label} value={value} onChange={e => onChange(e.target.value as Station)}>
    {stations.map(s => <option key={s} value={s}>{stationNames[s]}</option>)}
  </PlainSelect>
}

const Catalog = createContext<CatalogIngredient[]>([])
const catalogList = "ingredient-catalog"

/** Shares the ingredient catalog with every recipe in the product editor and offers its names while typing. */
export function IngredientCatalog({ ingredients, children }: { ingredients: CatalogIngredient[]; children: ReactNode }) {
  return <Catalog.Provider value={ingredients}>
    <datalist id={catalogList}>{ingredients.map(i => <option key={i.id} value={i.name}>{i.unit}</option>)}</datalist>
    {children}
  </Catalog.Provider>
}

type EditablePart = Portion & { removable?: boolean }
export function RecipeEditor({ parts, update, station, removals }: {
  parts: EditablePart[]; update: (parts: EditablePart[]) => void; station: Station; removals?: boolean
}) {
  const catalog = useContext(Catalog)
  function change(index: number, fields: Partial<EditablePart>) {
    const next = { ...parts[index], ...fields }
    const named = catalog.filter(i => normalize(i.name) === normalize(next.name))
    // Typing a known name adopts its unit. Choosing another unit makes a new ingredient.
    if (fields.name !== undefined && named.length && !named.some(i => i.unit === next.unit)) next.unit = named[0].unit
    next.ingredientId = named.find(i => i.unit === next.unit)?.id
    update(replace(parts, index, next))
  }
  return <>
    {parts.map((p, i) => <div className="grid grid-cols-[minmax(0,1fr)_95px_100px_auto] gap-2 border-0 border-t border-solid border-rule py-2 max-[660px]:grid-cols-[1fr_1fr_auto]" key={i}>
      <PlainInput className="max-[660px]:col-span-full" required label={`Ingrediente ${i+1}`} placeholder="Ingrediente" value={p.name}
        input={{ maxLength: 100, list: catalogList }} onChange={e => change(i, { name: e.target.value })} />
      <PlainInput required label={`Quantidade ${i+1}`} type="number" value={p.amount || ""}
        input={{ inputMode: "decimal", step: "0.001", min: "0.001", max: "100000" }} onChange={e => change(i, { amount: Number(e.target.value) })} />
      <PlainSelect label={`Unidade ${i+1}`} value={p.unit} onChange={e => change(i, { unit: e.target.value as Portion["unit"] })}>
        {["un","g","ml","porção"].map(unit => <option key={unit}>{unit}</option>)}
      </PlainSelect>
      <Button type="button" color="error" className={removeButton} aria-label={`Excluir ingrediente ${i+1}`} onClick={() => update(parts.filter((_, index) => i !== index))}>×</Button>
      <StationPicker className="col-[1/2] max-[660px]:col-span-full" label={`Estação do ingrediente ${i+1}`} value={p.station} onChange={s => change(i, { station: s })} />
      {removals && <label className={`${checkLabel} col-[2/-1] text-[.9rem] max-[660px]:col-span-full`}><Checkbox color="success" checked={!!p.removable} onChange={e => change(i, { removable: e.target.checked })} /> Permitir retirada</label>}
      {p.name.trim() && p.ingredientId === undefined && <small className="col-span-full text-warning" role="status">Novo ingrediente: “{p.name.trim()}” em {p.unit} entra no cadastro ao publicar. Confira o nome se ele já existe.</small>}
    </div>)}
    <Button type="button" onClick={() => update([...parts, ingredient(station)])}>+ Ingrediente</Button>
  </>
}

export function Routing({ item, patch, move }: Props & { move: (station: Station) => void }) {
  const routes = item.routes ?? []
  return <div className="grid gap-3">
    <SelectField label="Estação principal" value={item.station} onChange={e => move(e.target.value as Station)}>
      {stations.map(s => <option key={s} value={s}>{stationNames[s]}</option>)}
    </SelectField>
    <details>
      <summary className={editorSummary}>Estações adicionais fixas · {routes.length}</summary>
      <small className={helper}>Recebem todos os pedidos deste produto. Embalagem aguarda as etapas de preparo.</small>
      <div className="flex flex-wrap gap-2">{stations.filter(s => s !== item.station && s !== "Packing").map(s =>
        <label className={checkLabel} key={s}><Checkbox color="success" checked={routes.includes(s)} onChange={e =>
          patch({ routes: e.target.checked ? [...routes, s] : routes.filter(r => r !== s) })} />{stationNames[s]}</label>)}</div>
    </details>
  </div>
}

export function Components({ item, patch, items }: Props & { items: MenuItem[] }) {
  const components = item.components ?? []
  const choices = items.filter(p => p.id !== item.id && !p.components?.length)
  return <details open={!item.id && !!item.components} className="my-2">
    <summary className={editorSummary}>Itens do combo · {components.length}</summary>
    <small className={helper}>O preço do combo inclui a versão básica dos itens. Os acréscimos são cobrados por unidade. Unidades iguais usam as mesmas escolhas.</small>
    {components.map((c, index) => {
      const child = choices.find(p => p.id === c.productId)
      return <div className="mb-2 grid grid-cols-[minmax(0,1fr)_100px_48px] items-center gap-2 [overflow-wrap:anywhere] max-[660px]:grid-cols-[minmax(0,1fr)_76px_48px]" key={c.productId}>
        <span>{child?.name}<small className="block text-muted">{child && stationNames[child.station]}{child?.availability !== "active" && " · Indisponível"}</small></span>
        <PlainInput type="number" required value={c.quantity || ""} label={"Quantidade de " + child?.name} input={{ inputMode: "numeric", min: 1, max: 50 }}
          onChange={e => patch({ components: replace(components, index, { ...c, quantity: Number(e.target.value) }) })} />
        <Button type="button" color="error" className={removeButton} aria-label={"Remover " + child?.name} onClick={() => patch({ components: components.filter(entry => entry !== c) })}>×</Button>
      </div>
    })}
    <PlainSelect fullWidth required={!item.id && !!item.components && !components.length} label="Adicionar produto ao combo" value="" onChange={e =>
      patch({ components: [...components, { productId: e.target.value as string, quantity: 1 }] })}>
      <option disabled value="">+ Adicionar produto ao combo</option>
      {choices.filter(p => !components.some(c => c.productId === p.id)).map(p =>
        <option key={p.id} value={p.id} disabled={p.availability !== "active"}>{p.name}</option>)}
    </PlainSelect>
  </details>
}

const blankOption = (): Option => ({ label: "", price: 0, parts: [] })

function OptionList({ options, update, primary }: {
  options: Option[]; update: (options: Option[]) => void; primary: Station
}) {
  return <>
    {options.map((option, i) => {
      const change = (fields: Partial<Option>) => update(replace(options, i, { ...option, ...fields }))
      const target = option.station ?? option.parts[0]?.station ?? primary
      return <div key={option.id ?? i} className="my-2.5 bg-[#f3f5f1] p-2.5">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(100px,28%)_48px] items-center gap-2 max-[420px]:grid-cols-[1fr_48px]">
          <PlainInput className="max-[420px]:col-span-full" required label={`Opção ${i+1}`} placeholder="Nome da opção" value={option.label}
            input={{ maxLength: 100 }} onChange={e => change({ label: e.target.value })} />
          <label className="flex items-center gap-1 text-[.85rem]">R$<PlainInput required type="number" label={`Preço da opção ${i+1}`} value={option.price}
            input={{ inputMode: "decimal", min: 0, max: 99999, step: "0.01" }} onChange={e => change({ price: Number(e.target.value) })} /></label>
          <Button type="button" color="error" className={removeButton} aria-label={`Excluir opção ${i+1}`} onClick={() => update(options.filter((_, n) => n !== i))}>×</Button>
        </div>
        <details>
          <summary className="min-h-12 cursor-pointer py-3 text-[.94rem] font-[650] text-ok [overflow-wrap:anywhere]">{stationNames[target]} · Receita e destino ({option.parts.length})</summary>
          <StationPicker label="Estação da opção" value={target} onChange={station =>
            change({ station, parts: option.parts.map(p => p.station === target ? { ...p, station } : p) })} />
          <RecipeEditor station={target} parts={option.parts} update={parts => change({ parts })} />
        </details>
      </div>
    })}
    <Button type="button" onClick={() => update([...options, blankOption()])}>+ Opção</Button>
  </>
}

export function ChoiceEditor({ item, patch }: Props) {
  const groups = item.groups
  return <section>
    <Typography variant="h3" className="m-0 text-[1.17rem] font-bold">Grupos de opções</Typography>
    <small className={helper}>Use mínimo zero para opções facultativas. Com máximo acima de um, cada opção pode ser escolhida uma vez.</small>
    {groups.map((group, index) => {
      const edit = (fields: Partial<Group>) => patch({ groups: replace(groups, index, { ...group, ...fields }) })
      return <details key={index} className="my-2 [&[open]]:pb-2.5" open={group.options.every(o => !o.id) || undefined}>
        <summary className={editorSummary}>{group.label || "Novo grupo"} · {group.min ?? 1} a {group.max ?? 1}</summary>
        <Field label="Nome do grupo" required value={group.label} input={{ maxLength: 100 }} onChange={e => edit({ label: e.target.value })} />
        <div className={`${formRow} my-2.5`}>
          <Field label="Mínimo" required type="number" value={group.min ?? 1} input={{ inputMode: "numeric", min: 0, max: 80 }} onChange={e => edit({ min: Number(e.target.value) })} />
          <Field label="Máximo" required type="number" value={group.max ?? 1} input={{ inputMode: "numeric", min: 1, max: 80 }} onChange={e => edit({ max: Number(e.target.value), defaultLabel: undefined })} />
        </div>
        {(group.max ?? 1) === 1 && <SelectField label="Opção padrão" value={group.defaultLabel ?? ""} onChange={e => edit({ defaultLabel: e.target.value || undefined })}>
          <option value="">Nenhuma</option>
          {group.options.map((o,i) => o.label && <option key={i}>{o.label}</option>)}
        </SelectField>}
        <OptionList primary={item.station} options={group.options} update={options =>
          edit({ options, defaultLabel: options.some(o => o.label === group.defaultLabel) ? group.defaultLabel : undefined })} />
        <Button type="button" color="error" className="mt-3 mb-2" onClick={() => {
          if (window.confirm("Excluir o grupo “" + (group.label || "Novo grupo") + "” e suas opções?")) {
            patch({ groups: groups.filter(g => g !== group) })
          }
        }}>Excluir grupo</Button>
      </details>
    })}
    <Button type="button" className="mb-2.5" onClick={() => patch({ groups: [...groups, { label: "", min: 1, max: 1, options: [blankOption()] }] })}>+ Grupo de opções</Button>
    <details className="my-2">
      <summary className={editorSummary}>Adicionais por quantidade · {item.extras.length}</summary>
      <Field label="Limite de adicionais" type="number" required={!!item.extras.length} value={item.limit || ""}
        input={{ inputMode: "numeric", min: 1, max: 30 }} onChange={e => patch({ limit: Number(e.target.value) })} />
      <label className={checkLabel}><Checkbox color="success" checked={usesHalves(item)} onChange={e => patch({ halfExtras: e.target.checked })} /> Cobrar por metade de pizza</label>
      <OptionList primary={item.station} options={item.extras} update={extras => patch({ extras, limit: item.limit || 1 })} />
    </details>
  </section>
}
