import { useState, type ReactNode } from "react"
import { openDialog } from "./dialog"
import { request } from "./api"
import { money } from "./ticketLabels"
import type { Portion } from "./catalog"
import { ingredientKey, units, availableQuantity, type Inventory, type StockItem, type Purchase, type Supplier } from "./stock"

export type Operation =
  | { action:"opening" }
  | { action:"configure" | "count" | "movement"; item:StockItem }
  | { action:"supplier"; supplier?:Supplier }
  | { action:"purchase"; item?:StockItem }
  | { action:"receipt" | "closePurchase"; purchase:Purchase }

const titles = {
  opening:"Cadastrar ingrediente", configure:"Custo e mínimo", count:"Contagem física",
  movement:"Registrar movimentação", supplier:"Fornecedor", purchase:"Registrar compra",
  receipt:"Receber mercadoria", closePurchase:"Cancelar saldo da compra",
}
const format = (n:number) => n.toFixed(6).replace(/\.?0+$/,"").replace(".",",")
const number = (s:string) => Number(s.replace(",","."))
const qty = (n:number) => n.toLocaleString("pt-BR",{maximumFractionDigits:3})

function Field({label,value,update,numeric,optional=false,limit=160}:{
  label:string; value:string; update:(s:string)=>void; numeric?:boolean; optional?:boolean; limit?:number
}) {
  return <label className="field-label">{label}
    <input inputMode={numeric ? "decimal" : "text"} required={!optional} maxLength={limit} value={value}
      onChange={e=>update(e.target.value)} />
  </label>
}

