import { useState } from "react"
import type { Menu, MenuItem } from "./catalog"
import { Options } from "./MenuPicker"
import { estimateCost, ingredientKey, standardChoices, type StockItem } from "./stock"
import { money } from "./ticketLabels"
import { previewLine } from "./recipes"

export default function StockCosts({menu,stock}:{menu:Menu;stock:StockItem[]}) {
  const items = menu.items.filter(i=>i.availability!=="archived" && (i.components ?? []).every(c =>
    menu.items.some(p=>p.id===c.productId && p.availability==="active")))
  const [product,setProduct] = useState("")
  const item = items.find(i=>i.id===product) ?? items[0]
  return <section className="stock-costs">
    <label className="field-label">Produto<select value={item?.id ?? ""} onChange={e=>setProduct(e.target.value)}>
      {items.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
    </select></label>
    <p>Margem estimada sobre o preço base com as opções escolhidas. Só inclui o custo dos ingredientes.</p>
    {item ? <Cost key={item.id+":"+menu.version} item={item} items={menu.items} stock={stock}/> : <p>Sem produtos disponíveis.</p>}
  </section>
}

function Cost({item,items,stock}:{item:MenuItem;items:MenuItem[];stock:StockItem[]}) {
  const [choices,setChoices] = useState(()=>standardChoices(item,items))
  const line = {id:item.id,productId:item.id,name:item.name,quantity:1,changes:choices}
  const missing = previewLine(line,items).missing
  const estimate = missing.length ? null : estimateCost(item,items,stock,choices)
  return <div className="stock-cost-layout">
    <div>
      {estimate ? <>
        <div className="stock-metrics">
          <span>Preço<strong>{money(estimate.price)}</strong></span>
          <span>Custo{estimate.missing.length ? " parcial" : ""}<strong>{money(estimate.cost)}</strong></span>
          {!estimate.missing.length && <>
            <span>Resultado<strong>{money(estimate.profit)}</strong></span>
            <span>Margem<strong>{estimate.margin === null ? "—" : estimate.margin.toFixed(1).replace(".",",")+"%"}</strong></span>
          </>}
        </div>
        {!!estimate.missing.length && <p role="status">Cadastre os ingredientes sem custo para calcular a margem.</p>}
        {estimate.parts.filter(p=>p.amount).map((p,i)=>{
          const entry=stock.find(s=>s.key===ingredientKey(p.name,p.unit))
          return <div key={i} className="cost-row">
            <span>{p.name} · {p.amount.toLocaleString("pt-BR")} {p.unit}</span>
            {entry ? <b>{money(entry.unitCost*p.amount)}</b> : <span className="late">Sem custo</span>}
          </div>
        })}
      </> : <p>Complete as opções para calcular o custo.</p>}
    </div>
    <div className="stock-customization">
      <h2>Personalização</h2>
      <Options menuItems={items} line={line} hideNotes update={l=>setChoices(l.changes)} />
    </div>
  </div>
}
