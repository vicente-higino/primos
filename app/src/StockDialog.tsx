import { useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { ChoiceGroup, Field as TextField, Modal, SelectField } from "./ui"
import { checkLabel, formRow } from "./styles"

import ReasonField from "./ReasonField"
import { ExpiryDays } from "./QuickFill"
import { money } from "./ticketLabels"
import type { CatalogIngredient } from "./catalog"
import { useStockSave } from "./useStockSave"
import { quantityText } from "./forecast"
import { units, amountText, availableQuantity, larger, lossReasons, parseAmount, perUnit, scaled, type Inventory, type StockItem, type Production, type Purchase, type Supplier } from "./stock"

export type Operation =
  | { action:"opening" }
  | { action:"expiry"; item:StockItem }
  | { action:"configure" | "count" | "movement"; item:StockItem }
  | { action:"supplier"; supplier?:Supplier }
  | { action:"purchase"; item?:StockItem; quantity?:number; supplierId?:number }
  | { action:"receipt" | "closePurchase"; purchase:Purchase }
  | { action:"recipe"; item?:StockItem }
  | { action:"produce"; item:StockItem; batches?:number }
  | { action:"undoProduction"; production:Production }


const operations = [["waste","Desperdício"],["spoilage","Validade / perda"],["add","Ajuste de entrada"],["remove","Ajuste de saída"]] as const

const titles = {
  opening:"Cadastrar ingrediente", configure:"Custo e mínimo", count:"Contagem física",
  movement:"Registrar movimentação", supplier:"Fornecedor", purchase:"Registrar compra",
  receipt:"Receber mercadoria", closePurchase:"Cancelar saldo da compra",
}


export function Field({label,value,update,numeric,optional=false,limit=160}:{
  label:string; value:string; update:(s:string)=>void; numeric?:boolean; optional?:boolean; limit?:number
}) {
  return <TextField label={label} required={!optional} value={value} onChange={e=>update(e.target.value)}
    input={{ inputMode: numeric ? "decimal" : "text", maxLength: limit }} />
}

/** Heading, scrolling content and actions of every Estoque dialog. */
export function StockForm({title,submit,danger,disabled,online,busy,error,close,save,children}:{
  title:string; submit:string; danger?:boolean; disabled?:boolean; online:boolean; busy:boolean; error:string
  close:()=>void; save: () => Promise<unknown>; children:ReactNode
}) {
  const edge = "border-0 border-solid border-rule px-[18px] short:px-3 short:py-1.5"
  return <Modal variant="panel" className="max-h-[min(var(--visible-height,100dvh),94dvh)] w-[min(540px,100vw)] overflow-hidden" aria-labelledby="stock-title" onCancel={e=>busy ? e.preventDefault() : close()}>
    <form className="grid max-h-[min(var(--visible-height,100dvh),94dvh)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] wrap-anywhere"
      onSubmit={e=>{ e.preventDefault(); if (!busy && !disabled && online) void save() }} onKeyDown={e=>{
      if (e.key==="Enter" && e.target instanceof HTMLInputElement) e.preventDefault()
    }}>
      <header className={`${edge} border-b py-3.5`}><Typography variant="h2" id="stock-title" className="short:text-[1.1rem]">{title}</Typography></header>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 overflow-auto p-4.5 scroll-p-4 [&_p]:text-muted">{children}</div>
      <div className={`${edge} flex max-h-[35dvh] flex-wrap items-center justify-between gap-2.5 overflow-y-auto border-t py-3`}>
        {(!online || error) && <p className="w-full text-danger" role="alert">{online ? error : "Aguarde a conexão."}</p>}
        <Button type="button" disabled={busy} onClick={()=>close()}>Voltar</Button>
        <Button type="submit" variant={danger ? "outlined" : "contained"} color={danger ? "error" : "primary"} disabled={busy || disabled || !online}>
          {busy ? "Salvando…" : submit}
        </Button>
      </div>
    </form>
  </Modal>
}

export default function StockDialog({data,operation,options,online,close}:{
  data:Inventory; operation:Exclude<Operation,{action:"recipe"|"produce"|"undoProduction"|"expiry"}>; options:CatalogIngredient[]; online:boolean; close:(saved?:boolean)=>void
}) {
  const {action} = operation
  const supplier = operation.action === "supplier" ? operation.supplier : undefined
  const purchase = "purchase" in operation ? operation.purchase : undefined
  const base = "item" in operation ? operation.item : undefined
  const [id,setId] = useState(base?.id ?? purchase?.ingredientId ?? 0)
  const [supplierId,setSupplierId] = useState(operation.action === "purchase" ? operation.supplierId ?? 0 : 0)
  const [reference,setReference] = useState("")
  const [name,setName] = useState(supplier?.name ?? "")
  const [unit,setUnit] = useState<string>("un")
  const [contact,setContact] = useState(supplier?.contact ?? "")
  const [active,setActive] = useState(supplier?.active ?? true)
  const [source,setSource] = useState("")
  const [reason,setReason] = useState("")
  const [kind,setKind] = useState<typeof operations[number][0]>("waste")
  const [minimum,setMinimum] = useState(amountText(base?.minimum ?? 0))
  const [cost,setCost] = useState(base ? amountText(base.unitCost) : "")
  // Typing in kg or L. Amounts are sent in g and ml.
  const [big,setBig] = useState(false)
  const [quantity,setQuantity] = useState(purchase ? amountText(purchase.quantity-purchase.received)
    : operation.action === "purchase" && operation.quantity ? amountText(operation.quantity) : "")
  const [total,setTotal] = useState("")
  const [expiresOn,setExpiresOn] = useState("")
  // The balance the difference is measured from. Orders may move it while someone counts.
  const [seen,setSeen] = useState(base?.onHand ?? 0)
  const {busy,error,send} = useStockSave(()=>close(true))
  const item = data.items.find(i=>i.id === id)
  const moved = action === "count" && !!item && item.onHand !== seen
  const own = item?.unit ?? (units.find(u=>u === unit) ?? "un"), bigger = larger[own]
  const typing = big && bigger ? bigger : own, factor = big && bigger ? 1000 : 1
  const amountSent = scaled(quantity,factor,3), costSent = scaled(cost,1/factor,6), minimumSent = scaled(minimum,factor,3)
  const amount = parseAmount(amountSent)
  const reasons:readonly string[] = kind === "waste" || kind === "spoilage" ? lossReasons[kind] : []
  const [other,setOther] = useState(false)
  const [asked,setAsked] = useState(false)
  function measure(next:boolean) {
    if (next === big) return
    const by = next ? 1/1000 : 1000
    setQuantity(scaled(quantity,by,6)); setMinimum(scaled(minimum,by,6)); setCost(scaled(cost,1/by,6)); setBig(next)
  }
  const unitChoice = bigger && ["opening","configure","purchase","receipt","movement","count"].includes(action)
    && <ChoiceGroup compact className="max-w-[260px]" label="Digitar em" value={typing} options={[[own,own],[bigger,bigger]]} change={u=>measure(u === bigger)}/>
  const addressable = action === "opening" || action === "configure"
  const costFields = <div className={formRow}>
    <Field numeric label={"Custo por "+typing+" (R$)"} value={cost} update={setCost}/>
    <Field numeric label={"Estoque mínimo ("+typing+")"} value={minimum} update={setMinimum}/>
  </div>
  const expiryField = <><TextField type="date" label="Validade (opcional)" value={expiresOn} onChange={e=>setExpiresOn(e.target.value)}/><ExpiryDays value={expiresOn} choose={setExpiresOn}/></>
  const referenceField = <Field optional label="Nota, lote ou referência (opcional)" value={reference} update={setReference} />
  const common = action === "closePurchase" ? ["Fornecedor não tem", "Comprado em outro lugar", "Pedido errado"]
    : action === "movement" && kind === "add" ? ["Achado na contagem", "Entrada esquecida"] : action === "movement" && kind === "remove" ? ["Uso não registrado", "Consumo da equipe", "Erro de registro"] : []
  const reasonField = common.length ? <ReasonField label="Motivo ou observação" reasons={common} limit={160} value={reason} change={setReason}/>
    : <Field optional={action === "count"} label={"Motivo ou observação"+(action === "count" ? " (opcional)" : "")} value={reason} update={setReason}/>
  const amountField = <Field numeric label={(action === "count" ? "Contagem" : action === "opening" ? "Saldo inicial" :
    action === "receipt" ? "Quantidade recebida" : "Quantidade")+" ("+typing+")"} value={quantity} update={setQuantity}/>
  let body: ReactNode
  if (action === "opening") body = <>
    <SelectField label="Ingrediente da receita" value={source} onChange={e=>{
      const s=e.target.value as string, entry=options.find(o=>String(o.id)===s)
      setSource(s); setName(entry?.name ?? ""); setUnit(entry?.unit ?? "un")
    }}>
      <option value="">Outro ingrediente</option>
      {options.map(o=> <option key={o.id} value={o.id}>{o.name} · {o.unit}</option>)}
    </SelectField>
    {!source && <>
      <Field label="Nome do ingrediente" value={name} update={setName}/>
      <ChoiceGroup compact label="Unidade" value={unit} options={units.map(u=>[u,u] as const)} change={setUnit}/>
    </>}
    {unitChoice}
    <p>Saldo físico, com as reservas.</p>
    {amountField}
    {expiryField}
  </>
  else if (action === "supplier") body = <>
    <Field label="Nome do fornecedor" limit={100} value={name} update={setName}/>
    <Field label="Contato (opcional)" limit={120} optional value={contact} update={setContact}/>
    <label className={checkLabel}><Checkbox color="success" checked={active} onChange={e=>setActive(e.target.checked)}/>Ativo para compras</label>
  </>
  else if (action === "purchase") body = <>
    <SelectField label="Fornecedor" required value={supplierId || ""} onChange={e=>setSupplierId(Number(e.target.value))}>
      <option value="">Selecionar fornecedor</option>
      {data.suppliers.filter(s=>s.active).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </SelectField>
    <SelectField label="Ingrediente" required value={id || ""} onChange={e=>setId(Number(e.target.value))}>
      <option value="">Selecionar ingrediente</option>
      {data.items.map(i=><option key={i.id} value={i.id}>{i.name} · {i.unit}</option>)}
    </SelectField>
    {amountField}
    <Field numeric label="Total da compra (R$)" value={total} update={setTotal}/>
    {referenceField}
    {amount > 0 && parseAmount(total) > 0 && <strong>{perUnit(parseAmount(total)/amount,own)}</strong>}
  </>
  else if (purchase) body = <>
    <p>Compra #{purchase.id} · {data.suppliers.find(s=>s.id===purchase.supplierId)?.name} · {money(purchase.total)}</p>
    <strong>Faltam {quantityText(purchase.quantity-purchase.received,own)}</strong>
    {action === "receipt" ? <>{amountField}{expiryField}{referenceField}</>
      : <><p>O saldo pendente será encerrado.</p>{reasonField}</>}
  </>
  else if (action === "movement") body = <>
    <ChoiceGroup label="Operação" value={kind} options={operations} change={next=>{ setKind(next); setReason(""); setOther(false) }}/>
    {amountField}
    {reasons.length > 0 && <ChoiceGroup label="Motivo" error={asked && !reason && !other ? "Escolha o motivo." : undefined} value={other ? "other" : reason} options={[...reasons.map(r=>[r,r] as const),["other","Outro"]]}
      change={next=>{ setOther(next === "other"); setReason(next === "other" ? "" : next) }}/>}
    {(!reasons.length || other) && reasonField}
  </>
  else if (action === "count") body = <>
    <p>Inclua as unidades reservadas.</p>
    {amountField}
    {item && quantity && Number.isFinite(amount) && <strong>Diferença {quantityText(amount-item.onHand,item.unit)}</strong>}
    {moved && <div role="alert" className="grid justify-items-start gap-2">
      <strong className="text-warning">O saldo mudou de {quantityText(seen,item.unit)} para {quantityText(item.onHand,item.unit)} depois que você abriu. Confira a contagem.</strong>
      <Button type="button" onClick={()=>setSeen(item.onHand)}>Já conferi</Button>
    </div>}
    {reasonField}
  </>
  const next = item && Number.isFinite(amount) && quantity && ["movement","count","receipt"].includes(action)
    ? (action === "count" ? amount : item.onHand+(action === "receipt" || kind === "add" ? amount : -amount)) : null
  async function save() {
    if (action === "movement" && !reason.trim()) return setAsked(true)
    await send({
        action:action === "movement" ? kind : action, seen:supplier?.version ?? purchase?.version,
        expected:action === "count" ? seen : action === "configure" && base ? {cost:base.unitCost,minimum:base.minimum} : undefined,
        id:action === "opening" ? (source ? Number(source) : undefined) : action === "supplier" ? supplier?.id : purchase?.id ?? id,
        name,contact,active,supplierId,
        unit,minimum:minimumSent,cost:costSent,quantity:amountSent,reference,reason,total,expiresOn:expiresOn || undefined,
    })
  }
  return <StockForm title={titles[action]} online={online} disabled={moved} busy={busy} error={error} danger={action==="closePurchase"} close={()=>close()} save={save}
    submit={action==="receipt" ? "Confirmar recebimento" : action==="count" ? "Ajustar à contagem" : action==="closePurchase" ? "Cancelar saldo" : "Salvar"}>
    {item && action !== "purchase" && <div>
      <strong>{item.name} · {quantityText(item.onHand,item.unit)}</strong>
      <p>Reservado {quantityText(item.reserved,item.unit)} · Livre {quantityText(availableQuantity(item),item.unit)}</p>
    </div>}
    {item && unitChoice}
    {body}
    {addressable && costFields}
    {action === "configure" && reasonField}
    {next !== null && item && <div role="status">
      <strong>Após confirmar · {quantityText(next,item.unit)}</strong>
      {next < item.reserved && <p className="text-danger!">O saldo não cobre as reservas. Confira os pedidos.</p>}
    </div>}
  </StockForm>
}
