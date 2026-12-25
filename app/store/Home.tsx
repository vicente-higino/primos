import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { findProducts } from "../src/productSearch.ts"
import { kindLabels, type OrderKind } from "../src/store/config.ts"
import { openWindow } from "../src/store/hours.ts"
import { slug } from "../src/store/slug.ts"
import type { StoreItem } from "../src/store/model.ts"
import { tally } from "./api.ts"
import { InstallInvite } from "./Install.tsx"
import { addSearch, loadSearches } from "./keep.ts"
import { Link, Notice, Photo } from "./parts.tsx"
import { money, startingPrice, statusText, useStore } from "./store.ts"

export const servedNow = (item: StoreItem, now: number) => !item.hours?.length || !!openWindow({ periods: item.hours, special: [] }, now)
export const outOfStock = (item: StoreItem) => item.availability !== "active" || !!item.stockOut

/** One line of the menu. With a photo it leads; without one, name and price meet over a dotted rule, as on paper. */
export function Row({ item, level = 3 }: { item: StoreItem; level?: 3 | 4 }) {
  const { now, kind, liked } = useStore(), { cents, varies } = startingPrice(item), out = outOfStock(item), later = !servedNow(item, now), not = kind && item.not?.includes(kind), Name = level === 3 ? "h3" : "h4"
  const picture = item.pictures?.[0]
  return <Link to={"/p/" + item.id} className="row" data-photo={!!picture} aria-disabled={out || undefined}>
    <span className="text"><span className="line"><Name>{item.name}{liked.includes(item.id) && <span className="heart" aria-label="favorito"> ♥</span>}</Name><span className="dots" aria-hidden="true" /><span className="price">{varies && <small>a partir de </small>}{money(cents)}</span></span>
      {item.description && <span className="about">{item.description}</span>}
      {(out || later || not || item.labels?.length) ? <span className="tags">{out ? <b>Em falta hoje</b> : later ? <b>Fora do horário deste item</b> : not ? <b>Não vai para {kindLabels[kind].toLowerCase()}</b> : null}{item.labels?.map(l => <span key={l}>{l}</span>)}</span> : null}</span>
    {picture && <Photo picture={picture} sizes="112px" />}
  </Link>
}

export function KindSwitch() {
  const { view, kind, change, table, kept } = useStore(), kinds = (["delivery", "pickup"] as OrderKind[]).filter(k => view.kinds[k])
  if (table) return <p className="where"><b>Mesa {table.table}</b></p>
  if (kinds.length < 2) return null
  return <div className="switch" role="radiogroup" aria-label="Como você quer receber">{kinds.map(k => { const [low, high] = k === "delivery" ? view.estimate.delivery ?? [0, 0] : [view.estimate.pickup, view.estimate.pickup]
    return <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => change({ kind: k })}><b>{kindLabels[k]}</b><small>{kept || !view.kinds[k]!.now ? "indisponível agora" : (low === high ? low : low + "–" + high) + " min"}</small></button> })}</div>
}

