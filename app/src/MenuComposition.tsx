import type { Group, MenuItem, Option, Portion } from "./catalog"
import { stations, type Station } from "./domain"
import { stationNames } from "./ticketLabels"
import { usesHalves } from "./recipes"

type Props = { item: MenuItem; patch: (change: Partial<MenuItem>) => void }

function ingredient(station: Station): Portion {
  return { station, name: "", amount: 1, unit: "un" }
}

function replace<T>(list: T[], index: number, value: T) {
  return list.map((entry, i) => i === index ? value : entry)
}

function StationPicker({ value, onChange, label }: {
  value: Station; onChange: (value: Station) => void; label: string
}) {
  return <select aria-label={label} value={value} onChange={e => onChange(e.target.value as Station)}>
    {stations.map(s => <option key={s} value={s}>{stationNames[s]}</option>)}
  </select>
}

type EditablePart = Portion & { removable?: boolean }
export function RecipeEditor({ parts, update, station, removals }: {
  parts: EditablePart[]; update: (parts: EditablePart[]) => void; station: Station; removals?: boolean
}) {
  function change(index: number, fields: Partial<EditablePart>) {
    update(replace(parts, index, { ...parts[index], ...fields }))
  }
  return <>
    {parts.map((p, i) => <div className="ingredient-edit" key={i}>
      <input required maxLength={100} aria-label={`Ingrediente ${i+1}`} placeholder="Ingrediente" value={p.name} onChange={e => change(i, { name: e.target.value })} />
      <input required aria-label={`Quantidade ${i+1}`} type="number" inputMode="decimal" step="0.001" min="0.001" max="100000" value={p.amount || ""} onChange={e => change(i, { amount: Number(e.target.value) })} />
      <select aria-label={`Unidade ${i+1}`} value={p.unit} onChange={e => change(i, { unit: e.target.value as Portion["unit"] })}>
        {["un","g","ml","porção"].map(unit => <option key={unit}>{unit}</option>)}
      </select>
      <button type="button" className="caution remove-part" aria-label={`Excluir ingrediente ${i+1}`} onClick={() => update(parts.filter((_, index) => i !== index))}>×</button>
      <StationPicker label={`Estação do ingrediente ${i+1}`} value={p.station} onChange={s => change(i, { station: s })} />
      {removals && <label><input type="checkbox" checked={!!p.removable} onChange={e => change(i, { removable: e.target.checked })} /> Permitir retirada</label>}
    </div>)}
    <button type="button" onClick={() => update([...parts, ingredient(station)])}>+ Ingrediente</button>
  </>
}

export function Routing({ item, patch, move }: Props & { move: (station: Station) => void }) {
  const routes = item.routes ?? []
  return <div className="routing">
    <label className="field-label">Estação principal
      <StationPicker label="Estação principal" value={item.station} onChange={move} />
    </label>
    <details>
      <summary>Estações adicionais fixas · {routes.length}</summary>
      <small>Recebem todos os pedidos deste produto. Embalagem aguarda as etapas de preparo.</small>
      <div className="route-list">{stations.filter(s => s !== item.station && s !== "Packing").map(s =>
        <label key={s}><input type="checkbox" checked={routes.includes(s)} onChange={e =>
          patch({ routes: e.target.checked ? [...routes, s] : routes.filter(r => r !== s) })} />{stationNames[s]}</label>)}</div>
    </details>
  </div>
}

