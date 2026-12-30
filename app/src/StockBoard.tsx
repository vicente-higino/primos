import { HelpButton } from "./help/Help"
import { useLive } from "./live"
import { useEffect, useEffectEvent, useState } from "react"
import { request } from "./api"
import type { Menu } from "./catalog"
import { availableQuantity, daysUntil, expirySoonDays, expiryText, movementLabels, perUnit, recipeIngredients, unitPrice, type Inventory } from "./stock"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { openStockTabs, type StockStart, type StockTab } from "./features"
import { money } from "./ticketLabels"
import StockDialog, { type Operation } from "./StockDialog"
import StockProduction, { ProductionDialog } from "./StockProduction"
import StockCosts from "./StockCosts"
import StockCounting from "./StockCounting"
import BuySoon from "./BuySoon"
import ExpiryDialog from "./ExpiryDialog"
import { financialDate } from "./finance"
import { lastsText, quantityText, type ForecastView } from "./forecast"
import type { Focus, Section } from "./financial/context"
import { purchaseLine, type PurchaseStart } from "./financial/purchasing"
import type { Access } from "./permissions"
import { usePolling } from "./usePolling"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { Empty, FilterButton, FilterGroup, PageHeading, SelectField, Loading } from "./ui"
import { Notice } from "./Shell"
import { actionLine, formRow, metrics } from "./styles"

const row = "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(270px,1fr)] items-center gap-4 border-0 border-t border-solid border-rule bg-white p-4 [overflow-wrap:anywhere] max-[920px]:grid-cols-2 max-[650px]:grid-cols-1 max-[650px]:gap-3 max-[650px]:px-3 max-[650px]:py-3.5 [&_p]:text-muted [&_small]:text-muted"
const title = "text-[1.12rem]"
const actions = "flex flex-wrap items-center justify-end gap-2.5 max-[920px]:col-span-full max-[920px]:justify-start max-[650px]:gap-2 max-[650px]:[&_button]:px-2.5"
const more = "font-semibold text-ok min-h-12 cursor-pointer px-1.5 py-3"

const qty = (n:number) => n.toLocaleString("pt-BR",{maximumFractionDigits:3})
const date = (value:string) => new Date(value).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"})
const signed = (n:number) => (n > 0 ? "+" : "") + qty(n)