const noFilter = { offers: false, now: false, max: 0, label: "" }
export default function Home({ category }: { category?: string }) {
  const { view, now, kind, liked, account, kept, table } = useStore(), [query, setQuery] = useState(""), [filter, setFilter] = useState(noFilter), [showFilters, setShowFilters] = useState(false), field = useRef<HTMLInputElement>(null)
  const status = statusText(view, now, kept), shown = useMemo(() => view.items.filter(i => !i.inside), [view])
  const searchable = useMemo(() => shown.map(i => ({ ...i, category: [i.category, i.aliases, i.description].filter(Boolean).join(" ") })), [shown])
  const passes = (i: StoreItem) => (!filter.now || (!outOfStock(i) && servedNow(i, now) && !(kind && i.not?.includes(kind)))) && (!filter.max || startingPrice(i).cents <= filter.max) && (!filter.label || i.labels?.includes(filter.label))
  const found = query.trim().length > 1 ? findProducts(searchable, query).flatMap(f => { const item = shown.find(i => i.id === f.item.id)!; return passes(item) ? [item] : [] }) : null
  const counted = useRef("")
  useEffect(() => {
    if (!found || counted.current === query) return
    const timer = setTimeout(() => { counted.current = query; tally(found.length ? "search" : "nothing", query); if (found.length) addSearch(query.trim()) }, 1_500)
    return () => clearTimeout(timer)
  }, [query, found])
  useEffect(() => { document.title = view.name; tally("menu", "", true) }, [view.name])
  const pick = (ids: string[]) => ids.flatMap(id => shown.find(i => i.id === id && !outOfStock(i)) ?? []), popular = pick(view.popular).slice(0, 6), featured = shown.filter(i => i.featured && !outOfStock(i)), favorites = pick([...new Set([...account?.favorites.map(f => f.productId) ?? [], ...liked])])
  const sections = view.categories.map(c => ({ ...c, id: slug(c.name), items: shown.filter(i => i.category === c.name && passes(i)) })).filter(c => c.items.length)
  const labels = [...new Set(shown.flatMap(i => i.labels ?? []))], filtering = filter.now || !!filter.max || !!filter.label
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
    <header className="masthead" data-cover={!!view.cover}>
      {view.cover && <Photo picture={view.cover} sizes="(min-width: 900px) 900px, 100vw" eager className="cover" />}
      <div className="identity">{view.logo && <Photo picture={view.logo} sizes="72px" eager className="logo" />}<div><h1>{view.name}</h1>{view.description && <p>{view.description}</p>}</div><Link to="/conta" className="icon" aria-label="Minha conta e pedidos"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1-5 4-7 8-7s7 2 8 7" /></svg></Link></div>
      <p className="status" data-open={status.open}><b>{status.text}</b> {status.detail} <Link to="/sobre">Horários e contato</Link></p>
    </header>
    {view.announcement && <Notice>{view.announcement}</Notice>}
    {!table && !kept && <InstallInvite />}
    <KindSwitch />
    {kind === "delivery" && view.feeCents && <p className="fees">Entrega {view.feeCents[0] === view.feeCents[1] ? view.feeCents[0] ? money(view.feeCents[0]) : "grátis" : `de ${money(view.feeCents[0])} a ${money(view.feeCents[1])}, conforme o endereço`}{view.minimumCents > 0 && ` · pedido mínimo ${money(view.minimumCents)}`}</p>}
    {view.offers.length > 0 && <section className="offers" aria-label="Promoções">{view.offers.map(o => <p key={o.name}><b>{o.name}</b> {o.text}</p>)}</section>}
    {view.banners.map((b, i) => <Link key={i} to={b.path} className="banner"><Photo picture={b.picture} sizes="(min-width: 900px) 900px, 100vw" />{b.title && <b>{b.title}</b>}</Link>)}
    <nav className="bar" ref={bar} aria-label="Cardápio">
      <div className="search" role="search"><input ref={field} type="search" inputMode="search" enterKeyHint="search" autoComplete="off" aria-label="Buscar no cardápio" placeholder="Buscar no cardápio" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur() }} />{query && <button type="button" className="clear" aria-label="Limpar busca" onClick={() => { setQuery(""); field.current?.focus() }}>×</button>}<button type="button" className="plain" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filtros{filtering ? " ·" : ""}</button></div>
      {!found && <div className="tabs">{sections.map(s => <button key={s.id} type="button" aria-current={active === s.id} onClick={() => jump(s.id)}>{s.name}</button>)}</div>}
    </nav>
    {showFilters && <div className="filters" role="group" aria-label="Filtros"><button type="button" aria-pressed={filter.now} onClick={() => setFilter({ ...filter, now: !filter.now })}>Disponível agora</button>{[2000, 4000, 6000].map(max => <button key={max} type="button" aria-pressed={filter.max === max} onClick={() => setFilter({ ...filter, max: filter.max === max ? 0 : max })}>Até {money(max).replace(",00", "")}</button>)}{labels.map(l => <button key={l} type="button" aria-pressed={filter.label === l} onClick={() => setFilter({ ...filter, label: filter.label === l ? "" : l })}>{l}</button>)}</div>}
    <main>
      {found ? <section aria-live="polite"><h2>{found.length ? found.length === 1 ? "1 produto" : found.length + " produtos" : "Nada encontrado"}</h2>{found.length ? found.map(i => <Row key={i.id} item={i} />) : <><p>Não achamos “{query}” no cardápio.</p>{filtering && <button type="button" className="button" onClick={() => setFilter(noFilter)}>Tirar os filtros</button>}<div className="tabs wrap">{sections.map(s => <button key={s.id} type="button" onClick={() => { setQuery(""); requestAnimationFrame(() => jump(s.id)) }}>{s.name}</button>)}</div></>}</section> : <>
        {showFilters && recent.length > 0 && <p className="recent">Buscas recentes: {recent.map(r => <button key={r} type="button" className="plain" onClick={() => setQuery(r)}>{r}</button>)}</p>}
        {!filtering && ([["Seus favoritos", favorites], ["Destaques", featured], ["Mais pedidos", popular]] as const).map(([title, items]) => items.length > 0 && <section key={title}><h2>{title}</h2>{items.map(i => <Row key={i.id} item={i} />)}</section>)}
        {sections.map(s => <section key={s.id} id={s.id} className="group" style={{ "--rows": s.items.length } as CSSProperties}><h2 tabIndex={-1}>{s.name}</h2>{s.picture && <Photo picture={s.picture} sizes="(min-width: 900px) 900px, 100vw" className="wide" />}{s.description && <p className="about">{s.description}</p>}{s.items.map(i => <Row key={i.id} item={i} />)}</section>)}
        {!sections.length && <p>Nenhum produto com esses filtros. <button type="button" className="plain" onClick={() => setFilter(noFilter)}>Tirar os filtros</button></p>}</>}
    </main>
  </>
}
