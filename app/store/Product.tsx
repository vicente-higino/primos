import { useEffect, useRef, useState } from "react"
import type { Group } from "../src/catalog.ts"
import { extraCount, halfKeys, initialChoices, minimumCharge, prepare, removableNames, tapOption, usesHalves, withRemovals, type Choices } from "../src/recipes.ts"
import { normalize } from "../src/search.ts"
import { Icon } from "../src/store/Sketch.tsx"
import { isMark, suggestedLook, type Look } from "../src/store/drawing.ts"
import type { DrawnOption, StoreItem } from "../src/store/model.ts"
import { api, preview, tally } from "./api.ts"
import { loadDraft, saveDraft, type KeptLine } from "./keep.ts"
import { Motion } from "../src/store/Motion.tsx"
import { hasLayers, ItemDrawing, piecesFor, telling } from "./Drawn.tsx"
import { Row } from "./Home.tsx"
import { outOfStock, servedNow } from "./menu.ts"
import { Choice, Empty, Photo, Stepper, Top } from "./parts.tsx"
import { back } from "./route.ts"
import { lineCents, money, newId, useStore } from "./store.ts"

/** What an option adds to the drawing, beside its name. */
const Dots = ({ option, among = [] }: { option: DrawnOption; among?: readonly DrawnOption[] }) => { const [first] = telling(among, option); return first ? <Icon look={first} /> : null }
type Edit = { changes: Choices; change: (next: Choices) => void; prefix: string }
const cents = (price: number) => Math.round(price * 100)
const without = (changes: Choices, keys: string[]) => Object.fromEntries(Object.entries(changes).filter(([k]) => !keys.includes(k)))
const set = (changes: Choices, key: string, value: string | null) => value === null ? without(changes, [key]) : { ...changes, [key]: value }

function Title({ group, note, missing }: { group: Group; note: string; missing: boolean }) {
  return <div className="legend"><h3>{group.label}</h3><span data-missing={missing || undefined}>{missing ? "Escolha para continuar" : note}</span></div>
}

/** Pizza flavours: every one is a button. The price of each half is written, and the sum is the pizza's. */
function Flavours({ group, edit: { changes, change, prefix }, missing }: { group: Group; edit: Edit; missing: boolean }) {
  const [a, b] = halfKeys.map(k => changes[prefix + k] as string | undefined), whole = !!a && a === b, [two, setTwo] = useState(!!a && !!b && a !== b || (!!a !== !!b)), [half, setHalf] = useState(0), [query, setQuery] = useState("")
  const keys = halfKeys.map(k => prefix + k), options = group.options.filter(o => normalize(o.label).includes(normalize(query))), price = (label?: string) => cents(group.options.find(o => o.label === label)?.price ?? 0)
  const pick = (label: string) => {
    if (!two) return change({ ...changes, [keys[0]]: label, [keys[1]]: label })
    change({ ...changes, [keys[half]]: label })
    setHalf(half === 0 && !b ? 1 : half)
  }
  return <fieldset className="group-edit" data-group><Title group={group} note={two ? "2 metades" : "1 sabor"} missing={missing} />
    <div className="switch" role="radiogroup" aria-label="Quantos sabores"><button type="button" role="radio" aria-checked={!two} onClick={() => { setTwo(false); if (a || b) change({ ...changes, [keys[0]]: (a ?? b)!, [keys[1]]: (a ?? b)! }) }}><b>Um sabor</b></button><button type="button" role="radio" aria-checked={two} onClick={() => { setTwo(true); if (whole) { change(without(changes, [keys[1]])); setHalf(1) } }}><b>Meio a meio</b></button></div>
    {two && <div className="halves" role="radiogroup" aria-label="Qual metade">{[a, b].map((label, i) => <button key={i} type="button" role="radio" aria-checked={half === i} onClick={() => setHalf(i)}><small>{i + 1}ª metade</small><b>{label ?? "Escolher"}</b>{label && <span>{money(price(label))}</span>}</button>)}</div>}
    {group.options.length > 10 && <input type="search" className="find" aria-label="Buscar sabor" placeholder="Buscar sabor" value={query} onChange={e => setQuery(e.target.value)} />}
    <div className="flavours" role="radiogroup" aria-label={two ? `Sabor da ${half + 1}ª metade` : "Sabor"}>{options.map(o => { const other = two && [a, b][1 - half] === o.label, on = two ? [a, b][half] === o.label : whole && a === o.label
      return <button key={o.label} type="button" role="radio" aria-checked={on} disabled={o.stockOut || other} onClick={() => pick(o.label)}><b><Dots option={o} among={group.options} />{o.label}</b><small>{o.stockOut ? "Em falta" : other ? "Na outra metade" : two ? money(cents(o.price)) + " a metade" : money(cents(o.price) * 2)}</small></button> })}{!options.length && <p>Nenhum sabor com “{query}”.</p>}</div>
    {a && b && <p className="sum">{whole ? `${a} inteira: ${money(price(a) * 2)}` : `Meia ${a} ${money(price(a))} + meia ${b} ${money(price(b))} = ${money(price(a) + price(b))}`}</p>}
  </fieldset>
}

