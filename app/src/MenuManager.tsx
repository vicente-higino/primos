import SearchField from "./SearchField"
import { normalize } from "./search"
import { openDialog } from "./dialog"
import { ChoiceEditor, Components, RecipeEditor, Routing } from "./MenuComposition"
import { useState, type FormEvent } from "react"
import { publishProduct } from "./api"
import type { Menu, MenuItem, Portion, Option } from "./catalog"
import type { OrderSource, Station } from "./domain"
import { available, minimumCharge } from "./recipes"
import { stationNames } from "./ticketLabels"
import "./MenuManager.css"

const money = (amount: number) => amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
const availability = { active: "Disponível", soldOut: "Esgotado", archived: "Arquivado" }
const channels: Record<OrderSource, string> = {
  Counter: "Balcão", Kiosk: "Totem", iFood: "iFood", WhatsApp: "WhatsApp", Phone: "Telefone",
}
const blank = (): MenuItem => ({
  id: "", name: "", category: "", station: "Grill", base: 0, minutes: null,
  prices: {}, availability: "active", parts: [{ name: "", amount: 1, unit: "un", station: "Grill" }], groups: [], extras: [], limit: 0, removable: [],
})


type Edit = { item: MenuItem; version: number }

function ProductEditor({ edit, menu, close, online }: {
  edit: Edit; menu: Menu; close: () => void; online: boolean
}) {
  const [item, setItem] = useState(edit.item)
  const [parts, setParts] = useState<(Portion & { removable?: boolean })[]>(() =>
    item.parts.map(p => ({ ...p, removable: item.removable.includes(p.name) })))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const stale = menu.version !== edit.version
  const categories = [...new Set(menu.items.map(p => p.category))]
  const minimum = item.groups.reduce((sum, group) => sum + minimumCharge(group), 0)
  const patch = (changes: Partial<MenuItem>) => setItem({ ...item, ...changes })
  function move(station: Station) {
    const movePart = <T extends Portion>(p: T) => p.station === item.station ? { ...p, station } : p
    const moveOption = (o: Option) => ({ ...o, station: o.station === item.station ? station : o.station, parts: o.parts.map(movePart) })
    setParts(parts.map(movePart))
    patch({ station, routes: item.routes?.filter(s => s !== station),
      groups: item.groups.map(g => ({ ...g, options: g.options.map(moveOption) })),
      extras: item.extras.map(moveOption) })
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving || stale || !online) return
    setSaving(true)
    setError("")
    try {
      await publishProduct(edit.version, {
        ...item, id: item.id || undefined,
        parts, removable: parts.filter(p => p.removable).map(p => p.name),
      })
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível publicar.")
      setSaving(false)
    }
  }

  return <dialog className="product-editor" ref={openDialog} aria-labelledby="editor-title" onCancel={event => {
    if (saving) event.preventDefault()
    else close()
  }}>
    <form onSubmit={save} onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
    }}>
      <div className="modal-heading">
        <h2 id="editor-title">{item.id ? "Editar produto" : item.components ? "Novo combo" : "Novo produto"}</h2>
        <button className="modal-close" type="button" aria-label="Fechar" disabled={saving} onClick={close}>×</button>
      </div>
      <div className="editor-body">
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
            <input type="number" inputMode="decimal" min="0" max="99999" step="0.01" required defaultValue={item.base} onChange={event => patch({ base: Number(event.target.value) })} />
          </label>
          <label className="field-label">Preparo (min)
            <input type="number" inputMode="numeric" min="0" max="1440" placeholder="Não definido" defaultValue={item.minutes ?? ""} onChange={event => patch({ minutes: event.target.value ? Number(event.target.value) : null })} />
          </label>
        </div>
        <Routing item={item} patch={patch} move={move} />
        <Components item={item} items={menu.items} patch={patch} />
        <details>
          <summary>Preços por canal</summary>
          <small>Em branco usa o preço base. Os valores das opções são somados à base.</small>
          {Object.entries(channels).map(([source, label]) => <label className="price-row" key={source}>{label}
            <input type="number" inputMode="decimal" min="0" max="99999" step="0.01" placeholder={money(item.base)}
              defaultValue={item.prices[source as OrderSource] ?? ""} onChange={event => patch({ prices: {
                ...item.prices, [source]: event.target.value ? Number(event.target.value) : undefined,
              } })} />
          </label>)}
        </details>
        <details open={!item.id && !item.components}>
          <summary>Receita base · {parts.length}</summary>
          <RecipeEditor station={item.station} parts={parts} update={setParts} removals />
        </details>
        <ChoiceEditor item={item} patch={patch} />
      </div>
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
      <button type="button" disabled={!online} onClick={() => setEdit({
        item: { ...blank(), category: "Combos", station: "Packing", parts: [], components: [] }, version: menu.version,
      })}>Novo combo</button>
      <button className="primary" disabled={!online} onClick={() => setEdit({ item: blank(), version: menu.version })}>Novo produto</button>
    </div>
    <div className="menu-search">
      <SearchField label="Buscar produto" value={search} update={setSearch} />
      <select value={category} aria-label="Filtrar categoria" onChange={event => setCategory(event.target.value)}>
        <option value="">Todas as categorias</option>
        {categories.map(name => <option key={name}>{name}</option>)}
      </select>
    </div>
    <p className="summary" role="status">{results.length} de {menu.items.length} produtos · Versão {menu.version}</p>
    {results.map(item => <button className="product-row" type="button" key={item.id} disabled={!online}
      onClick={() => setEdit({ item, version: menu.version })}>
      <span>{item.name}<small>{item.category} · {stationNames[item.station]}{item.minutes !== null && " · " + item.minutes + " min"}</small></span>
      <span className={item.availability === "active" ? "online" : "late"}>{item.stockOut && item.availability === "active" ? "Sem estoque" : item.availability === "active" && !available(item, menu.items) ? "Falta componente" : availability[item.availability]}</span>
      <span>{money(item.base + item.groups.reduce((sum,g) => sum + minimumCharge(g), 0))}</span>
      <span>Editar</span>
    </button>)}
    {edit && <ProductEditor menu={menu} edit={edit} online={online} close={() => setEdit(null)} />}
  </main>
}
