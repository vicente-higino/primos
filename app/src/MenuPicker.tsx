import { normalize } from "./search"
import SearchField from "./SearchField"
import { useState, type ReactNode } from "react"
import type { MenuItem, Product } from "./catalog"
import { componentChoices, minimumCharge, extraCount, usesHalves, prepare, previewLine, productFor, type Draft } from "./recipes"
import { lineLimit, replaceLine, restoreLine, type RemovedLine } from "./cart"
import "./OrderEntry.css"
import { stationNames } from "./ticketLabels"

const money = (price: number) => price.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
const description = (item: Product) => item.parts.map(p =>
  (p.amount > 1 && p.unit === "un" ? p.amount + "× " : "") + p.name).join(", ")

export function Options({ line, update, menuItems, child = false, hideNotes = false }: { hideNotes?: boolean; menuItems: MenuItem[]; line: Draft; update: (line: Draft) => void; child?: boolean }) {
  const item = productFor(menuItems, line.productId)
  const { extraTotal } = previewLine(line, menuItems)
  const pizza = usesHalves(item)
  const removedCount = item.removable.filter(name => line.changes["-" + name]).length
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
              <input type="checkbox" checked={checked} disabled={!checked && (count >= max || option.stockOut)}
                onChange={event => choose(key, event.target.checked ? "1" : "")} />
              {option.label}{option.stockOut && " · esgotado"} {option.price > 0 && <small>{included > 0 ? "" : "+"}{money(option.price)}</small>}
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
            {group.options.map(option => <option key={option.label} value={option.label} disabled={option.stockOut}>
              {option.label}{option.stockOut && " · esgotado"}{child && option.price === included ? " · incluso" : option.price ? " · " + (child || item.base || group.label === "Refrigerante" ? "+" : "") + money(option.price - included) : ""}
            </option>)}
          </select>
        </label>
        {pizza && selected && group.label !== "Refrigerante" &&
          <small>{selected.parts.map(part => part.name.split(" · ")[0]).join(", ")}</small>}
      </div>
    })}
    {item.removable.length > 0 && <details>
      <summary>Retirar ingredientes <span className="removal-count">{removedCount}/{item.removable.length}</span></summary>
      <div className="remove-grid">{item.removable.map(name => {
        const key = "-" + name
        return <button type="button" key={name} aria-pressed={!!line.changes[key]}
          onClick={() => choose(key, line.changes[key] ? "" : "remove")}>
          {name}
        </button>
      })}</div>
    </details>}
    {item.extras.length > 0 && <details>
      <summary>Adicionais · {extraTotal}/{item.limit}{pizza && " · por metade"}</summary>
      {item.extras.map(extra => {
        const key = "+" + extra.label
        const value = line.changes[key] ?? ""
        const available = item.limit - extraTotal + (value ? extraCount(item, value) : 0)
        if (!pizza) {
          const count = Number(value)
          return <div className="extra-row" key={key}>
            <span>{extra.label}{extra.stockOut && " · esgotado"}<small>+{money(extra.price)} cada</small></span>
            <div className="quantity-control">
              <button type="button" disabled={!count} aria-label={"Diminuir " + extra.label}
                onClick={() => choose(key, count > 1 ? String(count - 1) : "")}>−</button>
              <span>{count}</span>
              <button type="button" disabled={extra.stockOut || count >= available} aria-label={"Acrescentar " + extra.label}
                onClick={() => choose(key, String(count + 1))}>+</button>
            </div>
          </div>
        }
        return <label key={key}>{extra.label}
          <select value={value} onChange={event => choose(key, event.target.value)}>
            <option value="">Nenhum</option>
            {["1ª metade", "2ª metade", "inteira"].map(choice => {
              const count = extraCount(item, choice)
              return <option key={choice} value={choice} disabled={extra.stockOut || count > available}>
                {choice} +{money(count * extra.price)}
              </option>
            })}
          </select>
        </label>
      })}
    </details>}
    {!child && !hideNotes && <label>Observação para a cozinha<input placeholder="Observação para a cozinha" aria-label={"Observação · " + line.name} maxLength={140}
      value={line.notes ?? ""} onChange={event => update({ ...line, notes: event.target.value })} /></label>}
  </div>
}

