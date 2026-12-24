import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { request } from "./api"
import { quantityText } from "./forecast"
import { costToday, unitPrice, type Inventory, type Production, type StockItem } from "./stock"
import { amountText, Field, parseAmount, StockForm, type Operation } from "./StockDialog"
import { card, formRow, ledgerLine, metrics, summaryClass } from "./styles"
import { money } from "./ticketLabels"
import { Empty, PlainInput, PlainSelect, SelectField } from "./ui"

const date = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
/** Units and portions in cents; a gram or millilitre costs too little for that. */
const priceOf = (value: number, unit: string) => unit === "g" || unit === "ml" ? unitPrice(Math.round(value * 1e6) / 1e6) : money(value)
const batchesText = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 }) + (n === 1 ? " receita" : " receitas")
const valid = (n: number) => Number.isFinite(n) && n > 0

type Row = { key: number; id: number; quantity: string }
type FormProps = { data: Inventory; online: boolean; stale: boolean; close: (saved?: boolean) => void }

function useSave(data: Inventory, close: (saved?: boolean) => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function send(body: object) {
    if (busy) return
    setBusy(true); setError("")
    try {
      await request("/api/inventory", { method: "POST", body: JSON.stringify({ version: data.version, ...body }) })
      close(true)
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao registrar.") }
    finally { setBusy(false) }
  }
  return { busy, error, send }
}

function CostToday({ cost, missing, unit, yields }: { cost: number; missing: string[]; unit: string; yields: number }) {
  return <div role="status">
    <strong>Custo hoje{missing.length ? " parcial" : ""} · {priceOf(cost, unit)}/{unit}</strong>
    <p>{money(cost * yields)} por receita</p>
    {missing.length > 0 && <p className="text-warning!">Sem custo: {missing.join(", ")}</p>}
  </div>
}

function RecipeForm({ item: start, data, online, stale, close }: FormProps & { item?: StockItem }) {
  const [id, setId] = useState(start?.id ?? 0)
  const item = data.items.find(i => i.id === id)
  const [made, setMade] = useState(start?.recipe ? amountText(start.recipe.yield) : "")
  const [rows, setRows] = useState<Row[]>(() => start?.recipe?.parts.map((p, key) => ({ key, id: p.id, quantity: amountText(p.quantity) })) ?? [{ key: 0, id: 0, quantity: "" }])
  const [removing, setRemoving] = useState(false)
  const { busy, error, send } = useSave(data, close)
  const choices = data.items.filter(i => i.id !== id && !i.hidden)
  const change = (key: number, patch: Partial<Row>) => setRows(rows.map(row => row.key === key ? { ...row, ...patch } : row))
  const recipe = { yield: parseAmount(made), parts: rows.map(row => ({ id: row.id, quantity: parseAmount(row.quantity) })) }
  const complete = !!item && valid(recipe.yield) && recipe.parts.length > 0 && recipe.parts.every(p => p.id && valid(p.quantity))
  return <StockForm title={removing ? "Retirar receita" : "Receita de produção"} online={online} stale={stale} busy={busy} error={error}
    submit={removing ? "Retirar receita" : "Salvar receita"} danger={removing} close={() => removing ? setRemoving(false) : close()}
    save={() => send(removing ? { action: "recipe", id, yield: null, parts: [] }
      : { action: "recipe", id, yield: made, parts: rows.map(({ id, quantity }) => ({ id, quantity })) })}>
    {start ? <strong>{start.name}</strong> : <SelectField label="Ingrediente feito na casa" required value={id || ""} onChange={e => setId(Number(e.target.value))}>
      <option value="">Selecionar ingrediente</option>
      {data.items.filter(i => !i.recipe && !i.hidden).map(i => <option key={i.id} value={i.id}>{i.name} · {i.unit}</option>)}
    </SelectField>}
    {removing ? <p>As produções registradas e o saldo continuam. Novas produções precisarão de outra receita.</p> : <>
      <Field numeric label={"Uma receita rende" + (item ? " (" + item.unit + ")" : "")} value={made} update={setMade} />
      <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0">
        <legend className="mb-2 p-0 font-semibold">Ingredientes de uma receita</legend>
        {rows.map((row, n) => {
          const used = data.items.find(i => i.id === row.id), name = used?.name ?? "ingrediente " + (n + 1)
          return <div key={row.key} role="group" aria-label={"Ingrediente " + (n + 1)} className="grid grid-cols-[minmax(0,1fr)_116px_48px] items-center gap-2 max-[480px]:grid-cols-[minmax(0,1fr)_48px]">
            <PlainSelect className="max-[480px]:col-span-2" label={"Ingrediente do estoque " + (n + 1)} required value={row.id || ""} onChange={e => change(row.key, { id: Number(e.target.value) })}>
              <option value="">Selecionar</option>
              {choices.filter(i => i.id === row.id || !rows.some(r => r.id === i.id)).map(i => <option key={i.id} value={i.id}>{i.name} · {i.unit}</option>)}
            </PlainSelect>
            <PlainInput required label={"Quantidade de " + name} value={row.quantity} onChange={e => change(row.key, { quantity: e.target.value })}
              input={{ inputMode: "decimal", maxLength: 13 }} endAdornment={<span className="pl-1 text-muted">{used?.unit}</span>} />
            <Button type="button" className="w-12 min-w-12 p-0 text-[1.3rem]" disabled={rows.length === 1} aria-label={"Retirar " + name} onClick={() => setRows(rows.filter(r => r.key !== row.key))}>×</Button>
          </div>
        })}
        <Button type="button" className="justify-self-start" disabled={rows.length >= Math.min(40, choices.length)}
          onClick={() => setRows([...rows, { key: Math.max(...rows.map(r => r.key)) + 1, id: 0, quantity: "" }])}>Adicionar ingrediente</Button>
      </fieldset>
      {complete && <CostToday {...costToday(item, data.items, recipe)} unit={item.unit} yields={recipe.yield} />}
      {start?.recipe && <Button type="button" color="error" className="mt-4 justify-self-start" onClick={() => setRemoving(true)}>Retirar receita…</Button>}
    </>}
  </StockForm>
}

function ProduceForm({ item, suggested = 1, data, online, stale, close }: FormProps & { item: StockItem; suggested?: number }) {
  const recipe = item.recipe!
  const [batches, setBatches] = useState(amountText(suggested))
  // Follows the recipe until someone types what really came out.
  const [typed, setTyped] = useState<string>()
  const { busy, error, send } = useSave(data, close)
  const count = parseAmount(batches)
  const expected = valid(count) ? Math.round(recipe.yield * count * 1000) / 1000 : 0
  const made = typed ?? (expected ? amountText(expected) : "")
  const quantity = parseAmount(made)
  const takes = recipe.parts.flatMap(part => {
    const used = data.items.find(i => i.id === part.id)
    return used ? [{ item: used, amount: valid(count) ? Math.round(part.quantity * count * 1000) / 1000 : 0 }] : []
  })
  const short = takes.some(t => t.amount > t.item.onHand)
  const uncosted = takes.filter(t => !t.item.unitCost).map(t => t.item.name)
  const cost = takes.reduce((sum, t) => sum + t.amount * t.item.unitCost, 0)
  return <StockForm title={"Produzir " + item.name} online={online} stale={stale} busy={busy} error={error} submit="Registrar produção" disabled={short}
    close={() => close()} save={() => send({ action: "produce", id: item.id, batches, quantity: made })}>
    <div className={formRow}>
      <Field numeric label="Receitas feitas" value={batches} update={setBatches} />
      <Field numeric label={"Rendeu (" + item.unit + ")"} value={made} update={setTyped} />
    </div>
    {expected > 0 && valid(quantity) && quantity !== expected && <p>Previsto {quantityText(expected, item.unit)}</p>}
    <div>
      <strong>Sai do estoque</strong>
      {takes.map(t => <div key={t.item.id} className={ledgerLine}>
        <span>{t.item.name}</span><b>{quantityText(t.amount, t.item.unit)}</b>
        <span className={"w-full " + (t.amount > t.item.onHand ? "text-danger" : "text-muted")}>{t.amount > t.item.onHand ? "Só há " + quantityText(t.item.onHand, t.item.unit)
          : "Fica " + quantityText(Math.round((t.item.onHand - t.amount) * 1000) / 1000, t.item.unit)}</span>
      </div>)}
    </div>
    {short && <p role="alert" className="text-danger!">Saldo insuficiente. Confira as quantidades ou conte o estoque.</p>}
    {valid(quantity) && <div role="status">
      <strong>Custo{uncosted.length ? " parcial" : ""} · {money(cost)} · {priceOf(cost / quantity, item.unit)}/{item.unit}</strong>
      <p>Saldo após registrar · {quantityText(Math.round((item.onHand + quantity) * 1000) / 1000, item.unit)}</p>
      {uncosted.length > 0 && <p className="text-warning!">Sem custo: {uncosted.join(", ")}</p>}
    </div>}
  </StockForm>
}

function UndoForm({ production, data, online, stale, close }: FormProps & { production: Production }) {
  const [reason, setReason] = useState("")
  const { busy, error, send } = useSave(data, close)
  const item = data.items.find(i => i.id === production.ingredientId)
  return <StockForm title={"Desfazer produção #" + production.id} online={online} stale={stale} busy={busy} error={error} submit="Desfazer produção" danger
    close={() => close()} save={() => send({ action: "undoProduction", id: production.id, reason })}>
    <strong>{item && quantityText(production.quantity, item.unit)} · {item?.name}</strong>
    <p>Sai do estoque, e os ingredientes voltam.</p>
    <Field label="Motivo" value={reason} update={setReason} />
  </StockForm>
}

export type ProductionOperation = Extract<Operation, { action: "recipe" | "produce" | "undoProduction" }>
export function ProductionDialog({ operation, ...props }: FormProps & { operation: ProductionOperation }) {
  if (operation.action === "recipe") return <RecipeForm {...props} item={operation.item} />
  if (operation.action === "produce") return <ProduceForm {...props} item={operation.item} suggested={operation.batches} />
  return <UndoForm {...props} production={operation.production} />
}

/** Ingredients made in the restaurant, with their recipes and the latest batches. */
export default function StockProduction({ data, stale, open }: { data: Inventory; stale: boolean; open: (operation: ProductionOperation) => void }) {
  const made = data.items.filter(i => i.recipe)
  return <section aria-label="Produção" className="grid grid-cols-[minmax(0,1fr)] gap-4">
    {!made.length && <Empty>Nenhum ingrediente feito na casa.</Empty>}
    {made.map(item => {
      const today = costToday(item, data.items), recipe = item.recipe!
      return <article key={item.id} aria-labelledby={"made-" + item.id} className={card + " gap-3"}>
        <Typography variant="h2" id={"made-" + item.id} className="text-[1.12rem]">{item.name}</Typography>
        <div className={metrics}>
          <span>Saldo<strong>{quantityText(item.onHand, item.unit)}</strong></span>
          <span>Uma receita rende<strong>{quantityText(recipe.yield, item.unit)}</strong></span>
          <span>Custo no estoque<strong>{priceOf(item.unitCost, item.unit)}/{item.unit}</strong></span>
          <span>Custo hoje{today.missing.length ? " parcial" : ""}<strong>{priceOf(today.cost, item.unit)}/{item.unit}</strong></span>
        </div>
        {today.missing.length > 0 && <div className="text-warning">Sem custo: {today.missing.join(", ")}</div>}
        <div className="flex flex-wrap items-start gap-3">
          <Button variant="contained" color="primary" disabled={stale} onClick={() => open({ action: "produce", item })}>Produzir</Button>
          <Button disabled={stale} onClick={() => open({ action: "recipe", item })}>Editar receita</Button>
        </div>
      </article>
    })}
    {data.productions.length > 0 && <>
      <Typography variant="h2" className="text-[1.15rem]">Últimas produções</Typography>
      {data.productions.map(p => {
        const item = data.items.find(i => i.id === p.ingredientId), unit = item?.unit ?? "un"
        return <article key={p.id} aria-label={"Produção #" + p.id} className={card + " gap-1"}>
          <strong>#{p.id} · {item?.name} · {quantityText(p.quantity, unit)}</strong>
          <span className="text-muted">{date(p.createdAt)} · {p.actor} · {batchesText(p.batches)}{p.quantity !== p.expected && " · previsto " + quantityText(p.expected, unit)}</span>
          <span>{money(p.cost)} · {priceOf(p.cost / p.quantity, unit)}/{unit}</span>
          {p.undone ? <span className="text-danger">Desfeita em {date(p.undone.at)} · {p.undone.actor} · {p.undone.reason}</span>
            : <details><summary className={summaryClass}>Mais</summary>
              <Button color="error" disabled={stale} onClick={() => open({ action: "undoProduction", production: p })}>Desfazer produção</Button></details>}
        </article>
      })}
    </>}
  </section>
}