/** `start` opens a section asked for by another screen; `leave` runs on the way out, so the next visit starts at Saldos. */
export default function StockBoard({menu,start="Saldos",leave,access,finance,edit}:{menu:Menu; start?:StockStart; leave?:()=>void; access:Access; finance:(section:Section,focus?:Focus)=>void; edit?:(product:string)=>void}) {
  const { online, clock } = useLive()
  const [tab,setTab] = useState<StockTab>(start==="Vencendo" ? "Saldos" : start)
  const [data,setData] = useState<Inventory>()
  const [loadedUrl,setLoadedUrl] = useState("")
  const [operation,setOperation] = useState<Operation>()
  const [query,setQuery] = useState("")
  const [kind,setKind] = useState("")
  const [filter,setFilter] = useState("")
  const [before,setBefore] = useState<number[]>([])
  const [low,setLow] = useState(false)
  const [expiring,setExpiring] = useState(start==="Vencendo")
  const [closed,setClosed] = useState(false)
  const [retry,setRetry] = useState(0)
  const [error,setError] = useState("")
  const [notice,setNotice] = useState("")
  const left = useEffectEvent(()=>leave?.())
  useEffect(()=>()=>left(),[])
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
  const {data:forecast} = usePolling<ForecastView>("/api/inventory/forecast",online && tab==="Saldos",300_000)
  const failure = error && <Notice severity="error" action={<Button onClick={()=>setRetry(retry+1)}>Tentar novamente</Button>}>{error}</Notice>
  if (!data) return failure ? failure : online ? <Loading page>Carregando estoque…</Loading> : <Empty>Aguarde a conexão.</Empty>
  const {items,suppliers,purchases,movements} = data
  const lasts = (id:number) => forecast?.items.find(i=>i.id===id)?.projection?.lasts
  const offline = !online
  function open(operation:Operation) {
    if (online) {setOperation(operation); setNotice("")}
  }
  function go(next:StockTab) {
    setTab(next); setQuery(""); setNotice(""); setBefore([]); setFilter(""); setKind("")
  }
  const search = normalize(query)
  const below = items.filter(i=>availableQuantity(i)<=i.minimum)
  // What needs attention first; each part stays in alphabetical order.
  const today = financialDate(clock)
  const dated = (id:number) => data.expiries.filter(e=>e.ingredientId===id)
  const urgent = (id:number) => dated(id).some(e=>daysUntil(e.on,today)<=expirySoonDays)
  const list = (low ? below : expiring ? items.filter(i=>urgent(i.id)) : [...below,...items.filter(i=>!below.includes(i))]).filter(i=>normalize(i.name).includes(search))
  const vendors = suppliers.filter(s=>normalize(s.name+" "+s.contact).includes(search))
  const purchasing = purchases.filter(p=>p.closed===closed)
  // Untracked catalog rows that the current menu uses. Old names no recipe uses stay out of the way.
  const used = recipeIngredients(menu.items)
  const options = data.catalog.filter(c=>used.has(c.id))
  // Each person has one place to buy: Financeiro for whoever manages purchases there, the short form here for the others.
  const order = access["finance.purchases"] ? (start:PurchaseStart)=>finance("orders",{buy:JSON.stringify(start)}) : undefined
  const canBuy = !!items.length && (!!order || suppliers.some(s=>s.active))
  const shownTabs = openStockTabs(access)
  // An open form keeps what was typed while orders move the balances behind it.
  const shared = {data,online,close:(done?:boolean)=>{
    setOperation(undefined)
    if(done) { setNotice("Registro salvo."); setRetry(retry+1); setBefore([]); setQuery(""); setLow(false); setClosed(false) }
  }}
  const dialog = operation && (operation.action==="expiry" ? <ExpiryDialog item={operation.item} entries={dated(operation.item.id)} online={online} close={shared.close}/> :operation.action==="recipe" || operation.action==="produce" || operation.action==="undoProduction"
    ? <ProductionDialog {...shared} operation={operation}/> : <StockDialog {...shared} options={options} operation={operation}/>)
  return <section className="grid grid-cols-[minmax(0,1fr)] gap-4 [&>article+article]:-mt-4">
    <PageHeading title="Estoque" className="mb-0!" help={<HelpButton place={"stock/" + tab} />}>
      {tab==="Saldos" && <Button variant="contained" color="primary" disabled={offline} onClick={()=>open({action:"opening"})}>Novo ingrediente</Button>}
      {tab==="Produção" && <Button variant="contained" color="primary" disabled={offline || !items.some(i=>!i.recipe && !i.hidden)} onClick={()=>open({action:"recipe"})}>Nova receita</Button>}
      {tab==="Compras" && <Button variant="contained" color="primary" disabled={offline || !canBuy} onClick={()=>order ? order({supplierId:null,lines:[]}) : open({action:"purchase"})}>Nova compra</Button>}
      {tab==="Compras" && access["finance.suppliers"] && <Button onClick={()=>finance("suppliers")}>Fornecedores</Button>}
      {tab==="Fornecedores" && <Button variant="contained" color="primary" disabled={offline} onClick={()=>open({action:"supplier"})}>Novo fornecedor</Button>}
    </PageHeading>
    <FilterGroup label="Estoque">
      {shownTabs.map(t=><FilterButton key={t} pressed={tab===t} onClick={()=>go(t)}>{t}</FilterButton>)}
    </FilterGroup>
    {failure}
    {notice && <p role="status" className="text-ok">{notice}</p>}
    {tab==="Saldos" && <>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <SearchField className="max-w-[480px] flex-[1_1_270px]" label="Buscar ingrediente" value={query} update={setQuery}/>
        <FilterButton className="max-[650px]:flex-[1_1_160px]" pressed={low} onClick={()=>{setLow(!low);setExpiring(false)}}>Estoque baixo ({below.length})</FilterButton>
        {(data.expiries.length>0 || expiring) && <FilterButton className="max-[650px]:flex-[1_1_160px]" pressed={expiring} onClick={()=>{setExpiring(!expiring);setLow(false)}}>Vencendo ({items.filter(i=>urgent(i.id)).length})</FilterButton>}
      </div>
      <p>{options.length ? options.length+" ingredientes de receitas sem controle." : "Todos os ingredientes das receitas estão cadastrados."}</p>
      {!list.length && <Empty>{items.length?"Nenhum ingrediente neste filtro.":"Cadastre o saldo físico do primeiro ingrediente."}</Empty>}
      {list.map(item=>{
        const free = availableQuantity(item), [first] = dated(item.id)
        const near = first ? daysUntil(first.on,today) : 0
        return <article key={item.id} className={row}>
          <div><Typography variant="h2" className={title}>{item.name}</Typography>
            <p>{perUnit(item.unitCost,item.unit)} · Mín. {quantityText(item.minimum,item.unit)}{item.recipe && " · Feito na casa"}</p>
            {first && <p className={near<=0?"text-danger!":near<=expirySoonDays?"text-warning!":""}>{expiryText(first.on,today)} · cerca de {quantityText(first.left,item.unit)}</p>}
          </div>
          <div className={metrics}>
            <span>Físico<strong>{quantityText(item.onHand,item.unit)}</strong></span>
            <span>Reservado<strong>{quantityText(item.reserved,item.unit)}</strong></span>
            <span className={free<=item.minimum?"text-danger":"text-ok"}>Livre<strong>{quantityText(free,item.unit)}</strong></span>
            {lasts(item.id) && <span>Dura<strong>{lastsText(lasts(item.id)!)}</strong></span>}
          </div>
          <div className={actions}>
            <Button disabled={offline} onClick={()=>open({action:"movement",item})}>Movimentar</Button>
            <Button disabled={offline} onClick={()=>open({action:"count",item})}>Contar</Button>
            <details className="open:w-full [&_button]:mb-2 [&_button]:w-full"><summary className={more}>Mais</summary>
              <Button disabled={offline} onClick={()=>open({action:"configure",item})}>Custo e mínimo</Button>
              {item.recipe && <Button disabled={offline} onClick={()=>open({action:"produce",item})}>Produzir</Button>}
              {first && <Button disabled={offline} onClick={()=>open({action:"expiry",item})}>Validades</Button>}
              <Button disabled={offline || !canBuy} onClick={()=>order ? order({supplierId:null,lines:[{...purchaseLine(item.id,0,item.unit),packs:""}]}) : open({action:"purchase",item})}>Comprar</Button>
              <Button onClick={()=>{go("Movimentos");setFilter(String(item.id))}}>Ver histórico</Button>
            </details>
          </div>
        </article>
      })}
    </>}
    {tab==="Contagem" && <StockCounting items={items}/>}
    {tab==="Produção" && <StockProduction data={data} offline={offline} open={open}/>}
    {tab==="Comprar em breve" && <BuySoon version={data.version} canBuy={canBuy} items={items}
      order={order} buy={(item,{purchase,supplier})=>order ? order({supplierId:supplier?.id ?? null,lines:[purchase ? purchaseLine(item.id,purchase.quantity,item.unit,supplier?.pack) : {...purchaseLine(item.id,0,item.unit,supplier?.pack),packs:""}]})
        : open({action:"purchase",item,quantity:purchase?.quantity,supplierId:supplier?.id})} count={item=>open({action:"count",item})} produce={(item,batches)=>open({action:"produce",item,batches})}/>}
    {tab==="Fornecedores" && <>
      <SearchField className="max-w-[480px]" label="Buscar fornecedor" value={query} update={setQuery}/>
      {!vendors.length && <p>Nenhum fornecedor encontrado.</p>}
      {vendors.map(s=><article key={s.id} className={row}>
        <Typography variant="h2" className={title}>{s.name}{!s.active && " · Inativo"}</Typography><p>{s.contact}</p>
        <Button disabled={offline} onClick={()=>open({action:"supplier",supplier:s})}>Editar fornecedor</Button>
      </article>)}
    </>}
    {tab==="Compras" && <>
      {!canBuy && <p>Cadastre um ingrediente e um fornecedor ativo para comprar.</p>}
      <FilterGroup label="Situação da compra">
        <FilterButton pressed={!closed} onClick={()=>setClosed(false)}>A receber</FilterButton>
        <FilterButton pressed={closed} onClick={()=>setClosed(true)}>Encerradas</FilterButton>
      </FilterGroup>
      {!purchasing.length && <p>Nenhuma compra nesta lista.</p>}
      {purchasing.map(p=>{
        const item=items.find(i=>i.id===p.ingredientId)
        return <article key={p.id} className={row}>
          <div><Typography variant="h2" className={title}>#{p.id} · {item?.name}</Typography><p>{suppliers.find(s=>s.id===p.supplierId)?.name}{p.reference && " · "+p.reference}</p>
            <small>{date(p.createdAt)} · {p.actor}</small></div>
          <div><strong>{qty(p.received)} de {qty(p.quantity)} {item?.unit} · {money(p.total)}</strong>
            <p>{p.received===p.quantity?"Recebida":p.closed?"Saldo cancelado":"Faltam "+qty(p.quantity-p.received)}</p></div>
          {!p.closed && <div className={actions}>
            <Button variant="contained" color="primary" disabled={offline} onClick={()=>open({action:"receipt",purchase:p})}>Receber compra</Button>
            <details className="open:w-full [&_button]:mb-2 [&_button]:w-full"><summary className={more}>Mais</summary><Button color="error" disabled={offline}
              onClick={()=>open({action:"closePurchase",purchase:p})}>Cancelar saldo</Button></details>
          </div>}
        </article>
      })}
    </>}
    {tab==="Movimentos" && <>
      <div className={formRow}>
        <SelectField label="Ingrediente" value={filter} onChange={e=>{setFilter(e.target.value as string);setBefore([])}}>
          <option value="">Todos</option>
          {items.map(i=><option key={i.id} value={i.id}>{i.name} · {i.unit}</option>)}
        </SelectField>
        <SelectField label="Movimentação" value={kind} onChange={e=>{setKind(e.target.value as string);setBefore([])}}>
          <option value="">Todas</option>
          {Object.entries(movementLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
        </SelectField>
      </div>
      {loadedUrl!==url && <Loading>Buscando movimentações…</Loading>}
      {loadedUrl===url && !movements.length && <p>Nenhuma movimentação encontrada.</p>}
      {loadedUrl===url && movements.map(m=>{
        const item=items.find(i=>i.id===m.ingredientId)
        return <article key={m.id} className={row}>
          <div><Typography variant="h2" className={title}>{item?.name} · {movementLabels[m.kind]}</Typography>
            <p>{date(m.createdAt)} · {m.actor ?? "Tela registrada"}</p>
            {m.orderNumber && <p>Pedido #{m.orderNumber}</p>}{m.purchaseId && <p>Compra #{m.purchaseId}</p>}{m.productionId && <p>Produção #{m.productionId}</p>}
          </div>
          <div>
            <strong>{m.kind==="count"?"Diferença":"Movimento"} {signed(m.delta)} {item?.unit}</strong>
            <p>{m.kind==="count"?"Previsto":"Antes"} {qty(m.before)} · {m.kind==="count"?"Contado":"Depois"} {qty(m.before+m.delta)}</p>
            {!!m.reservedDelta && <p>Reserva {signed(m.reservedDelta)}</p>}
          </div>
          <div>{m.reason}<p>{unitPrice(m.unitCost)}/{item?.unit}</p></div>
        </article>
      })}
      <div className={actionLine}>
        {!!before.length && <Button onClick={()=>setBefore(before.slice(0,-1))}>Mais recentes</Button>}
        {loadedUrl===url && data.more && <Button onClick={()=>setBefore([...before,movements.at(-1)!.id])}>Anteriores</Button>}
      </div>
    </>}
    {tab==="Custos" && <StockCosts menu={menu} stock={items} edit={edit}/>}
    {dialog}
  </section>
}
