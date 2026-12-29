import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import type { CatalogIngredient, Group, MenuItem, Option, Portion } from "./catalog"
import type { Station } from "./domain"
import { useStations } from "./useStations"
import { usesHalves } from "./recipes"
import ChannelSwitch, { useChannelView } from "./ChannelSwitch"
import { withPrice } from "./channelPrices"
import { money, sourceLabels } from "./ticketLabels"
import { allowsDefault } from "./groupRules"
import { namePortion, published, scaled } from "./flavours"
import OptionSelection from "./OptionBulk"
import { catalogList, copyGroup, copyLabel, copyOptions, editedDefault, groupLimits, linkedExtras, linkedProducts, linkExtras, newLinkId } from "./menuGroups"
import SourcePicker, { type SourceSection } from "./SourcePicker"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { ChoiceGroup, Field, PlainInput, PlainSelect, SelectField } from "./ui"
import { checkLabel, editorSummary } from "./styles"

const removeButton = "w-12 min-w-12 p-0 text-[1.3rem]"

type Props = { item: MenuItem; patch: (change: Partial<MenuItem>) => void }

function ingredient(station: Station): Portion {
  return { station, name: "", amount: 1, unit: "un" }
}

function replace<T>(list: T[], index: number, value: T) {
  return list.map((entry, i) => i === index ? value : entry)
}

/** An archived station stays visible while the recipe still uses it, so it can be replaced. */
function StationOptions({ value }: { value: Station }) {
  const { stations, stationName } = useStations()
  return <>
    {!stations.includes(value) && <option value={value} disabled>{stationName(value)} · Arquivada</option>}
    {stations.map(s => <option key={s} value={s}>{stationName(s)}</option>)}
  </>
}

function StationPicker({ value, onChange, label, className }: {
  value: Station; onChange: (value: Station) => void; label: string; className?: string
}) {
  return <PlainSelect className={className} label={label} value={value} onChange={e => onChange(e.target.value as Station)}>
    <StationOptions value={value} />
  </PlainSelect>
}

const Catalog = createContext<CatalogIngredient[]>([])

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
    update(replace(parts, index, namePortion(catalog, parts[index], fields)))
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
  const { stations, stationName } = useStations()
  const routes = item.routes ?? []
  return <div className="grid gap-3">
    <SelectField label="Estação principal" value={item.station} onChange={e => move(e.target.value as Station)}>
      <StationOptions value={item.station} />
    </SelectField>
    <details>
      <summary className={editorSummary}>Estações adicionais fixas · {routes.length}</summary>
      <div className="flex flex-wrap gap-2">{[...stations, ...routes.filter(r => !stations.includes(r))].filter(s => s !== item.station && s !== "Packing").map(s =>
        <label className={checkLabel} key={s}><Checkbox color="success" checked={routes.includes(s)} onChange={e =>
          patch({ routes: e.target.checked ? [...routes, s] : routes.filter(r => r !== s) })} />{stationName(s)}</label>)}</div>
    </details>
  </div>
}

