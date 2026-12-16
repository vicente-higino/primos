import { useState, type FormEvent } from "react"
import { publishProduct } from "./api"
import type { Menu, MenuItem, Portion } from "./catalog"
import { stations, type OrderSource } from "./domain"
import { available, minimumCharge } from "./recipes"
import { stationNames } from "./ticketLabels"
import "./MenuManager.css"

const money = (amount: number) => amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
const availability = { active: "Disponível", soldOut: "Esgotado", archived: "Arquivado" }
const channels: Record<OrderSource, string> = {
  Counter: "Balcão", Kiosk: "Totem", iFood: "iFood", WhatsApp: "WhatsApp", Phone: "Telefone",
}
const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
const ingredient = () => ({ name: "", amount: 1, unit: "un" as const, station: "Grill" as const })
const blank = (): MenuItem => ({
  id: "", name: "", category: "", station: "Grill", base: 0, minutes: null,
  prices: {}, availability: "active", parts: [ingredient()], groups: [], extras: [], limit: 0, removable: [],
})

function show(dialog: HTMLDialogElement | null) {
  dialog?.showModal()
  return () => dialog?.close()
}

type Edit = { item: MenuItem; version: number }

function ProductEditor({ edit, menu, close, online }: {
  edit: Edit; menu: Menu; close: () => void; online: boolean
}) {
  const [item, setItem] = useState(edit.item)
  const [parts, setParts] = useState(() => item.parts.map(p => ({ ...p, removable: item.removable.includes(p.name) })))
  const [optionPrices, setOptionPrices] = useState<Record<string, number>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const stale = menu.version !== edit.version
  const categories = [...new Set(menu.items.map(p => p.category))]
  const optionGroups = [...item.groups, ...(item.extras.length ? [{ label: "Adicionais", options: item.extras }] : [])]
  const minimum = item.groups.reduce((sum, group) => sum + Math.min(...group.options.map(o => optionPrices[o.id!] ?? o.price)), 0)
  const patch = (changes: Partial<MenuItem>) => setItem({ ...item, ...changes })
  function changePart(index: number, change: Partial<Portion & { removable: boolean }>) {
    setParts(parts.map((p, i) => i === index ? { ...p, ...change } : p))
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving || stale || !online) return
    setSaving(true)
    setError("")
    try {
      await publishProduct(edit.version, {
        ...item, id: item.id || undefined, optionPrices,
        parts, removable: parts.filter(p => p.removable).map(p => p.name),
      })
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível publicar.")
      setSaving(false)
    }
  }

  return <dialog className="product-editor" ref={show} aria-labelledby="editor-title" onCancel={event => {
    if (saving) event.preventDefault()
    else close()
  }}>
    <form onSubmit={save}>
      <div className="modal-heading">
        <h2 id="editor-title">{item.id ? "Editar produto" : "Novo produto"}</h2>
        <button className="modal-close" type="button" aria-label="Fechar" disabled={saving} onClick={close}>×</button>
      </div>
      <label className="field-label">Nome do produto
        <input required maxLength={100} value={item.name} onChange={event => patch({ name: event.target.value })} />
      </label>
      <div className="form-row">
        <label className="field-label">Categoria
          <input required list="menu-categories" maxLength={100} value={item.category} onChange={event => patch({ category: event.target.value })} />
          <datalist id="menu-categories">{categories.map(name => <option key={name} value={name} />)}</datalist>
        </label>
        <label className="field-label">Disponibilidade
          <select value={item.availability} onChange={event => patch({ availability: event.target.value as MenuItem["availability"] })}>
            {Object.entries(availability).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="field-label">Preço base (R$)
          <input type="number" min="0" max="99999" step="0.01" required defaultValue={item.base} onChange={event => patch({ base: Number(event.target.value) })} />
        </label>
        <label className="field-label">Preparo (min)
          <input type="number" min="0" max="1440" placeholder="Não definido" defaultValue={item.minutes ?? ""} onChange={event => patch({ minutes: event.target.value ? Number(event.target.value) : null })} />
        </label>
      </div>
      <label className="field-label">Estação principal
        <select value={item.station} onChange={event => patch({ station: event.target.value as MenuItem["station"] })}>
          {stations.map(station => <option key={station} value={station}>{stationNames[station]}</option>)}
        </select>
      </label>
      <details>
        <summary>Preços por canal</summary>
        <small>Em branco usa o preço base. Os valores das opções são somados à base.</small>
        {Object.entries(channels).map(([source, label]) => <label className="price-row" key={source}>{label}
          <input type="number" min="0" max="99999" step="0.01" placeholder={money(item.base)}
            defaultValue={item.prices[source as OrderSource] ?? ""} onChange={event => patch({ prices: {
              ...item.prices, [source]: event.target.value ? Number(event.target.value) : undefined,
            } })} />
        </label>)}
      </details>
      <details open={!item.id}>
        <summary>Receita base · {parts.length}</summary>
        {parts.map((p, i) => <div className="ingredient-edit" key={i}>
          <input required maxLength={100} aria-label={`Ingrediente ${i+1}`} placeholder="Ingrediente" value={p.name} onChange={event => changePart(i, { name: event.target.value })} />
          <input required aria-label={`Quantidade ${i+1}`} type="number" step="0.001" min="0.001" max="100000" value={p.amount || ""} onChange={event => changePart(i, { amount: Number(event.target.value) })} />
          <select aria-label={`Unidade ${i+1}`} value={p.unit} onChange={event => changePart(i, { unit: event.target.value as Portion["unit"] })}>
            {["un","g","ml","porção"].map(unit => <option key={unit}>{unit}</option>)}
          </select>
          <button type="button" aria-label={`Excluir ingrediente ${i+1}`} onClick={() => setParts(parts.filter((_, index) => i !== index))}>×</button>
          <label><input type="checkbox" checked={p.removable} onChange={event => changePart(i, { removable: event.target.checked })} /> Permitir retirada</label>
        </div>)}
        <button type="button" onClick={() => setParts([...parts, { ...ingredient(), removable: false }])}>+ Ingrediente</button>
      </details>
      {optionGroups.map(group => <details key={group.label}>
        <summary>{group.label} · {group.options.length}</summary>
        {group.options.map(option => <label className="price-row" key={option.id}>{option.label}
          <input type="number" required min="0" max="99999" step="0.01" defaultValue={option.price}
            onChange={event => setOptionPrices({ ...optionPrices, [option.id!]: Number(event.target.value) })} />
        </label>)}
      </details>)}
      <div className="editor-actions">
        {(error || stale || !online) && <p className="late" role="alert">{!online ? "Servidor indisponível" : stale ? "O cardápio mudou. Feche e reabra o produto." : error}</p>}
        <div className="modal-actions">
          <strong>{item.groups.length ? "A partir de " : ""}{money(item.base + minimum)}</strong>
          <button type="submit" className="primary" disabled={saving || stale || !online}>{saving ? "Publicando…" : "Publicar alterações"}</button>
        </div>
      </div>
    </form>
  </dialog>
}