type Page = "menu" | "cart" | "details"

export function MenuPicker({ title, submitLabel, lines, update, newId, menuItems, kiosk, startDetails, children, close, summary, detailsOnly, total, issue, fee, saving, blocked, notice }: {
  menuItems: MenuItem[]
  lines: Draft[]
  update: (lines: Draft[]) => void
  newId: () => string
  kiosk?: boolean
  startDetails?: boolean
  children: ReactNode
  close: () => void
  title?: string
  submitLabel?: string
  summary: string
  detailsOnly?: boolean
  total: number
  issue: string
  fee: number | null
  saving: boolean
  blocked: boolean
  notice: ReactNode
}) {
  const [page, setPage] = useState<Page>(lines.length ? "cart" : startDetails ? "details" : "menu")
  const [removed, setRemoved] = useState<RemovedLine>()
  const count = lines.reduce((sum, line) => sum + line.quantity, 0)
  const missingLine = lines.find(line => previewLine(line, menuItems).missing.length)
  const categories = [...new Set(menuItems.map(item => item.category))]
  const [category, setCategory] = useState(categories[0])
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState("")
  const query = normalize(search.trim())
  const products = menuItems.filter(item => query ? normalize(item.name + " " + item.category).includes(query) : item.category === (categories.includes(category) ? category : categories[0]))

  function edit(id: string) {
    setPage("cart")
    setEditing(id)
    requestAnimationFrame(() => {
      const row = document.getElementById(id)
      row?.querySelector("button")?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: "start" })
    })
  }

  function replace(line: Draft) {
    const result = replaceLine(lines, line)
    if (result.removed) setRemoved(result.removed)
    update(result.lines)
  }
  function add(item: MenuItem) {
    const id = newId()
    update([...lines, { id, productId: item.id, name: item.name, quantity: 1, changes: {} }])
    edit(id)
  }

  function restore() {
    if (!removed) return
    update(restoreLine(lines, removed))
    setRemoved(undefined)
    edit(removed.line.id)
  }

  return <>
    <header className="entry-heading">
      <h2 id="new-title">{kiosk ? "Seu pedido" : title ?? "Novo pedido"}</h2>
      <button type="button" className="show-menu" aria-pressed={page === "menu"} onClick={() => setPage("menu")}>Cardápio</button>
      <button type="button" aria-pressed={page === "details"} onClick={() => setPage("details")}>{kiosk ? "Local" : "Dados"}</button>
      <button type="button" aria-pressed={page === "cart"} onClick={() => setPage("cart")}>Pedido ({count})</button>
      <button type="button" className="modal-close" aria-label={kiosk ? "Cancelar pedido" : "Fechar"} disabled={saving} onClick={close}>{kiosk ? "Cancelar" : "×"}</button>
    </header>
    <div className="entry-body" data-page={page} inert={saving}>
      <section className="entry-catalog" aria-label="Cardápio">
        <div className="catalog-tools">
          <SearchField label="Buscar produto" placeholder="Buscar no cardápio" value={search} update={setSearch} />
        </div>
        {!query && <div className="categories">{categories.map(name =>
          <button type="button" key={name} aria-pressed={name === (categories.includes(category) ? category : categories[0])}
            onClick={() => setCategory(name)}>{name}</button>)}</div>}
        {!products.length && <p role="status">Nenhum produto encontrado.</p>}
        {lines.length >= lineLimit && <p role="status">Limite de {lineLimit} itens diferentes por pedido.</p>}
        <div className="product-grid">{products.map(item => {
          const { price, stations } = prepare(item, {}, true, menuItems)
          return <button type="button" key={item.id} aria-label={"Adicionar " + item.name} disabled={lines.length >= lineLimit} onClick={() => add(item)}>
            <strong>{item.name}</strong>
            <small>{!kiosk && stations.filter(s => s !== "Packing" || stations.length === 1).map(s => stationNames[s]).join(" + ")}</small>
            <span>{item.groups.some(group => group.options.some(o => o.price !== group.options[0].price)) && "A partir de "}
              {money(price)}</span>
            <small>{lines.some(line => line.productId === item.id) ? "+ Outra versão" : "+ Adicionar"}</small>
          </button>
        })}</div>
      </section>
      <section className="entry-details" aria-label="Dados do pedido">
        {children}
        {issue && <p className="late">{issue}</p>}
      </section>
      <section className="entry-cart" aria-label="Itens do pedido">
        <button type="button" className="customer-summary" onClick={() => setPage("details")}>{summary} <small>{kiosk ? "Alterar" : "Editar dados"}</small></button>
        {!lines.length && <p>Escolha um produto no cardápio para começar.</p>}
        {lines.map(line => {
          const { price, parts, missing } = previewLine(line, menuItems)
          const open = editing === line.id
          const instructions = [...new Set(parts.map(p => p.instruction).filter(Boolean))].join(" · ")
          return <section className="draft-line" key={line.id} id={line.id}>
            <div className="menu-picker-item">
              <button className="edit-line" type="button" aria-expanded={open} onClick={() => setEditing(open ? "" : line.id)}>
                {line.name}<small>{missing.length ? "A partir de " : ""}{money(price * line.quantity)} · {open ? "Recolher" : "Personalizar"}</small>
              </button>
              <div className="quantity-control">
                <button type="button" aria-label={"Remover " + line.name} onClick={() => replace({ ...line, quantity: line.quantity - 1 })}>−</button>
                <span>{line.quantity}</span>
                <button type="button" disabled={line.quantity >= 1000} aria-label={"Aumentar " + line.name} onClick={() => replace({ ...line, quantity: line.quantity + 1 })}>＋</button>
              </div>
            </div>
            {!open && instructions && <p className="note">{instructions}</p>}
            {!open && line.notes && <p>{line.notes}</p>}
            {missing.length > 0 && <button className="late edit-line" type="button" onClick={() => edit(line.id)}>Escolha: {missing.join(", ")}</button>}
            {open && <Options menuItems={menuItems} line={line} update={replace} />}
          </section>
        })}
        <button className="show-menu" type="button" onClick={() => setPage("menu")}>+ Mais itens</button>
      </section>
    </div>
    <div className="entry-bottom">
      {notice}
      {removed && <div className="undo-line" role="status">
        <span>{removed.line.name} removido</span>
        <button type="button" disabled={saving || lines.length >= lineLimit} onClick={restore}>Desfazer</button>
      </div>}
      <div className="entry-checkout">
        {kiosk && <span className="pay-hint">Pague no caixa</span>}
        <div className="modal-total" aria-live="polite">
          <small>{missingLine ? "A partir de" : "Total"}{fee !== null && " · inclui " + money(fee) + " de entrega"}</small>
          <strong>{money(total)}</strong>
        </div>
        {page === "details" && detailsOnly ? <button key="review-details" type="submit" className="primary" disabled={blocked || saving || !!issue}>{submitLabel}</button>
          : page === "details" || (page === "menu" && lines.length > 0) ?
          <button type="button" className="primary" onClick={() => setPage(lines.length ? "cart" : "menu")}>{lines.length ? "Ver pedido" : "Escolher itens"}</button>
          : missingLine ? <button type="button" onClick={() => edit(missingLine.id)}>Completar item</button>
          : issue && lines.length ? <button type="button" onClick={() => setPage("details")}>{detailsOnly !== undefined ? "Revisar dados" : "Revisar entrega"}</button>
          : <button key="submit" type="submit" className="primary" disabled={blocked || saving || !lines.length}>
            {saving ? "Salvando…" : kiosk ? "Confirmar pedido" : submitLabel ?? "Adicionar à fila"}
          </button>}
      </div>
    </div>
  </>
}
