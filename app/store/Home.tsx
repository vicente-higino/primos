import { linked } from "./linked.ts"
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { findProducts } from "../src/productSearch.ts"
import { kindLabels, type OrderKind } from "../src/store/config.ts"
import { slug } from "../src/store/slug.ts"
import { fromRecipe, isLayer } from "../src/store/drawing.ts"
import type { StoreItem } from "../src/store/model.ts"
import { tally } from "./api.ts"
import { hasLayers, partsDrawn, Picture, QuickAdd } from "./Drawn.tsx"
import { InstallInvite } from "./Install.tsx"
import { addSearch, loadSearches } from "./keep.ts"
import { outOfStock, servedNow } from "./menu.ts"
import { Link, Notice, Photo } from "./parts.tsx"
import { money, serviceLabels, startingPrice, statusText, useStore } from "./store.ts"

const shown = (item: StoreItem) => !!item.pictures?.length || !!item.drawing
/** What a customer reads about a product, the same in a line and in a card. */
function Words({ item, level }: { item: StoreItem; level: 3 | 4 }) {
  const { now, kind, liked, totem } = useStore(), { cents, varies } = startingPrice(item), out = outOfStock(item), later = !servedNow(item, now), not = kind && item.not?.includes(kind), Name = level === 3 ? "h3" : "h4"
  // Without a description, what the customer may leave out says what is in it.
  const about = item.description || (item.drawing && fromRecipe(item.drawing.figure) ? [...new Set(item.drawing.pieces.flatMap(p => p.name && isLayer(p.as) ? [p.name.toLowerCase()] : []))].slice(0, 5).join(", ").replace(/, ([^,]*)$/, " e $1").replace(/^./, c => c.toUpperCase()) : "")
  return <span className="text"><span className="line"><Name>{item.name}{liked.includes(item.id) && <span className="heart" aria-label="favorito"> ♥</span>}</Name><span className="dots" aria-hidden="true" /><span className="price">{varies && <small>a partir de </small>}{money(cents)}</span></span>
    {about && <span className="about">{about}</span>}
    {(out || later || not || item.labels?.length) ? <span className="tags">{out ? <b>Em falta hoje</b> : later ? <b>Fora do horário deste item</b> : not ? <b>{totem ? "Só para comer aqui" : "Não vai para " + kindLabels[kind].toLowerCase()}</b> : null}{item.labels?.map(l => <span key={l}>{l}</span>)}</span> : null}</span>
}
/** One line of the menu. Without a photo or a drawing, name and price meet over a dotted rule, as on paper. */
export function Row({ item, level = 3 }: { item: StoreItem; level?: 3 | 4 }) {
  return <div className="entry"><Link to={"/p/" + item.id} className="row" data-photo={shown(item)} aria-disabled={outOfStock(item) || undefined}><Words item={item} level={level} /><Picture item={item} sizes="112px" /></Link><QuickAdd item={item} /></div>
}
/** The picture leads. The words come first for a screen reader, and below it for the eye. */
function Card({ item }: { item: StoreItem }) {
  const { view } = useStore(), wide = !item.pictures?.length && partsDrawn(item, view.items).length > 1
  return <div className="entry card" data-wide={wide || undefined}><Link to={"/p/" + item.id} aria-disabled={outOfStock(item) || undefined}><Words item={item} level={3} /><Picture item={item} sizes="(min-width: 760px) 260px, 50vw" /></Link><QuickAdd item={item} /></div>
}
/** Cards where the picture says something: a photo, or a drawing made from the recipe. A bottle needs only a line. */
function Items({ items }: { items: StoreItem[] }) {
  const cards = items.filter(i => i.pictures?.length || hasLayers(i) || (i.components?.length && i.drawing)).length * 2 > items.length
  return cards ? <div className="cards">{items.map(i => <Card key={i.id} item={i} />)}</div> : <div className="rows">{items.map(i => <Row key={i.id} item={i} />)}</div>
}
/** The first thing seen: the cover, or the product the restaurant puts forward. */
function Hero({ item }: { item: StoreItem | undefined }) {
  const { view } = useStore()
  if (!view.cover && !(item && shown(item))) return null
  return <div className="hero" data-photo={!!view.cover || !!item?.pictures?.length || undefined}>
    {view.cover ? <Photo picture={view.cover} sizes="100vw" eager /> : <Picture item={item!} sizes="100vw" eager room={20} />}
    {item && <div className="offer"><Link to={"/p/" + item.id}><b>{item.name}</b><span>{item.description || (hasLayers(item) && item.removable.length ? "Tire o que não quiser" : "Ver detalhes")}</span></Link><QuickAdd item={item}>+ {money(startingPrice(item).cents)}</QuickAdd></div>}
  </div>
}