export function Components({ item, patch, items }: Props & { items: MenuItem[] }) {
  const { stationName } = useStations()
  const components = item.components ?? []
  const choices = items.filter(p => p.id !== item.id && !p.components?.length)
  return <details open={!item.id && !!item.components} className="my-2">
    <summary className={editorSummary}>Itens do combo · {components.length}</summary>
    {components.map((c, index) => {
      const child = choices.find(p => p.id === c.productId)
      return <div className="mb-2 grid grid-cols-[minmax(0,1fr)_100px_48px] items-center gap-2 [overflow-wrap:anywhere] max-[660px]:grid-cols-[minmax(0,1fr)_76px_48px]" key={c.productId}>
        <span>{child?.name}<small className="block text-muted">{child && stationName(child.station)}{child?.availability !== "active" && " · Indisponível"}</small></span>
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

/** A copy of one option right after it, with a free name and no ID, so it is published as a new option. */
function duplicateOption(options: Option[], index: number): Option[] {
  const { id: _id, stockOut: _stock, ...option } = options[index]
  const copy = { ...option, label: copyLabel(option.label, options.map(o => o.label)), parts: option.parts.map(p => ({ ...p })) }
  return [...options.slice(0, index + 1), copy, ...options.slice(index + 1)]
}

/**
 * Limit, half pricing and the add-on list: used in the product editor and in Grupos. `children` sits above the list,
 * `actions` beside the add button.
 */
export function ExtrasFields({ item, patch, children, actions }: {
  item: Pick<MenuItem, "extras" | "limit" | "halfExtras" | "station" | "groups" | "removable" | "parts" | "name" | "category" | "base">
  patch: (change: Partial<MenuItem>) => void; children?: ReactNode; actions?: ReactNode
}) {
  return <>
    <Field label="Limite de adicionais" type="number" required={!!item.extras.length} value={item.limit || ""}
      input={{ inputMode: "numeric", min: 1, max: 30 }} onChange={e => patch({ limit: Number(e.target.value) })} />
    <label className={checkLabel}><Checkbox color="success" checked={usesHalves(item)} onChange={e => patch({ halfExtras: e.target.checked })} /> Cobrar por metade de pizza</label>
    {children}
    <OptionList primary={item.station} options={item.extras} addLabel="+ Adicional" actions={actions}
      update={extras => patch({ extras, limit: item.limit || 1 })} />
  </>
}

/** Name, limits, default and options of one group: used in the product editor and in Grupos. */
export function GroupFields({ group, edit, primary, lockHalves, fixed }: { group: Group; edit: (fields: Partial<Group>) => void; primary: Station; lockHalves?: boolean
  /** Flavours shared with other sizes: new ones need every size's price, so they are added in Grupos. */ fixed?: boolean }) {
  const repeat = group.extraPrice !== undefined
  const min = group.min ?? 1, max = group.max ?? 1
  const changeLimits = (fields: Partial<Group>) => edit(allowsDefault({ ...group, ...fields }) ? fields : { ...fields, defaultLabel: undefined })
  return <>
    <Field label="Nome do grupo" required value={group.label} input={{ maxLength: 100 }} onChange={e => edit({ label: e.target.value })} />
    {/* Meio a meio: one flavour per half, prices per half. Each half is always one choice. */}
    <label className={checkLabel}><Checkbox color="success" checked={!!group.halves} disabled={lockHalves || fixed}
      onChange={e => edit(e.target.checked ? { halves: true, min: 1, max: 1, extraPrice: undefined } : { halves: undefined })} />Meio a meio · preço por metade</label>
    {!group.halves && <>
      <label className={checkLabel}><Checkbox color="success" checked={repeat}
        onChange={e => changeLimits({ extraPrice: e.target.checked ? 0 : undefined })} />Permitir repetir e misturar opções neste produto</label>
      <div className="my-2.5 grid grid-cols-2 gap-3">
        <Field label={repeat ? "Quantidade inclusa" : "Mínimo"} required type="number" value={min} input={{ inputMode: "numeric", min: 0, max: 80 }} onChange={e => changeLimits({ min: Number(e.target.value) })} />
        <Field label={repeat ? "Máximo total" : "Máximo"} required type="number" value={max} input={{ inputMode: "numeric", min: Math.max(1, min), max: 80 }} onChange={e => changeLimits({ max: Number(e.target.value) })} />
      </div>
      {repeat && max > min && <Field label="Preço por unidade extra (R$)" required type="number" value={group.extraPrice}
        input={{ inputMode: "decimal", min: 0, max: 99999, step: "0.01" }} onChange={e => edit({ extraPrice: Number(e.target.value) })} />}
    </>}
    {allowsDefault(group) && <ChoiceGroup className="my-2" label="Opção padrão" value={group.defaultLabel ?? ""} maxButtons={6}
      change={value => edit({ defaultLabel: value || undefined })}
      options={[["", "Nenhuma"] as const, ...[...new Set(group.options.map(o => o.label.trim()).filter(Boolean))]
        .map(label => [label, label, { detail: repeat && max > 1 ? min + "×" : undefined }] as const)]} />}
    {repeat && <strong className="mt-3 block">Acréscimo por opção, também nas unidades inclusas</strong>}
    <OptionList primary={primary} options={group.options} keepOne fixed={fixed} update={options =>
      edit({ options, defaultLabel: editedDefault(group.defaultLabel, group.options, options) })} />
  </>
}

/** The quantities of a new size, as a multiple of the size its flavours came from. */
function SizeField({ options, update }: { options: Option[]; update: (options: Option[]) => void }) {
  const [start] = useState(options)
  const [times, setTimes] = useState("")
  return <Field className="basis-full" label="Multiplicar as quantidades por" type="number" required value={times} input={{ inputMode: "decimal", min: "0.001", max: "100", step: "0.001" }}
    hint="1 mantém as quantidades" onChange={event => {
      setTimes(event.target.value)
      const ratio = Number(event.target.value)
      if (!(ratio > 0)) return
      update(options.map(option => {
        const from = start.find(o => o.id === option.id)
        return { ...option, parts: option.parts.map(p => { const q = from?.parts.find(x => x.name === p.name); return q ? { ...p, amount: scaled(q.amount, ratio) } : p }) }
      }))
    }} />
}

const groupAction = "min-h-12 min-w-12"
/** Add buttons side by side; stacked at full width on phones so they do not wrap unevenly. */
const actionRow = "flex flex-wrap gap-2 max-[480px]:flex-col"
const optionCount = (count: number) => count + (count === 1 ? " opção" : " opções")

function OptionList({ options, update, primary, addLabel = "+ Opção", actions, keepOne, fixed }: {
  options: Option[]; update: (options: Option[]) => void; primary: Station; addLabel?: string; actions?: ReactNode; keepOne?: boolean; fixed?: boolean
}) {
  const { stationName } = useStations()
  const catalog = useContext(Catalog)
  const [selecting, setSelecting] = useState(false)
  const view = useChannelView(options), { source } = view
  if (selecting) return <OptionSelection source={source} lists={[options]} start={[options]} names={[""]} catalog={catalog} primary={primary} keepOne={keepOne}
    update={([next]) => update(published(next))} done={() => setSelecting(false)} />
  return <>
    {options.length > 0 && <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <ChannelSwitch lists={[options]} view={view} />
      {options.length > 1 && <Button type="button" className="ml-auto min-h-12" onClick={() => setSelecting(true)}>Selecionar</Button>}
    </div>}
    {options.map((option, i) => {
      const change = (fields: Partial<Option>) => update(replace(options, i, { ...option, ...fields }))
      const target = option.station ?? option.parts[0]?.station ?? primary
      return <div key={option.id ?? i} className="my-2.5 bg-[#f3f5f1] p-2.5">
        <div className={`grid grid-cols-[minmax(0,1fr)_minmax(100px,28%)_48px] gap-2 max-[420px]:grid-cols-[1fr_48px] ${source ? "items-end" : "items-center"}`}>
          <PlainInput className="max-[420px]:col-span-full" required label={`Opção ${i+1}`} placeholder="Nome da opção" value={option.label}
            input={{ maxLength: 100 }} onChange={e => change({ label: e.target.value })} />
          {source ? <label className="grid gap-1 text-[.85rem]">{sourceLabels[source]} (R$)<PlainInput type="number" label={`Preço da opção ${i+1} · ${sourceLabels[source]}`} value={option.prices?.[source] ?? ""} placeholder={money(option.price)}
            input={{ inputMode: "decimal", min: 0, max: 99999, step: "0.01" }} onChange={e => update(replace(options, i, withPrice(option, e.target.value === "" ? NaN : Number(e.target.value), source)))} /></label>
          : <label className="flex items-center gap-1 text-[.85rem]">R$<PlainInput required type="number" label={`Preço da opção ${i+1}`} value={option.price}
            input={{ inputMode: "decimal", min: 0, max: 99999, step: "0.01" }} onChange={e => change({ price: Number(e.target.value) })} /></label>}
          <Button type="button" color="error" className={removeButton} aria-label={`Excluir opção ${i+1}`} onClick={() => update(options.filter((_, n) => n !== i))}>×</Button>
        </div>
        {/* Duplicar sits on the recipe line, away from the delete button above. */}
        <div className="relative mt-3">
          <details>
            <summary className="min-h-12 cursor-pointer py-3 pr-[120px] text-[.94rem] font-[650] text-ok [overflow-wrap:anywhere]">{stationName(target)} · Receita e destino ({option.parts.length})</summary>
            <StationPicker label="Estação da opção" value={target} onChange={station =>
              change({ station, parts: option.parts.map(p => p.station === target ? { ...p, station } : p) })} />
            <RecipeEditor station={target} parts={option.parts} update={parts => change({ parts })} removals />
          </details>
          {!fixed && <Button type="button" className="absolute top-0 right-0 min-h-12 min-w-[108px]" aria-label={`Duplicar opção ${i+1}`}
            onClick={() => update(duplicateOption(options, i))}>Duplicar</Button>}
        </div>
      </div>
    })}
    <div className={`mt-2 ${actionRow}`}>
      {/* A new option starts where the group's first option is made, so a linked or drinks group keeps its station. */}
      {fixed ? <small className="text-muted">Para incluir um sabor, use Editar grupo em Grupos.</small> : <Button type="button" className="min-h-12" onClick={() => {
        const first = options[0], station = first && (first.station ?? first.parts[0]?.station)
        update([...options, station && station !== primary ? { ...blankOption(), station } : blankOption()])
      }}>{addLabel}</Button>}
      {actions}
    </div>
  </>
}

let lastKey = 0
const freshKey = () => ++lastKey

export function ChoiceEditor({ item, patch, items, focus }: Props & { items: MenuItem[]; focus?: string }) {
  const groups = item.groups
  // Stable keys keep each group's open state and focus with it when groups move.
  const [stored, setKeys] = useState(() => groups.map(freshKey))
  const keys = stored.length === groups.length ? stored : groups.map((_, i) => stored[i] ?? freshKey())
  const focusing = useRef<{ key: number; up: boolean } | null>(null)
  const section = useRef<HTMLElement>(null)
  // Opened from Grupos: bring that group into view once.
  useEffect(() => {
    const index = focus === undefined ? -1 : groups.findIndex(g => g.label === focus)
    if (index >= 0) section.current?.querySelector(`[data-group="${keys[index]}"]`)?.scrollIntoView({ block: "start" })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // After a move, keep focus on the arrow that was tapped (or the other one once it reaches an end).
  useEffect(() => {
    const focus = focusing.current
    if (!focus) return
    focusing.current = null
    const actions = section.current?.querySelectorAll<HTMLButtonElement>(`[data-group="${focus.key}"] [data-move]`)
    const [up, down] = actions ?? []
    const target = focus.up ? (up?.disabled ? down : up) : (down?.disabled ? up : down)
    target?.focus()
  })
  const sources = items.filter(p => p.id !== item.id && p.availability !== "archived")
  const withGroups = sources.filter(p => p.groups.length)
  const withExtras = sources.filter(p => p.extras.length)
  const full = groups.length >= 30
  const [picking, setPicking] = useState<"groups" | "extras" | null>(null)
  function update(next: Group[], nextKeys: number[]) {
    setKeys(nextKeys)
    patch({ groups: next })
  }
  function swap(index: number, by: number) {
    const next = [...groups], nextKeys = [...keys]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    ;[nextKeys[index], nextKeys[index + by]] = [nextKeys[index + by], nextKeys[index]]
    update(next, nextKeys)
    focusing.current = { key: keys[index], up: by < 0 }
  }
  function duplicate(index: number) {
    const next = [...groups], nextKeys = [...keys]
    next.splice(index + 1, 0, copyGroup(groups[index], item.station, item.station, groups.map(g => g.label)))
    nextKeys.splice(index + 1, 0, freshKey())
    update(next, nextKeys)
  }
  const taken = (label: string) => groups.some(g => g.label.trim().toLowerCase() === label.trim().toLowerCase())
  function copyGroups(source: MenuItem, picked: Group[]) {
    const next = [...groups]
    for (const group of picked.slice(0, 30 - groups.length)) next.push(copyGroup(group, source.station, item.station, next.map(g => g.label)))
    update(next, [...keys, ...next.slice(groups.length).map(freshKey)])
  }
  // A linked group shares its name, so the picker offers Vincular only when the name is free here.
  function linkGroup(group: Group) {
    update([...groups, { ...group, linkId: group.linkId ?? newLinkId(), options: group.options.map(({ stockOut: _s, ...o }) => o) }], [...keys, freshKey()])
  }
  const joinedAlready = (group: Group) => !!items.find(p => p.id === item.id)?.groups.some(g => g.linkId && g.linkId === group.linkId)
  const extrasShared = linkedExtras(item, items)
  function importExtras(source: MenuItem, link: boolean) {
    if (link) {
      patch({ extras: linkExtras(item, source), limit: source.limit, halfExtras: usesHalves(source), extrasLinkId: source.extrasLinkId ?? newLinkId() })
      return
    }
    const taken = item.extras.map(o => o.label.trim().toLowerCase())
    const fresh = copyOptions(source.extras, source.station, item.station).filter(o => !taken.includes(o.label.trim().toLowerCase()))
    patch({ extras: [...item.extras, ...fresh], limit: item.limit || source.limit,
      ...(item.extras.length ? {} : { halfExtras: usesHalves(source) }) })
  }
  const groupSections: SourceSection[] = withGroups.map(p => ({
    key: p.id, title: p.name,
    actions: p.groups.length > 1 ? [{ label: "Copiar todos", disabled: full, run: () => copyGroups(p, p.groups) }] : [],
    rows: p.groups.map((g, i) => {
      // Linked here already, including a link made in this editor and not yet published (it shares the option IDs).
      const here = groups.some(h => h.linkId && (h.linkId === g.linkId || h.options.some(o => o.id && g.options.some(m => m.id === o.id))))
      const clash = !here && taken(g.label)
      return { key: String(i), label: g.label,
        detail: [groupLimits(g), optionCount(g.options.length), g.linkId && "Vinculado"].filter(Boolean).join(" · "),
        note: here ? "Já vinculado neste produto" : clash ? "Nome já usado neste produto: só copiar" : undefined,
        search: g.options.flatMap(o => [o.label, ...o.parts.map(part => part.name)]).join(" "),
        actions: [{ label: "Copiar", disabled: full, run: () => copyGroups(p, [g]) }, { label: "Vincular", disabled: full || here || clash, run: () => linkGroup(g) }] }
    }),
  }))
  const extraSections: SourceSection[] = [{ key: "extras", rows: withExtras.map(p => {
    const here = !!item.extrasLinkId && p.extrasLinkId === item.extrasLinkId
    return { key: p.id, label: p.name, detail: p.extras.length + (p.extras.length === 1 ? " adicional" : " adicionais") + (p.extrasLinkId ? " · Vinculado" : ""),
      note: here ? "Já vinculado neste produto" : undefined, search: p.extras.flatMap(o => [o.label, ...o.parts.map(part => part.name)]).join(" "),
      actions: [{ label: "Copiar", run: () => importExtras(p, false) }, { label: "Vincular", disabled: here, run: () => importExtras(p, true) }] }
  }) }]
  return <section ref={section}>
    <Typography variant="h3" className="m-0 text-[1.17rem] font-bold">Grupos de opções</Typography>
    {groups.map((group, index) => {
      const edit = (fields: Partial<Group>) => patch({ groups: replace(groups, index, { ...group, ...fields }) })
      const name = group.label || "Novo grupo"
      const shared = linkedProducts(group, item, items).map(link => link.product)
      return <details key={keys[index]} data-group={keys[index]} className="my-2 scroll-mt-2 [&[open]]:pb-2.5" open={group.options.every(o => !o.id) || (group.halves && shared.length > 0 && !joinedAlready(group)) || (focus !== undefined && group.label === focus) || undefined}>
        <summary className={editorSummary}>{name} · {groupLimits(group)} · {optionCount(group.options.length)}{shared.length > 0 && " · Vinculado"}</summary>
        {shared.length > 0 && <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 bg-[#eef3f8] p-2.5">
          <span className="[overflow-wrap:anywhere]">Vinculado a {shared.map(p => p.name).join(", ")}</span>
          <Button type="button" className={groupAction} onClick={() => edit(copyGroup(group, item.station, item.station, []))}>Desvincular</Button>
          {!group.halves && <label className={`${checkLabel} basis-full`}><Checkbox color="success" checked={!!group.samePrices}
            onChange={e => edit({ samePrices: e.target.checked || undefined })} />Mesmos preços e quantidades em todos</label>}
          {/* A new size starts with another one's quantities, which only its maker can tell how to change. */}
          {group.halves && !joinedAlready(group) && <SizeField options={group.options} update={options => edit({ options })} />}
        </div>}
        <GroupFields group={group} edit={edit} primary={item.station} fixed={!!group.halves && shared.length > 0} />
        <div className="mt-3 mb-2 flex flex-wrap items-center gap-2 border-0 border-t border-solid border-rule pt-3">
          <Button type="button" data-move className={`${groupAction} text-[1.2rem]`} aria-label={"Subir grupo " + name} disabled={index === 0} onClick={() => swap(index, -1)}>↑</Button>
          <Button type="button" data-move className={`${groupAction} text-[1.2rem]`} aria-label={"Descer grupo " + name} disabled={index === groups.length - 1} onClick={() => swap(index, 1)}>↓</Button>
          <Button type="button" className={groupAction} disabled={full} onClick={() => duplicate(index)}>Duplicar grupo</Button>
          <Button type="button" color="error" className={`${groupAction} ml-auto`} onClick={() => {
            if (window.confirm("Excluir o grupo “" + name + "” e suas opções?")) update(groups.filter(g => g !== group), keys.filter((_, i) => i !== index))
          }}>Excluir grupo</Button>
        </div>
      </details>
    })}
    <div className={`mb-2.5 ${actionRow}`}>
      <Button type="button" className="min-h-12" disabled={full}
        onClick={() => update([...groups, { label: "", min: 1, max: 1, options: [blankOption()] }], [...keys, freshKey()])}>+ Novo grupo</Button>
      {withGroups.length > 0 && <Button type="button" className="min-h-12" disabled={full} onClick={() => setPicking("groups")}>Usar de outro produto</Button>}
    </div>
    {picking === "groups" && <SourcePicker title="Grupo de outro produto" search="Buscar produto ou grupo" sections={groupSections} close={() => setPicking(null)} />}
    {picking === "extras" && <SourcePicker title="Adicionais de outro produto" search="Buscar produto" sections={extraSections} close={() => setPicking(null)} />}
    <details className="my-2">
      <summary className={editorSummary}>Adicionais por quantidade · {item.extras.length}{extrasShared.length > 0 && " · Vinculado"}</summary>
      <ExtrasFields item={item} patch={patch} actions={withExtras.length > 0 &&
        <Button type="button" className="min-h-12" onClick={() => setPicking("extras")}>Usar de outro produto</Button>}>
      {extrasShared.length > 0 && <div className="my-2.5 flex flex-wrap items-center justify-between gap-2 bg-[#eef3f8] p-2.5">
        <span className="[overflow-wrap:anywhere]">Vinculado a {extrasShared.map(p => p.name).join(", ")}</span>
        <Button type="button" className={groupAction} onClick={() =>
          patch({ extrasLinkId: undefined, extrasSamePrices: undefined, extras: copyOptions(item.extras, item.station, item.station) })}>Desvincular</Button>
        <label className={`${checkLabel} basis-full`}><Checkbox color="success" checked={!!item.extrasSamePrices}
          onChange={e => patch({ extrasSamePrices: e.target.checked || undefined })} />Mesmos preços e quantidades em todos</label>
      </div>}
      </ExtrasFields>
    </details>
  </section>
}