export default function MenuManager({ menu, online }: { menu: Menu; online: boolean }) {
  const [edit, setEdit] = useState<Edit | null>(null)
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState("")
  const categories = [...new Set(menu.items.map(item => item.category))]
  const results = menu.items.filter(item => (!category || category === item.category) && normalize(item.name).includes(normalize(search.trim())))
  return <main className="queue manager">
    <div className="heading"><h1>Cardápio</h1>
      <button className="primary" disabled={!online} onClick={() => setEdit({ item: blank(), version: menu.version })}>Novo produto</button>
    </div>
    <div className="menu-search">
      <input type="search" placeholder="Buscar produto" aria-label="Buscar produto" value={search} onChange={event => setSearch(event.target.value)} />
      <select value={category} aria-label="Filtrar categoria" onChange={event => setCategory(event.target.value)}>
        <option value="">Todas as categorias</option>
        {categories.map(name => <option key={name}>{name}</option>)}
      </select>
    </div>
    <p className="summary" role="status">{results.length} de {menu.items.length} produtos · Versão {menu.version}</p>
    {results.map(item => <button className="product-row" type="button" key={item.id} disabled={!online}
      onClick={() => setEdit({ item, version: menu.version })}>
      <span>{item.name}<small>{item.category} · {stationNames[item.station]}{item.minutes !== null && " · " + item.minutes + " min"}</small></span>
      <span className={item.availability === "active" ? "online" : "late"}>{item.availability === "active" && !available(item, menu.items) ? "Falta componente" : availability[item.availability]}</span>
      <span>{money(item.base + item.groups.reduce((sum,g) => sum + minimumCharge(g), 0))}</span>
      <span>Editar</span>
    </button>)}
    {edit && <ProductEditor menu={menu} edit={edit} online={online} close={() => setEdit(null)} />}
  </main>
}
