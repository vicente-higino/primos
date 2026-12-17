import { useState } from "react"
import type { MenuItem, Product } from "./catalog"
import { componentChoices, minimumCharge, extraCount, usesHalves, prepare, previewLine, productFor, type Draft } from "./recipes"
import { stationNames } from "./ticketLabels"

const money = (price: number) => price.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
const description = (item: Product) => item.parts.map(p =>
  (p.amount > 1 && p.unit === "un" ? p.amount + "× " : "") + p.name).join(", ")

function Options({ line, update, menuItems, child = false }: { menuItems: MenuItem[]; line: Draft; update: (line: Draft) => void; child?: boolean }) {
  const item = productFor(menuItems, line.productId)
  const { extraTotal } = previewLine(line, menuItems)
  const pizza = usesHalves(item)
  function choose(key: string, value: string) {
    const changes = { ...line.changes }
    if (value) changes[key] = value
    else delete changes[key]
    update({ ...line, changes })
  }

  return <div className="customize">
    {item.parts.length > 0 && <small>{description(item)}</small>}
    {item.components?.map(component => {
      const product = productFor(menuItems, component.productId)
      const prefix = "@" + product.id + ":"
      const childLine = { ...line, name: product.name, productId: product.id, changes: componentChoices(line.changes, product.id) }
      return <fieldset key={product.id} className="component-choices">
        <legend>{component.quantity}× {product.name}</legend>
        <small>Escolhas por unidade · +{money((prepare({ ...product, base: 0 }, childLine.changes, true).price - product.groups.reduce((sum, group) => sum + minimumCharge(group), 0)) * component.quantity)} no combo</small>
        <Options child line={childLine} menuItems={menuItems} update={edited => {
          const changes = Object.fromEntries(Object.entries(line.changes).filter(([key]) => !key.startsWith(prefix)))
          for (const [key, value] of Object.entries(edited.changes)) changes[prefix + key] = value
          update({ ...line, changes })
        }} />
      </fieldset>
    })}
    {item.groups.map(group => {
      const min = group.min ?? 1
      const max = group.max ?? 1
      const included = child ? minimumCharge(group) : 0
      if (max > 1) {
        const count = group.options.filter(option => line.changes["#" + option.id]).length
        return <fieldset key={group.label} className="multiple">
          <legend>{group.label} · {count}/{max} {min > 0 ? "(mín. " + min + ")" : "(opcional)"}</legend>
          {included > 0 && <small>Inclui {money(included)} por unidade neste grupo. Só o excedente é cobrado.</small>}
          {group.options.map(option => {
            const key = "#" + option.id
            const checked = line.changes[key] === "1"
            return <label key={key}>
              <input type="checkbox" checked={checked} disabled={!checked && count >= max}
                onChange={event => choose(key, event.target.checked ? "1" : "")} />
              {option.label} {option.price > 0 && <small>{included > 0 ? "" : "+"}{money(option.price)}</small>}
            </label>
          })}
        </fieldset>
      }
      const fixed = min === 1 && group.options.length === 1
      const value = fixed ? group.options[0].label : line.changes[group.label] ?? group.defaultLabel ?? ""
      const selected = group.options.find(option => option.label === value)
      return <div key={group.label}>
        <label>{group.label}
          <select required={min > 0} disabled={fixed} value={value} onChange={event => choose(group.label, event.target.value)}>
            <option value="">{min === 0 ? "Nenhuma" : "Escolha uma opção"}</option>
            {group.options.map(option => <option key={option.label} value={option.label}>
              {option.label}{child && option.price === included ? " · incluso" : option.price ? " · " + (child || item.base || group.label === "Refrigerante" ? "+" : "") + money(option.price - included) : ""}
            </option>)}
          </select>
        </label>
        {pizza && selected && group.label !== "Refrigerante" &&
          <small>{selected.parts.map(part => part.name.split(" · ")[0]).join(", ")}</small>}
      </div>
    })}
    {item.removable.length > 0 && <details>
      <summary>Retirar ingredientes</summary>
      <div className="remove-grid">{item.removable.map(name => {
        const key = "-" + name
        return <button type="button" key={name} aria-pressed={!!line.changes[key]}
          onClick={() => choose(key, line.changes[key] ? "" : "remove")}>
          {line.changes[key] ? "Sem " + name.toLowerCase() : name}
        </button>
      })}</div>
    </details>}
    {item.extras.length > 0 && <details>
      <summary>Adicionais · {extraTotal}/{item.limit}{pizza && " · por metade"}</summary>
      {item.extras.map(extra => {
        const key = "+" + extra.label
        const value = line.changes[key] ?? ""
        const available = item.limit - extraTotal + (value ? extraCount(item, value) : 0)
        const options = pizza ? ["1ª metade", "2ª metade", "inteira"]
          : Array.from({ length: item.limit }, (_, i) => String(i + 1))
        return <label key={key}>{extra.label}
          <select value={value} onChange={event => choose(key, event.target.value)}>
            <option value="">Nenhum</option>
            {options.map(choice => {
              const count = extraCount(item, choice)
              return <option key={choice} value={choice} disabled={count > available}>
                {pizza ? choice : count + "×"} +{money(count * extra.price)}
              </option>
            })}
          </select>
        </label>
      })}
    </details>}
    {!child && <input placeholder="Observação para a cozinha" aria-label={"Observação · " + line.name} maxLength={140}
      value={line.notes ?? ""} onChange={event => update({ ...line, notes: event.target.value })} />}
  </div>
}

