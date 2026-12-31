import { useState } from "react"
import Button from "@mui/material/Button"
import { Dialog, Panel } from "../financial/parts"
import { matchesAll, searchTerms } from "../search"
import { managementRow, rowActions } from "../styles"
import { ChoiceGroup, Empty, Field } from "../ui"
import { Pizza } from "./Pizza"
import { Stack } from "./Sandwich"
import { HotDog } from "./HotDog"
import { Drawing, Icon } from "./Sketch"
import { colourless, drawingOf, figures, isBread, isLayer, layers, layersOf, lookOf, marks, suggestedFigure, topOf, toppedLook, tops, type Drawable, type DrawingConfig, type Figure, type FigureChoice, type Look, type Top, fromRecipe } from "./drawing"
import { SaveBar, Tick, useEdit, type SectionProps } from "./StorePanel"

const Color = ({ label, value, change }: { label: string; value: string; change: (c: string) => void }) => <label className="grid gap-1 font-semibold">{label}<input type="color" className="h-12 w-24 cursor-pointer rounded-md border border-solid border-rule bg-white p-1" value={value} onChange={e => change(e.target.value)} /></label>
const tile = "flex h-36 w-36 shrink-0 items-end justify-center overflow-hidden [&>svg]:h-full [&>svg]:w-full rounded-xl border-0 border-b-8 border-solid border-ink bg-[#dcebf5] px-3 pt-3"

/** Both halves with the same flavour. */
const sampled = (parts: NonNullable<Drawable["sample"]>, config: DrawingConfig) => { const looks = parts.map(p => toppedLook(p, config)); return [looks, looks] }
/** The product as the store would draw it with what is on screen now, saved or not. */
export function FigurePreview({ item, config, chosen, order }: { item: Drawable; config: DrawingConfig; chosen: FigureChoice | undefined; order?: readonly number[] }) {
  const drawing = drawingOf(item, { ...config, on: true }, chosen, 0, order)
  // The store knows what the customer chose. Here the usual choice is shown in its place.
  const pieces = drawing?.figure === "stack" && item.choices?.length ? [...drawing.pieces.filter(p => isBread(p.as) || !isLayer(p.as) && p.as !== "none"), ...layersOf(item, config, "stack", order).map(r => r.piece)] : drawing?.pieces
  return <div className={tile} role="img" aria-label={drawing ? "Desenho de " + item.name : "Sem desenho"}>{drawing ? <Drawing drawing={drawing} pieces={pieces} halves={drawing.figure === "disc" && item.sample ? sampled(item.sample, config) : undefined} /> : null}</div>
}
/** Every layer as it is drawn, the highest first. */
function LayerOrder({ item, config, figure, order, change }: { item: Drawable; config: DrawingConfig; figure: Figure; order: number[] | undefined; change: (order: number[] | undefined) => void }) {
  const rows = layersOf(item, config, figure, order).toReversed(), seen = new Map<number, number>()
  // Two equal layers side by side have nothing to change.
  const can = (i: number, by: number) => rows[i + by]?.level === rows[i].level && rows[i + by].id !== rows[i].id
  if (rows.length < 2) return null
  const swap = (i: number, by: number) => { const next = [...rows]; [next[i], next[i + by]] = [next[i + by], next[i]]; change(next.toReversed().map(r => r.id).filter(id => id >= 0)) }
  return <section aria-label="Ordem das camadas" className="grid min-w-0 flex-1 basis-72 gap-2"><b>Camadas, de cima para baixo</b>
    <ol className="m-0 list-none p-0">{rows.map((r, i) => { const nth = (seen.get(r.id) ?? 0) + 1, name = rows.filter(x => x.id === r.id).length > 1 ? `${r.name} ${nth}` : r.name; seen.set(r.id, nth)
      return <li key={r.id + ":" + nth} className={managementRow}><span className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#dcebf5]"><Icon look={r.piece} /></span><b className="min-w-0 break-words">{name}</b></span>
        <span className="flex gap-2"><Button className="min-h-12 min-w-12" aria-label={"Subir " + name} disabled={!can(i, -1)} onClick={() => swap(i, -1)}>↑</Button><Button className="min-h-12 min-w-12" aria-label={"Descer " + name} disabled={!can(i, 1)} onClick={() => swap(i, 1)}>↓</Button></span></li> })}</ol>
    {!!order?.length && <div><Button onClick={() => change(undefined)}>Usar a ordem automática</Button></div>}</section>
}
/** The kind of drawing of a product or a category. Automatic keeps following the recipe. */
export function FigureField({ item, config, value, inherited, change, order, reorder }: { order?: number[]; /** Only for a product: its layers can change places. */ reorder?: (order: number[] | undefined) => void; item?: Drawable; config: DrawingConfig; value: FigureChoice | undefined; /** What the category says. */ inherited?: FigureChoice; change: (next: FigureChoice | undefined) => void }) {
  const usual = item ? inherited ?? suggestedFigure(item, config) : undefined, plain = value && !colourless(value.figure), figure = value?.figure ?? usual?.figure
  return <section className="grid gap-3"><ChoiceGroup label="Desenho" value={value?.figure ?? "auto"} change={(f: Figure | "auto") => change(f === "auto" ? undefined : { figure: f, ...(colourless(f) ? {} : { color: value?.color ?? (usual && "color" in usual ? usual.color : undefined) ?? "#c3261b" }) })}
    options={[["auto", "Automático", usual ? { detail: item?.combo && usual.figure === "plate" ? "Itens do combo" : figures[usual.figure] } : undefined], ...(Object.keys(figures) as Figure[]).map(f => [f, figures[f]] as const)]} />
    <div className="flex flex-wrap items-start gap-4">{item && !(item.combo && figure === "plate") && <FigurePreview item={item} config={config} chosen={value ?? inherited} order={order} />}{item && reorder && figure && fromRecipe(figure) && <LayerOrder item={item} config={config} figure={figure} order={order} change={reorder} />}{plain && <Color label="Cor" value={value.color ?? "#c3261b"} change={color => change({ ...value, color })} />}</div></section>
}