function Options({ group, edit, missing, absolute }: { group: Group; edit: Edit; missing: boolean; absolute: boolean }) {
  const { changes, change, prefix } = edit, min = group.min ?? 1, max = group.max ?? 1
  if (group.halves) return <Flavours group={group} edit={edit} missing={missing} />
  const cost = (value: number) => value ? (absolute ? "" : "+ ") + money(cents(value)) : ""
  if (max === 1) {
    const key = prefix + group.label, value = changes[key] ?? group.defaultLabel ?? (min === 1 && group.options.length === 1 ? group.options[0].label : undefined)
    return <fieldset className="group-edit" data-group role="radiogroup" aria-label={group.label}><Title group={group} note={min ? "Obrigatório" : "Opcional"} missing={missing} />
      {group.options.map(o => <Choice key={o.label} on={value === o.label} label={o.label} detail={o.stockOut ? "Em falta" : cost(o.price)} disabled={o.stockOut} pick={() => change(set(changes, key, value === o.label && !min && !group.defaultLabel ? null : o.label))} />)}</fieldset>
  }
  const total = group.options.reduce((n, o) => n + Number(changes[prefix + "#" + o.id] ?? 0), 0), repeat = group.extraPrice !== undefined, fee = group.extraPrice ?? 0
  const note = [min === max ? `Escolha ${min}` : min ? `De ${min} a ${max}` : `Até ${max}`, repeat && min > 0 && max > min && (fee ? `${min} ${min === 1 ? "incluído" : "incluídos"}, depois + ${money(cents(fee))} cada` : `${min} incluídos`)].filter(Boolean).join(" · ")
  return <fieldset className="group-edit" data-group aria-label={group.label}><Title group={group} note={`${note} · ${total} de ${max}`} missing={missing} />
    {group.options.map(o => { const key = prefix + "#" + o.id, n = Number(changes[key] ?? 0), tap = tapOption(group, o, changes, prefix)
      const take = () => { if (tap.units) change({ ...without(changes, [...tap.units.keys()]), ...Object.fromEntries([...tap.units].filter(([, units]) => units).map(([k, units]) => [k, String(units)])) }) }
      return repeat ? <div key={o.id} className="choice count" data-on={n > 0 || undefined}><button type="button" className="take" aria-label={(tap.adds ? "Mais 1 · " : "Trocar para ") + o.label} disabled={o.stockOut || !tap.units} onClick={take}><span className="grow">{o.label}</span><span className="detail">{o.stockOut ? "Em falta" : cost(o.price)}</span></button><Stepper name={o.label} value={n} min={0} max={o.stockOut ? n : n + max - total} change={v => change(set(changes, key, v ? String(v) : null))} /></div>
        : <Choice key={o.id} multiple on={n > 0} label={o.label} detail={o.stockOut ? "Em falta" : cost(o.price)} disabled={o.stockOut || (!n && total >= max)} pick={() => change(set(changes, key, n ? null : "1"))} /> })}</fieldset>
}

