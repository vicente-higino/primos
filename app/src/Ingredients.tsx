import { demand, menuItems, partsFor, prepare, type Draft } from "./recipes"
import type { OrderLine, RestaurantOrder, Station } from "./domain"
import { menuLabel, stationNames } from "./ticketLabels"

const money = (price: number) => price.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
const labels = { remove: "Sem", extra: "Extra de", add: "Com" }

export function Modifiers({ line, station }: { line: OrderLine; station?: Station }) {
  const patties = station === "Grill" ? partsFor(line).find(part => part.name === "Hambúrguer") : undefined
  const count = (patties?.amount ?? 0) * line.quantity
  return <>
    {count > 0 && <small className="patty-count">{count} {count === 1 ? "hambúrguer" : "hambúrgueres"} no total</small>}
    {line.parts?.map(part => part.change && (!station || station === "Packing" || part.station === station)
    ? <strong key={part.name} className="note">{labels[part.change]} {part.name.toLowerCase()}</strong>
    : null)}
  </>
}

export function Demand({ orders, station }: { orders: RestaurantOrder[]; station?: Station }) {
  const totals = demand(orders, station)
  const patties = totals.find(([name]) => name === "Hambúrguer (un)")?.[1]
  const estimated = orders.some(order => order.lines.some(line => !line.parts))
  if (!totals.length) return null
  return <details className="demand">
    <summary>Ingredientes da fila {patties && <b>{patties} {patties === 1 ? "hambúrguer" : "hambúrgueres"}</b>}</summary>
    <dl>{totals.map(([name, amount]) => <div key={name}><dt>{name}</dt><dd>{amount}</dd></div>)}</dl>
    <small>Quantidades da fila atual. Sem baixa no estoque.{estimated && " Itens antigos usam estimativas do cardápio."}</small>
  </details>
}

export function MenuPicker({ lines, update, newId }: {
  lines: Draft[]
  update: (lines: Draft[]) => void
  newId: () => string
}) {
  function replace(line: Draft) {
    update(lines.map(current => current.id === line.id ? line : current).filter(current => current.quantity > 0))
  }

  return <div className="menu-picker">{menuItems.map(item => {
    const variants = lines.filter(line => line.name === item.name)
    const choices = item.ingredients.filter(i => i.extraPrice !== undefined)
    const add = () => update([...lines, { id: newId(), name: item.name, quantity: 1, changes: {} }])
    return <div key={item.name}>
      {(variants.length ? variants : [undefined]).map((line, index) => {
        const price = prepare(item, line?.changes).price
        const name = menuLabel(item.name) + (variants.length > 1 ? ` · ${index + 1}` : "")
        return <div key={line?.id ?? item.name}>
          <div className="menu-picker-item">
            <div className="menu-item-info"><strong>{name}</strong>
              <small>{money(price)} · {item.stations.filter(s => s !== "Packing").map(s => stationNames[s]).join(" + ")}</small>
            </div>
            <div className="quantity-control">
              <button type="button" disabled={!line} aria-label={`Remover ${name}`}
                onClick={() => line && replace({ ...line, quantity: line.quantity - 1 })}>−</button>
              <span>{line?.quantity ?? 0}</span>
              <button type="button" aria-label={`Adicionar ${name}`}
                onClick={() => line ? replace({ ...line, quantity: line.quantity + 1 }) : add()}>＋</button>
            </div>
          </div>
          {line && choices.length > 0 && <details className="customize">
            <summary>Personalizar · {line.quantity}× {name}</summary>
            {[false, true].map(optional => {
              const group = choices.filter(i => Boolean(i.optional) === optional)
              if (!group.length) return null
              return <fieldset key={String(optional)}><legend>{optional ? "Adicionais" : "Ingredientes da receita"}</legend>
              {group.map(i => <label key={i.name}>{i.name}
              <select value={line.changes[i.name] ?? ""} onChange={event => {
                const changes = { ...line.changes }
                const value = event.target.value
                if (value === "add" || value === "remove" || value === "extra") changes[i.name] = value
                else delete changes[i.name]
                replace({ ...line, changes })
              }}>
                <option value="">{i.optional ? "Sem" : `Normal · ${i.amount} ${i.unit}`}</option>
                {!i.optional && <option value="remove">Retirar</option>}
                <option value={i.optional ? "add" : "extra"}>{i.optional ? "Adicionar" : "Dobrar"}{i.extraPrice ? " +" + money(i.extraPrice) : ""}</option>
              </select>
              </label>)}
              </fieldset>
            })}
          </details>}
          {line && <Modifiers line={{ ...line, stations: item.stations, parts: prepare(item, line.changes).parts }} />}
        </div>
      })}
      {variants.length > 0 && choices.length > 0 && <button type="button" className="variant" onClick={add}>+ Outra versão de {menuLabel(item.name)}</button>}
    </div>
  })}</div>
}