export default function StockDialog({data,operation,options,online,close,stale}:{
  data:Inventory; operation:Operation; options:Portion[]; online:boolean; close:(saved?:boolean)=>void; stale:boolean
}) {
  const {action} = operation
  const supplier = operation.action === "supplier" ? operation.supplier : undefined
  const purchase = "purchase" in operation ? operation.purchase : undefined
  const base = "item" in operation ? operation.item : undefined
  const [id,setId] = useState(base?.id ?? purchase?.ingredientId ?? 0)
  const [supplierId,setSupplierId] = useState(0)
  const [reference,setReference] = useState("")
  const [name,setName] = useState(supplier?.name ?? "")
  const [unit,setUnit] = useState<string>("un")
  const [contact,setContact] = useState(supplier?.contact ?? "")
  const [active,setActive] = useState(supplier?.active ?? true)
  const [source,setSource] = useState("")
  const [reason,setReason] = useState("")
  const [kind,setKind] = useState("waste")
  const [minimum,setMinimum] = useState(format(base?.minimum ?? 0))
  const [cost,setCost] = useState(base ? format(base.unitCost) : "")
  const [quantity,setQuantity] = useState(purchase ? format(purchase.quantity-purchase.received) : "")
  const [total,setTotal] = useState("")
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState("")
  const item = data.items.find(i=>i.id === id)
  const amount = number(quantity)
  const addressable = action === "opening" || action === "configure"
  const costFields = <div className="form-row">
    <Field numeric label={"Custo por "+(item?.unit ?? unit)+" (R$)"} value={cost} update={setCost}/>
    <Field numeric label="Estoque mínimo" value={minimum} update={setMinimum}/>
  </div>
  const referenceField = <Field optional label="Nota, lote ou referência (opcional)" value={reference} update={setReference} />
  const reasonField = <Field label="Motivo ou observação" value={reason} update={setReason}/>
  const amountField = <Field numeric label={(action === "count" ? "Contagem" : action === "opening" ? "Saldo inicial" :
    action === "receipt" ? "Quantidade recebida" : "Quantidade")+" ("+(item?.unit ?? unit)+")"} value={quantity} update={setQuantity}/>
  let body: ReactNode
  if (action === "opening") body = <>
    <label className="field-label">Ingrediente da receita
      <select value={source} onChange={e=>{
        const s=e.target.value, part=options.find(o=>ingredientKey(o.name,o.unit)===s)
        setSource(s); setName(part?.name ?? ""); setUnit(part?.unit ?? "un")
      }}>
        <option value="">Outro ingrediente</option>
        {options.map(p=> <option key={ingredientKey(p.name,p.unit)} value={ingredientKey(p.name,p.unit)}>{p.name} · {p.unit}</option>)}
      </select>
    </label>
    {!source && <>
      <Field label="Nome do ingrediente" value={name} update={setName}/>
      <label className="field-label">Unidade<select value={unit} onChange={e=>setUnit(e.target.value)}>
        {units.map(u=><option key={u}>{u}</option>)}
      </select></label>
    </>}
    <p>Use o mesmo nome e unidade da receita. Informe o saldo físico incluindo as reservas dos pedidos em preparo.</p>
    {amountField}
  </>
  else if (action === "supplier") body = <>
    <Field label="Nome do fornecedor" limit={100} value={name} update={setName}/>
    <Field label="Contato (opcional)" limit={120} optional value={contact} update={setContact}/>
    <label className="check-action"><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/>Ativo para compras</label>
  </>
  else if (action === "purchase") body = <>
    <label className="field-label">Fornecedor<select required value={supplierId || ""} onChange={e=>setSupplierId(Number(e.target.value))}>
      <option value="">Selecionar fornecedor</option>
      {data.suppliers.filter(s=>s.active).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select></label>
    <label className="field-label">Ingrediente<select required value={id || ""} onChange={e=>setId(Number(e.target.value))}>
      <option value="">Selecionar ingrediente</option>
      {data.items.map(i=><option key={i.id} value={i.id}>{i.name} · {i.unit}</option>)}
    </select></label>
    {amountField}
    <Field numeric label="Total da compra (R$)" value={total} update={setTotal}/>
    {referenceField}
    {amount > 0 && number(total) > 0 && <strong>{format(number(total)/amount)} R$/{item?.unit}</strong>}
    <p>O estoque só aumenta ao confirmar o recebimento.</p>
  </>
  else if (purchase) body = <>
    <p>Compra #{purchase.id} · {data.suppliers.find(s=>s.id===purchase.supplierId)?.name} · {money(purchase.total)}</p>
    <strong>Faltam {qty(purchase.quantity-purchase.received)} {item?.unit}</strong>
    {action === "receipt" ? <>{amountField}{referenceField}
      <p>Confira a quantidade entregue. O custo médio será atualizado com o valor da compra.</p></>
      : <><p>O saldo pendente será encerrado. Recebimentos anteriores serão mantidos.</p>{reasonField}</>}
  </>
  else if (action === "movement") body = <>
    <label className="field-label">Operação<select value={kind} onChange={e=>setKind(e.target.value)}>
      <option value="waste">Desperdício</option><option value="spoilage">Validade / perda</option>
      <option value="add">Ajuste de entrada</option><option value="remove">Ajuste de saída</option>
    </select></label>
    {amountField}{reasonField}
  </>
  else if (action === "count") body = <>
    <p>Conte todas as unidades físicas, inclusive as reservadas.</p>
    {amountField}
    {item && quantity && Number.isFinite(amount) && <strong>Diferença {qty(amount-item.onHand)} {item.unit}</strong>}
    {reasonField}
  </>
  const next = item && Number.isFinite(amount) && quantity && ["movement","count","receipt"].includes(action)
    ? (action === "count" ? amount : item.onHand+(action === "receipt" || kind === "add" ? amount : -amount)) : null
  async function save() {
    if (busy || stale || !online) return
    setBusy(true); setError("")
    try {
      await request("/api/inventory",{method:"POST",body:JSON.stringify({
        action:action === "movement" ? kind : action, version:data.version,
        id:action === "supplier" ? supplier?.id : purchase?.id ?? id, name,contact,active,supplierId,
        unit,minimum,cost,quantity,reference,reason,total,
      })})
      close(true)
    } catch(e) { setError(e instanceof Error ? e.message : "Falha ao registrar.") }
    finally { setBusy(false) }
  }
  return <dialog ref={openDialog} className="stock-dialog" aria-labelledby="stock-title" onCancel={e=>busy ? e.preventDefault() : close()}>
    <form onSubmit={e=>{ e.preventDefault(); void save() }} onKeyDown={e=>{
      if (e.key==="Enter" && e.target instanceof HTMLInputElement) e.preventDefault()
    }}>
      <header><h2 id="stock-title">{titles[action]}</h2></header>
      <div className="stock-fields">
        {item && action !== "purchase" && <div>
          <strong>{item.name} · {qty(item.onHand)} {item.unit}</strong>
          <p>Reservado {qty(item.reserved)} · Livre {qty(availableQuantity(item))}</p>
        </div>}
        {body}
        {addressable && costFields}
        {action === "configure" && reasonField}
        {next !== null && item && <div role="status">
          <strong>Após confirmar · {qty(next)} {item.unit}</strong>
          {next < item.reserved && <p className="late">O saldo não cobre as reservas. Confira os pedidos.</p>}
        </div>}
      </div>
      <div className="stock-submit">
        {(!online || stale || error) && <p className="late" role="alert">{!online ? "Aguarde a conexão." : stale ?
          "O estoque mudou. Volte e confira os saldos." : error}</p>}
        <button type="button" disabled={busy} onClick={()=>close()}>Voltar</button>
        <button className={action==="closePurchase"?"caution":"primary"} disabled={busy || !online || stale}>
          {busy ? "Salvando…" : action==="receipt" ? "Confirmar recebimento" : action==="count" ? "Ajustar à contagem" :
            action==="closePurchase" ? "Cancelar saldo" : "Salvar"}
        </button>
      </div>
    </form>
  </dialog>
}