export function KindSwitch() {
  const { view, kind, change, table, kept, totem } = useStore()
  if (totem) return <div className="switch" role="radiogroup" aria-label="Onde vai comer">{(["table", "pickup"] as const).map(k => <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => change({ kind: k })}><b>{serviceLabels[k]}</b></button>)}</div>
  const kinds = (["delivery", "pickup"] as OrderKind[]).filter(k => view.kinds[k])
  if (table) return <p className="where"><b>Mesa {table.table}</b></p>
  if (kinds.length < 2) return null
  return <div className="switch" role="radiogroup" aria-label="Como você quer receber">{kinds.map(k => { const [low, high] = k === "delivery" ? view.estimate.delivery ?? [0, 0] : [view.estimate.pickup, view.estimate.pickup]
    return <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => change({ kind: k })}><b>{kindLabels[k]}</b><small>{kept || !view.kinds[k]!.now ? "indisponível agora" : (low === high ? low : low + "–" + high) + " min"}</small></button> })}</div>
}

const noFilter = { offers: false, now: false, max: 0, label: "" }
export default function Home({ category }: { category?: string }) {
  const { view, now, kind, liked, account, kept, table, totem } = useStore(), [query, setQuery] = useState(""), [filter, setFilter] = useState(noFilter), [showFilters, setShowFilters] = useState(false), field = useRef<HTMLInputElement>(null)
  const status = statusText(view, now, kept), listed = useMemo(() => view.items.filter(i => !i.inside), [view])
  const searchable = useMemo(() => listed.map(i => ({ ...i, category: [i.category, i.aliases, i.description].filter(Boolean).join(" ") })), [listed])
  const passes = (i: StoreItem) => (!filter.now || (!outOfStock(i) && servedNow(i, now) && !(kind && i.not?.includes(kind)))) && (!filter.max || startingPrice(i).cents <= filter.max) && (!filter.label || i.labels?.includes(filter.label))
  const found = query.trim().length > 1 ? findProducts(searchable, query).flatMap(f => { const item = listed.find(i => i.id === f.item.id)!; return passes(item) ? [item] : [] }) : null
  const counted = useRef("")
  useEffect(() => {
    if (!found || counted.current === query) return
    const timer = setTimeout(() => { counted.current = query; tally(found.length ? "search" : "nothing", query); if (found.length) addSearch(query.trim()) }, 1_500)
    return () => clearTimeout(timer)
  }, [query, found])
  useEffect(() => { document.title = view.name; tally("menu", "", true) }, [view.name])
  const pick = (ids: string[]) => ids.flatMap(id => listed.find(i => i.id === id && !outOfStock(i)) ?? []), popular = pick(view.popular).slice(0, 6), featured = listed.filter(i => i.featured && !outOfStock(i)), favorites = pick([...new Set([...account?.favorites.map(f => f.productId) ?? [], ...liked])])
  const star = featured[0] ?? popular[0] ?? listed.find(i => hasLayers(i) && !outOfStock(i)) ?? listed.find(i => !outOfStock(i))
  const sections = view.categories.map(c => ({ ...c, id: slug(c.name), items: listed.filter(i => i.category === c.name && passes(i)) })).filter(c => c.items.length)
  const labels = [...new Set(listed.flatMap(i => i.labels ?? []))], filtering = filter.now || !!filter.max || !!filter.label
  // The category under the header is the one marked in the bar.
  const [active, setActive] = useState(category ?? sections[0]?.id), bar = useRef<HTMLElement>(null), jumping = useRef(0)
  useEffect(() => {
    const read = () => { if (Date.now() < jumping.current) return; const top = (bar.current?.getBoundingClientRect().bottom ?? 0) + 24, current = sections.findLast(s => (document.getElementById(s.id)?.getBoundingClientRect().top ?? 1e9) <= top) ?? sections[0]; if (current) setActive(current.id) }
    addEventListener("scroll", read, { passive: true }); return () => removeEventListener("scroll", read)
  })
  // Only the bar slides. scrollIntoView would also move the page, back under the finger of whoever is scrolling it.
  useEffect(() => { const button = bar.current?.querySelector<HTMLElement>('[aria-current="true"]'), row = button?.parentElement; if (button && row) row.scrollLeft += button.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - button.offsetWidth) / 2 }, [active])
  const jump = (id: string) => { jumping.current = Date.now() + 700; setActive(id); const target = document.getElementById(id); if (target) { scrollTo({ top: target.getBoundingClientRect().top + scrollY - (bar.current?.offsetHeight ?? 0) - 8 }); target.querySelector("h2")?.focus({ preventScroll: true }) } }
  useEffect(() => { if (category) requestAnimationFrame(() => jump(category)) }, [category]) // eslint-disable-line react-hooks/exhaustive-deps
  const recent = loadSearches()
  return <>
    <header className="masthead">
      <div className="identity">{view.logo && <Photo picture={view.logo} sizes="72px" eager className="logo" />}<div><h1>{view.name}</h1>{view.description && <p>{view.description}</p>}</div>{totem ? <button type="button" className="button" onClick={totem.leave}>Cancelar</button> : !linked && <Link to="/conta" className="icon" aria-label="Minha conta e pedidos"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1-5 4-7 8-7s7 2 8 7" /></svg></Link>}</div>
      {!totem && <p className="status" data-open={status.open}><b>{status.text}</b> {status.detail} <Link to="/sobre">Horários e contato</Link></p>}
    </header>
    {!found && !category && <Hero item={star} />}
    {view.announcement && <Notice>{view.announcement}</Notice>}
    {!table && !kept && !totem && !linked && <InstallInvite />}
    <KindSwitch />
    {kind === "delivery" && view.feeCents && <p className="fees">Entrega {view.feeCents[0] === view.feeCents[1] ? view.feeCents[0] ? money(view.feeCents[0]) : "grátis" : `de ${money(view.feeCents[0])} a ${money(view.feeCents[1])}, conforme o endereço`}{view.minimumCents > 0 && ` · pedido mínimo ${money(view.minimumCents)}`}</p>}
    {view.offers.length > 0 && <section className="offers" aria-label="Promoções">{view.offers.map(o => <p key={o.name}><b>{o.name}</b> {o.text}</p>)}</section>}
    {view.banners.map((b, i) => <Link key={i} to={b.path} className="banner"><Photo picture={b.picture} sizes="(min-width: 900px) 900px, 100vw" />{b.title && <b>{b.title}</b>}</Link>)}
    <nav className="bar" ref={bar} aria-label="Cardápio">
      <div className="search" role="search"><input ref={field} type="search" inputMode="search" enterKeyHint="search" autoComplete="off" aria-label="Buscar no cardápio" placeholder="Buscar no cardápio" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur() }} />{query && <button type="button" className="clear" aria-label="Limpar busca" onClick={() => { setQuery(""); field.current?.focus() }}>×</button>}<button type="button" className="plain" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filtros{filtering ? " ·" : ""}</button></div>
      {!found && <div className="tabs">{sections.map(s => <button key={s.id} type="button" aria-current={active === s.id} onClick={() => jump(s.id)}>{s.name}</button>)}</div>}
    </nav>
    {showFilters && <div className="filters" role="group" aria-label="Filtros"><button type="button" aria-pressed={filter.now} onClick={() => setFilter({ ...filter, now: !filter.now })}>Disponível agora</button>{[2000, 4000, 6000].map(max => <button key={max} type="button" aria-pressed={filter.max === max} onClick={() => setFilter({ ...filter, max: filter.max === max ? 0 : max })}>Até {money(max).replace(",00", "")}</button>)}{labels.map(l => <button key={l} type="button" aria-pressed={filter.label === l} onClick={() => setFilter({ ...filter, label: filter.label === l ? "" : l })}>{l}</button>)}</div>}
    <main className="menu">
      {found ? <section aria-live="polite"><h2>{found.length ? found.length === 1 ? "1 produto" : found.length + " produtos" : "Nada encontrado"}</h2>{found.length ? found.map(i => <Row key={i.id} item={i} />) : <><p>Não achamos “{query}” no cardápio.</p>{filtering && <button type="button" className="button" onClick={() => setFilter(noFilter)}>Tirar os filtros</button>}<div className="tabs wrap">{sections.map(s => <button key={s.id} type="button" onClick={() => { setQuery(""); requestAnimationFrame(() => jump(s.id)) }}>{s.name}</button>)}</div></>}</section> : <>
        {showFilters && recent.length > 0 && <p className="recent">Buscas recentes: {recent.map(r => <button key={r} type="button" className="plain" onClick={() => setQuery(r)}>{r}</button>)}</p>}
        {!filtering && ([["Seus favoritos", favorites], ["Destaques", featured.filter(i => i !== star)], ["Mais pedidos", popular]] as const).map(([title, items]) => items.length > 0 && <section key={title}><h2>{title}</h2><Items items={items} /></section>)}
        {sections.map(s => <section key={s.id} id={s.id} className="group" style={{ "--rows": s.items.length } as CSSProperties}><h2 tabIndex={-1}>{s.name}</h2>{s.picture && <Photo picture={s.picture} sizes="(min-width: 900px) 900px, 100vw" className="wide" />}{s.description && <p className="about">{s.description}</p>}<Items items={s.items} /></section>)}
        {!sections.length && <p>Nenhum produto com esses filtros. <button type="button" className="plain" onClick={() => setFilter(noFilter)}>Tirar os filtros</button></p>}</>}
    </main>
  </>
}