const example = (look: Look) => { const looks: Look[] = [{ as: "drop", color: "#c8281e", top: "sauce" }, ...(look.top === "cover" || look.top === "dollops" ? [] : [{ as: "sheet", color: "#ffc629", top: "cover" } as const]), look]; return [looks, looks] }
function LookForm({ name, start, usual, top, save, close }: { name: string; /** Its shape on a pizza while nobody chose one. Missing where no pizza is sold. */ top?: Top; start: Look | undefined; usual: Look; save: (look: Look | undefined) => void; close: () => void }) {
  const [own, setOwn] = useState(start), look = own ?? usual, set = (next: Partial<Look>) => setOwn({ ...look, ...next })
  return <Dialog title={name} close={close}><div className="grid gap-5">
    <ChoiceGroup label="No sanduíche, como camada" compact value={isLayer(look.as) ? look.as : ""} change={as => set({ as })} options={(Object.keys(layers) as (keyof typeof layers)[]).map(k => [k, layers[k]] as const)} />
    <ChoiceGroup label="Ao lado, como ícone" compact value={look.as in marks ? look.as as keyof typeof marks : ""} change={as => set({ as })} options={(Object.keys(marks) as (keyof typeof marks)[]).map(k => [k, marks[k]] as const)} />
    {top && <ChoiceGroup label="Na pizza" compact value={look.top ?? top} change={t => set({ top: t })} options={(Object.keys(tops) as Top[]).map(k => [k, tops[k]] as const)} />}
    <ChoiceGroup label="Na loja" value={look.as === "none" ? "none" : "shown"} change={v => set({ as: v === "none" ? "none" : usual.as === "none" ? "dot" : usual.as })} options={[["shown", "Aparece"], ["none", "Não aparece"]]} />
    <div className="flex flex-wrap items-end gap-4"><div className={tile} aria-hidden="true">{look.as === "long" ? <HotDog color={look.color} pieces={[look, { as: "links", color: "#c9583f" }]} /> : isLayer(look.as) ? <Stack color="#f29a38" room={70} pieces={isBread(look.as) ? [look] : [look, look]} /> : <span className="grid h-full w-full place-items-center [&_svg]:h-16 [&_svg]:w-16"><Icon look={look} /></span>}</div>{top && look.as !== "none" && <div className={tile} aria-hidden="true"><Pizza color="#f29a38" scale={1} halves={example({ ...look, top: look.top ?? top })} /></div>}<Color label="Cor" value={look.color} change={color => set({ color })} /></div>
    <div className={rowActions}><Button onClick={close}>Voltar</Button>{own && <Button onClick={() => setOwn(undefined)}>Usar o automático</Button>}<Button variant="contained" color="primary" onClick={() => save(own)}>Aplicar</Button></div></div></Dialog>
}
export function DrawingsPanel({ data, save, busy, error }: SectionProps) {
  const { value: { drawings }, set, changed } = useEdit({ drawings: data.draft.drawings }), [query, setQuery] = useState(""), [editing, setEditing] = useState<StoreIngredient>(), put = (next: Partial<DrawingConfig>) => set({ drawings: { ...drawings, ...next } })
  const terms = searchTerms(query), rows = data.ingredients.filter(i => !terms.length || matchesAll([i.name], terms)), of = (i: StoreIngredient) => lookOf({ name: i.name, ingredientId: i.id }, drawings)
  const samples = data.products.filter(p => p.availability !== "archived" && fromRecipe((data.draft.products[p.id]?.drawing ?? suggestedFigure(p, drawings)).figure)).sort((a, b) => b.parts.length - a.parts.length).slice(0, 4), pizza = data.products.find(p => p.availability !== "archived" && p.sample && (data.draft.products[p.id]?.drawing ?? suggestedFigure(p, drawings)).figure === "disc")
  const use = (id: number, look: Look | undefined) => { const looks = { ...drawings.looks }; if (look) looks[id] = look; else delete looks[id]; put({ looks }) }
  return <Panel title="Desenhos"><div className="grid gap-5"><Tick label="Desenhar os produtos sem foto" on={drawings.on} change={on => put({ on })} />
    {drawings.on && <>{(samples.length > 0 || pizza) && <div className="flex flex-wrap gap-3">{[...samples, ...(pizza ? [pizza] : [])].map(p => <figure key={p.id} className="m-0 grid gap-1"><FigurePreview item={p} config={drawings} chosen={data.draft.products[p.id]?.drawing} order={data.draft.products[p.id]?.layers} /><figcaption className="max-w-36 font-semibold">{p.name}</figcaption></figure>)}</div>}
      <section aria-label="Ingredientes" className="grid gap-2"><Field label="Buscar ingrediente" type="search" value={query} onChange={e => setQuery(e.target.value)} />
        {!rows.length && <Empty>Nenhum ingrediente encontrado.</Empty>}
        <div>{rows.map(i => { const look = of(i), own = drawings.looks[i.id]; return <div key={i.id} className={managementRow}><span className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#dcebf5]"><Icon look={look} /></span><span><b>{i.name}</b><small className="block">{look.as === "none" ? "Não aparece" : isLayer(look.as) ? "Camada · " + layers[look.as] : "Ícone · " + marks[look.as as keyof typeof marks]}{!own && " · automático"}</small></span></span><Button aria-label={"Editar " + i.name} onClick={() => setEditing(i)}>Editar</Button></div> })}</div></section></>}</div>
    <SaveBar changed={changed} busy={busy} error={error} save={() => save("products", { drawings })} />
    {editing && <LookForm name={editing.name} start={drawings.looks[editing.id]} top={pizza && (topOf({ name: editing.name }, { on: true, looks: {} }) ?? "grains")} usual={lookOf({ name: editing.name }, { on: true, looks: {} })} close={() => setEditing(undefined)} save={look => { use(editing.id, look); setEditing(undefined) }} />}</Panel>
}
type StoreIngredient = SectionProps["data"]["ingredients"][number]