function Editor({ item, edit, lacking }: { item: StoreItem; edit: Edit; lacking: (label: string) => boolean }) {
  const { changes, change, prefix } = edit, own = Object.fromEntries(Object.entries(changes).flatMap(([k, v]) => k.startsWith(prefix) ? [[k.slice(prefix.length), v]] : []))
  const names = removableNames(item, own), halves = usesHalves(item), extras = item.extras, used = extras.reduce((n, e) => { const v = own["+" + e.label]; try { return n + (v ? extraCount(item, v) : 0) } catch { return n } }, 0)
  const looks = new Map<string, Look>(item.drawing ? names.map(n => [n, [...item.drawing!.pieces, ...[...item.groups.flatMap(g => g.options), ...item.extras].flatMap((o: DrawnOption) => o.look ?? [])].find(p => p.name === n) ?? suggestedLook(n)]) : [])
  return <>
    {item.groups.map(g => <Options key={g.label} group={g} edit={edit} missing={lacking(g.label)} absolute={!item.base && !prefix} />)}
    {names.length > 0 && <fieldset className="group-edit"><div className="legend"><h3>Vem com</h3><span>{names.some(n => own["-" + n]) ? names.filter(n => own["-" + n]).length + (names.filter(n => own["-" + n]).length === 1 ? " retirado" : " retirados") : "Toque para tirar"}</span></div>
      <div className="pills with">{names.map(n => { const gone = !!item.missing?.includes(n), off = !!own["-" + n] || gone; return <button key={n} type="button" role="checkbox" aria-checked={off} aria-label={"Sem " + n.toLowerCase() + (gone ? ", em falta hoje" : "")} disabled={gone} onClick={() => change(set(changes, prefix + "-" + n, own["-" + n] ? null : "remove"))}>{looks.get(n) && <Icon look={looks.get(n)!} />}<span>{n}</span>{gone && <small>em falta</small>}</button> })}</div></fieldset>}
    {extras.length > 0 && <details className="group-edit" open={used > 0 || undefined}><summary><h3>Adicionais</h3><span>{used ? used + " de " : "Até "}{item.limit}</span></summary>{extras.map(e => { const key = prefix + "+" + e.label, value = own["+" + e.label]
      if (!halves) return <div key={e.label} className="choice count" data-on={!!value || undefined}><button type="button" className="take" tabIndex={-1} aria-label={"Mais 1 · " + e.label} disabled={e.stockOut || used >= item.limit} onClick={() => change(set(changes, key, String(Number(value ?? 0) + 1)))}><span className="grow named"><Dots option={e} />{e.label}</span><span className="detail">{e.stockOut ? "Em falta" : "+ " + money(cents(e.price))}</span></button><Stepper name={e.label} value={Number(value ?? 0)} min={0} max={e.stockOut ? Number(value ?? 0) : Number(value ?? 0) + item.limit - used} change={v => change(set(changes, key, v ? String(v) : null))} /></div>
      return <div key={e.label} className="extra"><span className="grow"><b>{e.label}</b> <span className="detail">{e.stockOut ? "Em falta" : `${money(cents(e.price))} a metade`}</span></span><div className="pills" role="radiogroup" aria-label={e.label}>{["", "inteira", ...halfKeys].map(v => <button key={v} type="button" role="radio" aria-checked={(value ?? "") === v} disabled={!!v && (e.stockOut || (v !== value && used - (value ? extraCount(item, value) : 0) + (v === "inteira" ? 2 : 1) > item.limit))} onClick={() => change(set(changes, key, v || null))}>{v || "Sem"}</button>)}</div></div> })}</details>}
  </>
}

/** Choices that no longer exist are left out, so an old draft or favourite opens with what still can be made. */
export function keepValid(item: StoreItem, changes: Choices, items: StoreItem[]) {
  let kept: Choices = {}
  for (const [key, value] of Object.entries(changes)) try { prepare(item, { ...kept, [key]: value }, true, items); kept = { ...kept, [key]: value } } catch { /* Gone from the menu. */ }
  return kept
}