export function Components({ item, patch, items }: Props & { items: MenuItem[] }) {
  const components = item.components ?? []
  const choices = items.filter(p => p.id !== item.id && !p.components?.length)
  return <details open={!item.id && !!item.components} className="combo-editor">
    <summary>Itens do combo · {components.length}</summary>
    <small>O preço do combo inclui a versão básica dos itens. Os acréscimos são cobrados por unidade. Unidades iguais usam as mesmas escolhas.</small>
    {components.map((c, index) => {
      const child = choices.find(p => p.id === c.productId)
      return <div className="combo-row" key={c.productId}>
        <span>{child?.name}<small>{child && stationNames[child.station]}{child?.availability !== "active" && " · Indisponível"}</small></span>
        <input type="number" inputMode="numeric" min={1} max={50} required value={c.quantity || ""} aria-label={"Quantidade de " + child?.name}
          onChange={e => patch({ components: replace(components, index, { ...c, quantity: Number(e.target.value) }) })} />
        <button type="button" className="caution remove-part" aria-label={"Remover " + child?.name} onClick={() => patch({ components: components.filter(entry => entry !== c) })}>×</button>
      </div>
    })}
    <select required={!item.id && !!item.components && !components.length} aria-label="Adicionar produto ao combo" value="" onChange={e =>
      patch({ components: [...components, { productId: e.target.value, quantity: 1 }] })}>
      <option disabled value="">+ Adicionar produto ao combo</option>
      {choices.filter(p => !components.some(c => c.productId === p.id)).map(p =>
        <option key={p.id} value={p.id} disabled={p.availability !== "active"}>{p.name}</option>)}
    </select>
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
      return <div key={option.id ?? i} className="option-block">
        <div className="option-row">
          <input required maxLength={100} aria-label={`Opção ${i+1}`} placeholder="Nome da opção" value={option.label} onChange={e => change({ label: e.target.value })} />
          <label className="option-price">R$<input required type="number" inputMode="decimal" aria-label={`Preço da opção ${i+1}`} min={0} max={99999} step="0.01" value={option.price} onChange={e => change({ price: Number(e.target.value) })} /></label>
          <button type="button" className="caution remove-part" aria-label={`Excluir opção ${i+1}`} onClick={() => update(options.filter((_, n) => n !== i))}>×</button>
        </div>
        <details>
          <summary>{stationNames[target]} · Receita e destino ({option.parts.length})</summary>
          <StationPicker label="Estação da opção" value={target} onChange={station =>
            change({ station, parts: option.parts.map(p => p.station === target ? { ...p, station } : p) })} />
          <RecipeEditor station={target} parts={option.parts} update={parts => change({ parts })} />
        </details>
      </div>
    })}
    <button type="button" onClick={() => update([...options, blankOption()])}>+ Opção</button>
  </>
}

export function ChoiceEditor({ item, patch }: Props) {
  const groups = item.groups
  return <section className="choice-editor">
    <h3>Grupos de opções</h3>
    <small>Use mínimo zero para opções facultativas. Com máximo acima de um, cada opção pode ser escolhida uma vez.</small>
    {groups.map((group, index) => {
      const edit = (fields: Partial<Group>) => patch({ groups: replace(groups, index, { ...group, ...fields }) })
      return <details key={index} open={group.options.every(o => !o.id) || undefined}>
        <summary>{group.label || "Novo grupo"} · {group.min ?? 1} a {group.max ?? 1}</summary>
        <label className="field-label">Nome do grupo
          <input required maxLength={100} value={group.label} onChange={e => edit({ label: e.target.value })} />
        </label>
        <div className="form-row">
          <label className="field-label">Mínimo<input required type="number" inputMode="numeric" min={0} max={80} value={group.min ?? 1} onChange={e => edit({ min: Number(e.target.value) })} /></label>
          <label className="field-label">Máximo<input required type="number" inputMode="numeric" min={1} max={80} value={group.max ?? 1} onChange={e => edit({ max: Number(e.target.value), defaultLabel: undefined })} /></label>
        </div>
        {(group.max ?? 1) === 1 && <label className="field-label">Opção padrão
          <select value={group.defaultLabel ?? ""} onChange={e => edit({ defaultLabel: e.target.value || undefined })}>
            <option value="">Nenhuma</option>
            {group.options.map((o,i) => o.label && <option key={i}>{o.label}</option>)}
          </select>
        </label>}
        <OptionList primary={item.station} options={group.options} update={options =>
          edit({ options, defaultLabel: options.some(o => o.label === group.defaultLabel) ? group.defaultLabel : undefined })} />
        <button type="button" className="caution delete-group" onClick={() => {
          if (window.confirm("Excluir o grupo “" + (group.label || "Novo grupo") + "” e suas opções?")) {
            patch({ groups: groups.filter(g => g !== group) })
          }
        }}>Excluir grupo</button>
      </details>
    })}
    <button type="button" onClick={() => patch({ groups: [...groups, { label: "", min: 1, max: 1, options: [blankOption()] }] })}>+ Grupo de opções</button>
    <details>
      <summary>Adicionais por quantidade · {item.extras.length}</summary>
      <label className="field-label">Limite de adicionais
        <input type="number" inputMode="numeric" required={!!item.extras.length} min={1} max={30} value={item.limit || ""} onChange={e => patch({ limit: Number(e.target.value) })} />
      </label>
      <label className="check"><input type="checkbox" checked={usesHalves(item)} onChange={e => patch({ halfExtras: e.target.checked })} /> Cobrar por metade de pizza</label>
      <OptionList primary={item.station} options={item.extras} update={extras => patch({ extras, limit: item.limit || 1 })} />
    </details>
  </section>
}
