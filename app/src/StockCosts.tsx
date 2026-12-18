import { useState } from "react"
import type { Menu, MenuItem } from "./catalog"
import { Options } from "./MenuPicker"
import { estimateCost, ingredientKey, standardChoices, type StockItem } from "./stock"
import { money } from "./ticketLabels"
import { previewLine } from "./recipes"
import Typography from "@mui/material/Typography"
import { SelectField } from "./ui"
import { metrics } from "./styles"

export default function StockCosts({menu,stock}:{menu:Menu;stock:StockItem[]}) {
  const items = menu.items.filter(i=>i.availability!=="archived" && (i.components ?? []).every(c =>
    menu.items.some(p=>p.id===c.productId && p.availability==="active")))
  const [product,setProduct] = useState("")
  const item = items.find(i=>i.id===product) ?? items[0]
  return <section className="grid grid-cols-[minmax(0,1fr)] gap-[18px]">
    <SelectField label="Produto" value={item?.id ?? ""} onChange={e=>setProduct(e.target.value as string)}>
      {items.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
    </SelectField>
    <p>Margem estimada sobre o preço base com as opções escolhidas. Só inclui o custo dos ingredientes.</p>
    {item ? <Cost key={item.id+":"+menu.version} item={item} items={menu.items} stock={stock}/> : <p>Sem produtos disponíveis.</p>}
  </section>
}

function Cost({item,items,stock}:{item:MenuItem;items:MenuItem[];stock:StockItem[]}) {
  const [choices,setChoices] = useState(()=>standardChoices(item,items))
  const line = {id:item.id,productId:item.id,name:item.name,quantity:1,changes:choices}
  const missing = previewLine(line,items).missing
  const estimate = missing.length ? null : estimateCost(item,items,stock,choices)
  return <div className="grid grid-cols-2 items-start gap-[18px] max-[650px]:grid-cols-1 max-[650px]:gap-3 [&>div]:bg-white [&>div]:p-4 [&>div]:[overflow-wrap:anywhere]">
    <div>
      {estimate ? <>
        <div className={`${metrics} mb-4`}>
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
          return <div key={i} className="flex flex-wrap items-center justify-between gap-2.5 border-0 border-b border-solid border-rule py-3">
            <span>{p.name} · {p.amount.toLocaleString("pt-BR")} {p.unit}</span>
            {entry ? <b>{money(entry.unitCost*p.amount)}</b> : <span className="text-danger">Sem custo</span>}
          </div>
        })}
      </> : <p>Complete as opções para calcular o custo.</p>}
    </div>
    <div className="max-[650px]:row-start-1">
      <Typography variant="h2">Personalização</Typography>
      <Options menuItems={items} line={line} hideNotes update={l=>setChoices(l.changes)} />
    </div>
  </div>
}