export default function Product({ id, editing, saved }: { id: string; editing?: KeptLine; saved?: { changes: Choices; notes: string } }) {
  const { view, now, kind, change, add, say, liked, like, account, setAccount, totem } = useStore(), item = view.items.find(i => i.id === id && !i.inside), key = editing ? "linha-" + editing.id : id
  const [draft] = useState(() => loadDraft(key)), start = draft ?? editing ?? (saved && { ...saved, quantity: 1 })
  const [changes, setChanges] = useState<Choices>(() => item ? { ...(start ? {} : initialChoices(item, view.items)), ...keepValid(item, start?.changes ?? {}, view.items) } : {}), [quantity, setQuantity] = useState(start?.quantity ?? 1), [notes, setNotes] = useState(start?.notes ?? ""), [tried, setTried] = useState(false), [face, setFace] = useState<"photo" | "drawing">("photo"), page = useRef<HTMLDivElement>(null), [shot, setShot] = useState(0)
  useEffect(() => { saveDraft(key, { changes, quantity, notes }) }, [key, changes, quantity, notes])
  useEffect(() => { if (item) tally("product", item.id, true) }, [item])
  if (!item) return <><Top title="Produto não encontrado" /><Empty title="Este produto saiu do cardápio" replace /></>
  const gone = (item.missing ?? []).filter(n => !changes["-" + n]), full = withRemovals(changes, item.missing), prepared = (() => { try { return prepare(item, full, true, view.items) } catch { return null } })()
  const unit = prepared ? cents(prepared.price) : 0, missing = prepared?.missing ?? [], out = outOfStock(item), blocked = out || !servedNow(item, now)
  const parts = (item.components ?? []).flatMap(c => { const child = view.items.find(i => i.id === c.productId); return child ? [{ child, quantity: c.quantity }] : [] }), editable = parts.filter(({ child }) => child.groups.length || child.extras.length || child.removable.length)
  const lacking = (name?: string) => (label: string) => tried && missing.includes(name ? name + " · " + label : label)
  const finish = () => {
    if (missing.length) { setTried(true); requestAnimationFrame(() => { const first = page.current?.querySelector("[data-missing]")?.closest("[data-group]"); first?.scrollIntoView({ block: "center" }); first?.querySelector<HTMLElement>("button:not(:disabled), input")?.focus({ preventScroll: true }) }); return }
    const line: KeptLine = { id: editing?.id ?? newId(), productId: item.id, name: item.name, quantity, changes: full, notes: notes.trim(), cents: unit, ...(editing?.noted ? { noted: true } : {}) }
    saveDraft(key, null)
    if (editing) { change(cart => ({ lines: cart.lines.map(l => l.id === line.id ? line : l) })); back("/carrinho") } else { add(line); tally("add", item.id); say(item.name + (totem ? " no pedido" : " no carrinho")); back() }
  }
  // From the first change on, the drawing shows what the photo cannot.
  const alter = (next: Choices) => { setChanges(next); setFace("drawing") }
  const favorite = liked.includes(item.id) || !!account?.favorites.some(f => f.productId === item.id && !Object.keys(f.changes).length)
  const keep = async () => { if (!account) return; try { setAccount(await api("account/save", { favorites: [{ id: newId(), productId: item.id, name: item.name, changes: full, notes: notes.trim() }, ...account.favorites].slice(0, 60) })); say("Combinação salva na sua conta") } catch (error) { say((error as Error).message) } }
  const suggestions = editing ? [] : (item.suggest ?? []).flatMap(s => view.items.find(i => i.id === s && !outOfStock(i)) ?? [])
  return <div ref={page} className="product">
    <Top title={item.name}>{!totem && <button type="button" className="icon" aria-pressed={favorite} aria-label="Favorito" onClick={() => like(item.id)}><svg viewBox="0 0 24 24" aria-hidden="true" data-fill={favorite || undefined}><path d="M12 20S4 15 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z" /></svg></button>}</Top>
    <div className="sides">
      {(!!item.pictures?.length || item.drawing) && <Shown item={item} changes={full} shot={shot} setShot={setShot} face={item.pictures?.length ? item.drawing ? face : "photo" : "drawing"} setFace={setFace} />}
    <main>
      {item.description && <p className="lead">{item.description}</p>}
      {!!item.labels?.length && <p className="tags">{item.labels.map(l => <span key={l}>{l}</span>)}</p>}
      {gone.length > 0 && <p className="notice warn">Hoje vai sem {gone.join(", ").toLowerCase()}, que está em falta.</p>}
      {out && <p className="notice bad">Em falta hoje.</p>}{!out && blocked && <p className="notice warn">Este item não é servido agora.</p>}{kind && item.not?.includes(kind) && <p className="notice warn">{totem ? "Só para comer aqui." : `Não é vendido para ${kind === "delivery" ? "entrega" : "retirada"}.`}</p>}
      {parts.length > 0 && <><h2>O combo leva</h2><ol className="parts">{parts.map(({ child, quantity: n }) => { const pending = missing.filter(m => m.startsWith(child.name + " · ")).length; return <li key={child.id}><span>{n > 1 && n + "× "}{child.name}</span>{editable.some(e => e.child === child) && <span data-missing={pending || undefined}>{pending ? `${pending} ${pending === 1 ? "escolha" : "escolhas"}` : "Pronto"}</span>}</li> })}</ol></>}
      <Editor item={item} edit={{ changes, change: alter, prefix: "" }} lacking={lacking()} />
      {editable.map(({ child }) => <section key={child.id} className="part"><h2>{child.name}</h2><Editor item={child} edit={{ changes, change: alter, prefix: "@" + child.id + ":" }} lacking={lacking(child.name)} /></section>)}
      {editing?.noted && <p className="hint">A observação que você mandou no WhatsApp continua valendo.</p>}
      <label className="field"><span>Observação para este item</span><input value={notes} maxLength={140} onChange={e => setNotes(e.target.value)} enterKeyHint="done" /></label>
      {account && !preview && Object.keys(changes).length > 0 && <button type="button" className="plain" onClick={() => void keep()}>Salvar esta combinação na minha conta</button>}
      {suggestions.length > 0 && <Suggested items={suggestions} />}
    </main></div>
    <footer className="action"><Stepper name={item.name} value={quantity} change={setQuantity} /><button type="button" className="button primary" disabled={blocked || !prepared} onClick={finish}>{editing ? "Salvar" : totem ? "Adicionar ao pedido" : "Adicionar ao carrinho"} · {money(unit * quantity)}</button></footer>
  </div>
}
/** What is being ordered, kept in sight while it is changed: the photo, or the drawing with each choice made so far. */
function Shown({ item, changes, shot, setShot, face, setFace }: { item: StoreItem; changes: Choices; shot: number; setShot: (n: number) => void; face: "photo" | "drawing"; setFace: (f: "photo" | "drawing") => void }) {
  const photos = item.pictures ?? [], live = hasLayers(item) || !!item.components?.length, small = face === "drawing" && item.drawing?.figure === "stack" ? piecesFor(item, changes).filter(p => isMark(p.as)) : []
  const [seen, setSeen] = useState(false)
  useEffect(() => { const later = setTimeout(() => setSeen(true)); return () => clearTimeout(later) }, [])
  return <Motion value={seen}><figure className="shown" data-live={live || undefined}>
    {face === "photo" ? <Photo picture={photos[Math.min(shot, photos.length - 1)]} sizes="(min-width: 900px) 540px, 100vw" eager /> : <div className="tile"><ItemDrawing item={item} changes={changes} />{small.length > 0 && <span className="around" aria-hidden="true">{small.slice(0, 10).map((p, i) => <Icon key={i} look={p} />)}</span>}</div>}
    <div className="faces">{photos.length > 0 && item.drawing && live && <div role="group" aria-label="Como ver">{([["photo", "Foto"], ["drawing", "Desenho"]] as const).map(([f, label]) => <button key={f} type="button" aria-pressed={face === f} onClick={() => setFace(f)}>{label}</button>)}</div>}
      {face === "photo" && photos.length > 1 && <div role="group" aria-label="Fotos">{photos.map((p, i) => <button key={p.id} type="button" aria-pressed={shot === i} aria-label={"Foto " + (i + 1)} onClick={() => setShot(i)}>{i + 1}</button>)}</div>}</div>
  </figure></Motion>
}
function Suggested({ items }: { items: StoreItem[] }) {
  useEffect(() => { tally("suggest", "", true) }, [])
  return <section onClickCapture={() => tally("suggested")}><h2>Vai bem com</h2>{items.map(i => <Row key={i.id} item={i} />)}</section>
}
export const priceOf = (item: StoreItem | undefined, line: KeptLine, items: StoreItem[]) => item ? lineCents(item, line.changes, items) : null
export const included = minimumCharge