export function MenuPicker({ lines, update, newId, menuItems }: {
  menuItems: MenuItem[]
  lines: Draft[]
  update: (lines: Draft[]) => void
  newId: () => string
}) {
  const categories = [...new Set(menuItems.map(item => item.category))]
  const [category, setCategory] = useState(categories[0])
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState("")
  const query = normalize(search.trim())
  const products = menuItems.filter(item => query ? normalize(item.name + " " + item.category).includes(query) : item.category === (categories.includes(category) ? category : categories[0]))

  function replace(line: Draft) {
    update(lines.map(current => current.id === line.id ? line : current).filter(current => current.quantity > 0))
  }
  function add(item: MenuItem) {
    const id = newId()
    update([...lines, { id, productId: item.id, name: item.name, quantity: 1, changes: {} }])
    setEditing(id)
    setSearch("")
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "nearest" }))
  }

  return <div className="menu-picker">
    {lines.map(line => {
      const { price, parts, missing } = previewLine(line, menuItems)
      const open = editing === line.id
      const instructions = [...new Set(parts.map(p => p.instruction).filter(Boolean))].join(" · ")
      return <section className="draft-line" key={line.id} id={line.id}>
        <div className="menu-picker-item">
          <button className="edit-line" type="button" aria-expanded={open} onClick={() => setEditing(open ? "" : line.id)}>
            {line.name}<small>{missing.length ? "A partir de " : ""}{money(price)} · {open ? "Recolher" : "Personalizar"}</small>
          </button>
          <div className="quantity-control">
            <button type="button" aria-label={"Remover " + line.name} onClick={() => replace({ ...line, quantity: line.quantity - 1 })}>−</button>
            <span>{line.quantity}</span>
            <button type="button" disabled={line.quantity >= 1000} aria-label={"Aumentar " + line.name} onClick={() => replace({ ...line, quantity: line.quantity + 1 })}>＋</button>
          </div>
        </div>
        {instructions && <p className="note">{instructions}</p>}
        {!open && line.notes && <p>{line.notes}</p>}
        {missing.length > 0 && <button className="late edit-line" type="button" onClick={() => setEditing(line.id)}>Escolha: {missing.join(", ")}</button>}
        {open && <Options menuItems={menuItems} line={line} update={replace} />}
      </section>
    })}
    <div className="catalog-tools">
      <input type="search" aria-label="Buscar produto" value={search} placeholder="Buscar no cardápio"
        onKeyDown={event => { if (event.key === "Enter") event.preventDefault() }}
        onChange={event => setSearch(event.target.value)} />
      {!query && <div className="categories">{categories.map(name =>
        <button type="button" key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}</div>}
    </div>
    {!products.length && <p role="status">Nenhum produto encontrado.</p>}
    {products.map(item => {
      const { price, stations: routes } = prepare(item, {}, true, menuItems)
      return <div className="menu-picker-item" key={item.name}>
        <div className="menu-item-info"><strong>{item.name}</strong>
          <small>{item.groups.some(group => group.options.some(o => o.price !== group.options[0].price)) ? "A partir de " : ""}
            {money(price)} · {routes.filter(s => s !== "Packing" || routes.length === 1).map(s => stationNames[s]).join(" + ")}</small>
        </div>
        <button type="button" aria-label={"Adicionar " + item.name} disabled={lines.length >= 100} onClick={() => add(item)}>
          {lines.some(line => line.name === item.name) ? "+ Outra versão" : "Adicionar"}
        </button>
      </div>
    })}
  </div>
}
