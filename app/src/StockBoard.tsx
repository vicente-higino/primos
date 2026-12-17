import { useEffect, useState } from "react"
import { request } from "./api"
import type { Menu } from "./catalog"
import { availableQuantity, ingredientKey, movementLabels, recipeList, type Inventory } from "./stock"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { money } from "./ticketLabels"
import StockDialog, { type Operation } from "./StockDialog"
import StockCosts from "./StockCosts"
import "./Stock.css"

const tabs = ["Saldos","Compras","Fornecedores","Movimentos","Custos"] as const
type Tab = typeof tabs[number]
const qty = (n:number) => n.toLocaleString("pt-BR",{maximumFractionDigits:3})
const date = (value:string) => new Date(value).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"})
const signed = (n:number) => (n > 0 ? "+" : "") + qty(n)

export default function StockBoard({menu,online}:{menu:Menu; online:boolean}) {
  const [tab,setTab] = useState<Tab>("Saldos")
  const [data,setData] = useState<Inventory>()
  const [loadedUrl,setLoadedUrl] = useState("")
  const [active,setActive] = useState<{operation:Operation; snapshot:Inventory}>()
  const [query,setQuery] = useState("")
  const [kind,setKind] = useState("")
  const [filter,setFilter] = useState("")
  const [before,setBefore] = useState<number[]>([])
  const [low,setLow] = useState(false)
  const [closed,setClosed] = useState(false)
  const [retry,setRetry] = useState(0)
  const [error,setError] = useState("")
  const [notice,setNotice] = useState("")
  const params = new URLSearchParams()
  if (tab === "Movimentos") {
    if (kind) params.set("kind",kind)
    if (filter) params.set("item",filter)
    if (before.length) params.set("before",String(before.at(-1)))
  }
  const url = "/api/inventory?"+params.toString()
  useEffect(()=>{
    if (!online) return
    const controller=new AbortController()
    void request<Inventory>(url,{signal:controller.signal}).then(result=>{
      if (!controller.signal.aborted) { setData(result); setLoadedUrl(url); setError("") }
    }).catch(e=>{ if (!controller.signal.aborted) setError(e.message) })
    return ()=>controller.abort()
  },[online,menu.stockVersion,url,retry])
  if (error) return <div className="alert">{error}<button onClick={()=>setRetry(retry+1)}>Tentar novamente</button></div>
  if (!data) return <p role="status">{online?"Carregando estoque…":"Aguarde a conexão."}</p>
  const {items,suppliers,purchases,movements} = data
  const stale = !online || (menu.stockVersion ?? 0) > data.version
  function open(operation:Operation) {
    if (data && !stale) {setActive({operation,snapshot:data}); setNotice("")}
  }
  function go(next:Tab) {
    setTab(next); setQuery(""); setNotice(""); setBefore([]); setFilter(""); setKind("")
  }
  const search = normalize(query)
  const below = items.filter(i=>availableQuantity(i)<=i.minimum)
  const list = (low ? below : items).filter(i=>normalize(i.name).includes(search))
  const vendors = suppliers.filter(s=>normalize(s.name+" "+s.contact).includes(search))
  const purchasing = purchases.filter(p=>p.closed===closed)
  const options = recipeList(menu.items).filter(p=>!items.some(i=>i.key===ingredientKey(p.name,p.unit)))
  const canBuy = !!items.length && suppliers.some(s=>s.active)
  return <section className="stock-board">
    <div className="heading"><h1>Estoque</h1>
      {tab==="Saldos" && <button className="primary" disabled={stale} onClick={()=>open({action:"opening"})}>Novo ingrediente</button>}
      {tab==="Compras" && <button className="primary" disabled={stale || !canBuy} onClick={()=>open({action:"purchase"})}>Nova compra</button>}
      {tab==="Fornecedores" && <button className="primary" disabled={stale} onClick={()=>open({action:"supplier"})}>Novo fornecedor</button>}
    </div>
    <div className="stations" role="group" aria-label="Estoque">
      {tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>go(t)}>{t}</button>)}
    </div>
    {notice && <p role="status" className="ready">{notice}</p>}
    {tab==="Saldos" && <>
      <div className="stock-filter">
        <SearchField label="Buscar ingrediente" value={query} update={setQuery}/>
        <button aria-pressed={low} onClick={()=>setLow(!low)}>Estoque baixo ({below.length})</button>
      </div>
      <p>{options.length ? options.length+" ingredientes de receitas sem controle. Cadastre para reservar automaticamente." : "Todos os ingredientes das receitas estão cadastrados."}</p>
      {!list.length && <p className="empty">{items.length?"Nenhum ingrediente neste filtro.":"Cadastre o saldo físico do primeiro ingrediente."}</p>}
      {list.map(item=>{
        const free = availableQuantity(item)
        return <article key={item.id} className="stock-row">
          <div><h2>{item.name}</h2>
            <p>R$ {item.unitCost.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:6})}/{item.unit} · Mín. {qty(item.minimum)}</p>
          </div>
          <div className="stock-metrics">
            <span>Físico<strong>{qty(item.onHand)}</strong></span>
            <span>Reservado<strong>{qty(item.reserved)}</strong></span>
            <span className={free<=item.minimum?"late":"ready"}>Livre<strong>{qty(free)} {item.unit}</strong></span>
          </div>
          <div className="stock-actions">
            <button disabled={stale} onClick={()=>open({action:"movement",item})}>Movimentar</button>
            <button disabled={stale} onClick={()=>open({action:"count",item})}>Contar</button>
            <details><summary>Mais</summary>
              <button disabled={stale} onClick={()=>open({action:"configure",item})}>Custo e mínimo</button>
              <button disabled={stale || !canBuy} onClick={()=>open({action:"purchase",item})}>Comprar</button>
              <button onClick={()=>{go("Movimentos");setFilter(String(item.id))}}>Ver histórico</button>
            </details>
          </div>
        </article>
      })}
    </>}
    {tab==="Fornecedores" && <>
      <SearchField label="Buscar fornecedor" value={query} update={setQuery}/>
      {!vendors.length && <p>Nenhum fornecedor encontrado.</p>}
      {vendors.map(s=><article key={s.id} className="stock-row">
        <h2>{s.name}{!s.active && " · Inativo"}</h2><p>{s.contact}</p>
        <button disabled={stale} onClick={()=>open({action:"supplier",supplier:s})}>Editar fornecedor</button>
      </article>)}
    </>}
    {tab==="Compras" && <>
      {!canBuy && <p>Cadastre um ingrediente e um fornecedor ativo para comprar.</p>}
      <div className="stations">
        <button aria-pressed={!closed} onClick={()=>setClosed(false)}>A receber</button>
        <button aria-pressed={closed} onClick={()=>setClosed(true)}>Encerradas</button>
      </div>
      {!purchasing.length && <p>Nenhuma compra nesta lista.</p>}
      {purchasing.map(p=>{
        const item=items.find(i=>i.id===p.ingredientId)
        return <article key={p.id} className="stock-row">
          <div><h2>#{p.id} · {item?.name}</h2><p>{suppliers.find(s=>s.id===p.supplierId)?.name} · {p.reference}</p>
            <small>{date(p.createdAt)} · {p.actor}</small></div>
          <div><strong>{qty(p.received)} de {qty(p.quantity)} {item?.unit} · {money(p.total)}</strong>
            <p>{p.received===p.quantity?"Recebida":p.closed?"Saldo cancelado":"Faltam "+qty(p.quantity-p.received)}</p></div>
          {!p.closed && <div className="stock-actions">
            <button className="primary" disabled={stale} onClick={()=>open({action:"receipt",purchase:p})}>Receber compra</button>
            <details><summary>Mais</summary><button className="caution" disabled={stale}
              onClick={()=>open({action:"closePurchase",purchase:p})}>Cancelar saldo</button></details>
          </div>}
        </article>
      })}
    </>}
    {tab==="Movimentos" && <>
      <div className="form-row">
        <label className="field-label">Ingrediente<select value={filter} onChange={e=>{setFilter(e.target.value);setBefore([])}}>
          <option value="">Todos</option>
          {items.map(i=><option key={i.id} value={i.id}>{i.name} · {i.unit}</option>)}
        </select></label>
        <label className="field-label">Movimentação<select value={kind} onChange={e=>{setKind(e.target.value);setBefore([])}}>
          <option value="">Todas</option>
          {Object.entries(movementLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
        </select></label>
      </div>
      {loadedUrl!==url && <p role="status">Buscando movimentações…</p>}
      {loadedUrl===url && !movements.length && <p>Nenhuma movimentação encontrada.</p>}
      {loadedUrl===url && movements.map(m=>{
        const item=items.find(i=>i.id===m.ingredientId)
        return <article key={m.id} className="stock-row">
          <div><h2>{item?.name} · {movementLabels[m.kind]}</h2>
            <p>{date(m.createdAt)} · {m.actor ?? "Tela pareada"}</p>
            {m.orderNumber && <p>Pedido #{m.orderNumber}</p>}{m.purchaseId && <p>Compra #{m.purchaseId}</p>}
          </div>
          <div>
            <strong>{m.kind==="count"?"Diferença":"Movimento"} {signed(m.delta)} {item?.unit}</strong>
            <p>{m.kind==="count"?"Previsto":"Antes"} {qty(m.before)} · {m.kind==="count"?"Contado":"Depois"} {qty(m.before+m.delta)}</p>
            {!!m.reservedDelta && <p>Reserva {signed(m.reservedDelta)}</p>}
          </div>
          <div>{m.reason}<p>R$ {m.unitCost.toLocaleString("pt-BR",{maximumFractionDigits:6})}/{item?.unit}</p></div>
        </article>
      })}
      <div className="action-line">
        {!!before.length && <button onClick={()=>setBefore(before.slice(0,-1))}>Mais recentes</button>}
        {loadedUrl===url && data.more && <button onClick={()=>setBefore([...before,movements.at(-1)!.id])}>Anteriores</button>}
      </div>
    </>}
    {tab==="Custos" && <StockCosts menu={menu} stock={items}/>}
    {active && <StockDialog data={active.snapshot} options={options} operation={active.operation} online={online}
      stale={stale || active.snapshot.version!==data.version} close={done=>{
        setActive(undefined)
        if(done) { setNotice("Registro salvo."); setRetry(retry+1); setBefore([]); setQuery(""); setLow(false); setClosed(false) }
      }}/>}
  </section>
}
