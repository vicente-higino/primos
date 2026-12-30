import { HelpButton } from "./help/Help"
import { useLive } from "./live"
import QuickFill from "./QuickFill"
import SearchField from "./SearchField"
import { menuTabs, type MenuTab } from "./features"
import IngredientBoard from "./IngredientBoard"
import GroupBoard from "./GroupBoard"
import { searchTerms } from "./search"
import { matchesProduct, productHits } from "./productSearch"
import { ChoiceEditor, Components, IngredientCatalog, RecipeEditor, Routing } from "./MenuComposition"
import MenuBulk from "./MenuBulk"
import PackagingEditor from "./PackagingEditor"
import MenuSheets from "./MenuSheets"
import { availabilityLabels, moveStation } from "./menuChanges"
import { confirmLinked, copyLabel, copyOptions } from "./menuGroups"
import { useState, type FormEvent } from "react"
import { publishProduct } from "./api"
import type { Menu, MenuItem, Portion, Option } from "./catalog"
import type { OrderSource, Station } from "./domain"
import { ownPrices, startingPrice } from "./channelPrices"
import { available, minimumCharge } from "./recipes"
import { useStations } from "./useStations"
import MeasuredHint from "./MeasuredHint"
import { useMeasuredTimes } from "./measuredTimes"
import { timingIssues } from "./times"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { ChoiceGroup, Field, FilterButton, FilterGroup, Modal, PageHeading, PlainInput, PlainSelect, Summary } from "./ui"
import { availabilityChoices, editorSummary, formRow, helper, modalHeading } from "./styles"

const money = (amount: number) => amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
// Archiving retires a product and lives in the editor, away from the everyday choice.
const availabilityOptions = availabilityChoices
const channels: Record<OrderSource, string> = {
  Counter: "Balcão", Kiosk: "Totem", iFood: "iFood", WhatsApp: "WhatsApp", Phone: "Telefone", Online: "Loja online",
}
const blank = (station: Station): MenuItem => ({
  id: "", name: "", category: "", station, base: 0, minutes: null,
  prices: {}, availability: "active", parts: [{ name: "", amount: 1, unit: "un", station }], groups: [], extras: [], limit: 0, removable: [],
})


/** `group`: an option group to open and scroll to, when opened from Grupos. */
type Edit = { item: MenuItem; version: number; group?: string; /** Something was changed: keep the version it started from. */ held?: boolean }

/** A new, unpublished product with the same setup. Option IDs are dropped so the server issues new ones. */
function duplicateProduct(item: MenuItem, items: MenuItem[]): MenuItem {
  const options = (list: Option[]) => copyOptions(list, item.station, item.station)
  return { ...item, id: "", name: copyLabel(item.name, items.map(p => p.name)), availability: "active",
    stockOut: undefined, missing: undefined, extrasSamePrices: undefined,
    // Linked groups stay linked in the copy; the rest become its own.
    groups: item.groups.map(g => g.linkId ? g : { ...g, options: options(g.options) }),
    extras: item.extrasLinkId ? item.extras : options(item.extras) }
}

function ProductEditor({ edit, menu, close, online, duplicate, hold }: {
  /** Called on every change. */ hold: () => void; edit: Edit; menu: Menu; close: () => void; online: boolean; duplicate: (item: MenuItem) => void
}) {
  const [item, setItem] = useState(edit.item)
  const [parts, storeParts] = useState<(Portion & { removable?: boolean })[]>(() =>
    item.parts.map(p => ({ ...p, removable: item.removable.includes(p.name) })))
  const [dirty, setDirty] = useState(false)
  const touch = () => { setDirty(true); hold() }
  const setParts = (next: typeof parts) => { storeParts(next); touch() }
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const stale = menu.version !== edit.version
  const categories = [...new Set(menu.items.map(p => p.category))]
  const minimum = item.groups.reduce((sum, group) => sum + minimumCharge(group), 0)
  const patch = (changes: Partial<MenuItem>) => { setItem({ ...item, ...changes }); touch() }
  const times = useMeasuredTimes(online && !!item.id)
  const measured = times?.products.find(product => product.id === item.id)
  // The product has its own sample, so only the way its station taps matters here.
  const stationTimes = times?.stations.find(row => row.station === item.station)
  const doubtful = stationTimes && timingIssues(stationTimes).find(issue => issue !== "few")
  function move(station: Station) {
    const { parts: moved, ...rest } = moveStation(item, parts, station)
    setParts(moved)
    patch(rest)
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving || stale || !online) return
    if (!confirmLinked(item, menu.items)) return
    setSaving(true)
    setError("")
    try {
      await publishProduct(edit.version, {
        ...item, id: item.id || undefined,
        parts, removable: parts.filter(p => p.removable).map(p => p.name),
      })
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível publicar.")
      setSaving(false)
    }
  }

  const edge = "px-[18px] py-2 max-[660px]:px-3 max-[660px]:py-1.5 [@media(max-height:400px)]:py-1"
  return <Modal variant="panel" aria-labelledby="editor-title" onCancel={event => {
    if (saving) event.preventDefault()
    else close()
  }} className="h-[min(920px,var(--visible-height,100dvh))] max-h-[min(96dvh,var(--visible-height,100dvh))] w-[min(680px,96vw)] overflow-hidden max-[660px]:max-h-[var(--visible-height,100dvh)] max-[660px]:w-full max-[660px]:rounded-none">
    <form className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto]" onSubmit={save} onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
    }}>
      <div className={`${modalHeading} ${edge} border-0 border-b border-solid border-rule`}>
        <Typography variant="h2" id="editor-title" className="[@media(max-height:400px)]:text-[1.15rem]">{item.id ? "Editar produto" : item.components ? "Novo combo" : "Novo produto"}</Typography>
        <Button className="text-[1.4rem] leading-none" type="button" aria-label="Fechar" disabled={saving} onClick={close}>×</Button>
      </div>
      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-y-auto overscroll-contain px-[18px] py-3.5 scroll-p-3 max-[660px]:p-3">
        <Field label="Nome do produto" required value={item.name} input={{ maxLength: 100 }} onChange={event => patch({ name: event.target.value })} />
        <div className={formRow}>
          <div>
            <Field label="Categoria" required value={item.category} input={{ maxLength: 100, list: "menu-categories" }} onChange={event => patch({ category: event.target.value })} />
            <datalist id="menu-categories">{categories.map(name => <option key={name} value={name} />)}</datalist>
          </div>
          <Field label="Preço base (R$)" type="number" required defaultValue={item.base} input={{ inputMode: "decimal", min: "0", max: "99999", step: "0.01" }}
            onChange={event => patch({ base: Number(event.target.value) })} />
          <Field label="Preparo (min)" type="number" placeholder="Não definido" value={item.minutes ?? ""} input={{ inputMode: "numeric", min: "0", max: "1440" }}
            onChange={event => patch({ minutes: event.target.value ? Number(event.target.value) : null })} />
        </div>
        <QuickFill label="Usar do cardápio" className="[&>button]:flex-[0_1_auto]! [&>button]:px-3!" options={categories.map(name => [name, name] as const)} value={item.category} choose={category => patch({ category })} />
        <MeasuredHint figure={measured} current={item.minutes} doubtful={doubtful} disabled={saving} apply={minutes => patch({ minutes })} />
        <Routing item={item} patch={patch} move={move} />
        <Components item={item} items={menu.items} patch={patch} />
        <details open={Object.values(edit.item.prices).some(price => price !== undefined) || undefined}>
          <summary className={editorSummary}>Preços por canal</summary>
          {Object.entries(channels).map(([source, label]) => <label className="my-2 grid grid-cols-[minmax(0,1fr)_130px] items-center gap-3" key={source}>{label}
            <PlainInput type="number" label={"Preço " + label} placeholder={money(item.base)} input={{ inputMode: "decimal", min: "0", max: "99999", step: "0.01" }}
              defaultValue={item.prices[source as OrderSource] ?? ""} onChange={event => patch({ prices: {
                ...item.prices, [source]: event.target.value ? Number(event.target.value) : undefined,
              } })} />
          </label>)}
        </details>
        <IngredientCatalog ingredients={menu.ingredients ?? []}>
          <details open={!item.id && !item.components}>
            <summary className={editorSummary}>Receita base · {parts.length}</summary>
            <RecipeEditor station={item.station} parts={parts} update={setParts} removals />
          </details>
          <ChoiceEditor item={item} patch={patch} items={menu.items} focus={edit.group} />
          <PackagingEditor packaging={item.packaging ?? []} ingredients={menu.ingredients ?? []} station={item.station} update={packaging => patch({ packaging })} />
        </IngredientCatalog>
        {item.id && <section className="mt-2 border-0 border-t border-solid border-rule pt-3">
          <Button type="button" className="mb-3 min-h-12" disabled={saving} onClick={() => {
            if (!dirty || window.confirm("Duplicar sem publicar as alterações deste produto? Elas vão para a cópia.")) {
              duplicate(duplicateProduct({ ...item, parts, removable: parts.filter(p => p.removable).map(p => p.name) }, menu.items))
            }
          }}>Duplicar produto</Button>
          <label className="flex min-h-12 cursor-pointer items-center gap-1 rounded-md pr-2 has-checked:font-semibold has-checked:text-danger"><Checkbox color="error" checked={item.availability === "archived"}
            onChange={event => patch({ availability: event.target.checked ? "archived" : "active" })} />Arquivar produto</label>
          <small className={helper}>Para falta temporária, use Esgotado.</small>
        </section>}
      </div>
      <div className={`${edge} max-h-[32dvh] overflow-auto border-0 border-t border-solid border-rule`}>
        {(error || stale || !online) && <p className="text-danger" role="alert">{!online ? "Servidor indisponível" : stale ? "O cardápio mudou. Feche e reabra o produto." : error}</p>}
        <div className="flex items-center justify-between gap-3">
          <strong className="[overflow-wrap:anywhere] max-[660px]:text-[.94rem]">{item.groups.length ? "A partir de " : ""}{money(item.base + minimum)}</strong>
          <Button type="submit" variant="contained" color="primary" className="max-w-[65%] flex-none max-[660px]:px-2.5" disabled={saving || stale || !online}>{saving ? "Publicando…" : "Publicar alterações"}</Button>
        </div>
      </div>
    </form>
  </Modal>
}

/** The channels that charge something else, so nobody has to open the product to know. */
function OwnPrices({ item }: { item: MenuItem }) {
  const own = ownPrices(item)
  return own.length > 0 && <small className="flex flex-wrap gap-x-3 font-semibold text-ink">
    {own.map(({ source, text }) => <span key={source}>{text}</span>)}</small>
}

const plainTap = "-my-1 min-h-12 min-w-0 cursor-pointer self-stretch rounded-md border-0 bg-transparent py-1 font-[inherit] text-[inherit] disabled:cursor-default"

type Pending = { id: string; availability: MenuItem["availability"]; version?: number }

/** `product` opens that product at once, for a screen that led here. */
export default function MenuManager({ menu, start = "Produtos", product }: { menu: Menu; start?: MenuTab; product?: string }) {
  const { stations, stationName } = useStations()
  const { online } = useLive()
  const [opened, setEdit] = useState<Edit | null>(() => { const item = menu.items.find(i => i.id === product); return item ? { item, version: menu.version } : null })
  // An untouched product follows the published menu, so one opened just after publishing never asks to be reopened.
  const edit = opened && !opened.held && opened.item.id
    ? { ...opened, item: menu.items.find(item => item.id === opened.item.id) ?? opened.item, version: menu.version } : opened
  const [tab, setTab] = useState<MenuTab>(start)
  const [pending, setPending] = useState<Pending | null>(null)
  const [failure, setFailure] = useState<{ id: string; message: string } | null>(null)
  // Wait for the published revision to arrive before the next change, so taps never race a stale version.
  const busy = !!pending && (pending.version === undefined || menu.version < pending.version)
  async function setAvailability(item: MenuItem, choice: "active" | "soldOut") {
    if (busy || !online) return
    setPending({ id: item.id, availability: choice })
    setFailure(null)
    try {
      const published = await publishProduct(menu.version, { ...item, availability: choice })
      setPending({ id: item.id, availability: choice, version: published.version })
    } catch (reason) {
      setPending(null)
      setFailure({ id: item.id, message: reason instanceof Error ? reason.message : "Não foi possível publicar." })
    }
  }
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null)
  const [bulk, setBulk] = useState(false)
  const [sheets, setSheets] = useState(false)
  const toggle = (id: string) => setSelected(current => {
    const next = new Set(current)
    if (!next.delete(id)) next.add(id)
    return next
  })
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState("")
  const categories = [...new Set(menu.items.map(item => item.category))]
  const terms = searchTerms(search)
  const [showArchived, setShowArchived] = useState(false)
  const anyArchived = menu.items.some(item => item.availability === "archived")
  const archived = showArchived && anyArchived
  // Restoring the last archived product returns to the menu, and archiving another later stays there.
  if (showArchived && !anyArchived) setShowArchived(false)
  const matches = menu.items.filter(item => (!category || category === item.category) && matchesProduct(item, menu.items, terms, stationName))
  const [results, others] = [archived, !archived].map(want => matches.filter(item => (item.availability === "archived") === want))
  const total = menu.items.filter(item => (item.availability === "archived") === archived).length
  const showList = (next: boolean) => {
    if (next === archived) return
    setShowArchived(next)
    // Never leave products selected in the list that is no longer on screen.
    if (selected) setSelected(new Set())
  }
  const chosen = selected ? menu.items.filter(item => selected.has(item.id)) : []
  const allShown = results.length > 0 && results.every(item => selected?.has(item.id))
  return <main className="mx-auto my-7 w-[min(92%,1100px)] max-[660px]:mt-[18px]">
    <PageHeading title="Cardápio" className="max-[660px]:[&>[data-title]]:basis-full" help={<HelpButton place={"menu/" + tab} />}>
      {tab === "Produtos" && <>
        <Button type="button" onClick={() => setSheets(true)}>Planilha</Button>
        <Button type="button" aria-pressed={!!selected} className="aria-pressed:border-pressed aria-pressed:bg-pressed aria-pressed:text-white"
          onClick={() => setSelected(selected ? null : new Set())}>Selecionar</Button>
        <Button type="button" disabled={!online} onClick={() => setEdit({
          item: { ...blank("Packing"), category: "Combos", parts: [], components: [] }, version: menu.version,
        })}>Novo combo</Button>
        <Button variant="contained" color="primary" disabled={!online} onClick={() => setEdit({ item: blank(stations[0]), version: menu.version })}>Novo produto</Button>
      </>}
    </PageHeading>
    <FilterGroup label="Cardápio" className="mb-4">
      {menuTabs.map(name => <FilterButton key={name} pressed={tab === name} onClick={() => setTab(name)}>{name}</FilterButton>)}
    </FilterGroup>
    {tab === "Grupos" && <GroupBoard menu={menu} online={online} open={(item, group) => setEdit({ item, version: menu.version, group })} />}
    {tab === "Ingredientes" && <IngredientBoard online={online} stockVersion={menu.stockVersion} menuVersion={menu.version} />}
    {tab === "Produtos" && <>
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3 max-[660px]:grid-cols-1">
      <SearchField label="Buscar produto, ingrediente, opção ou preço" value={search} update={setSearch} />
      <PlainSelect value={category} label="Filtrar categoria" onChange={event => setCategory(event.target.value as string)}>
        <option value="">Todas as categorias</option>
        {categories.map(name => <option key={name}>{name}</option>)}
      </PlainSelect>
    </div>
    {anyArchived && <FilterGroup label="Situação" className="mt-3">
      <FilterButton pressed={!archived} count={(archived ? others : results).length} onClick={() => showList(false)}>No cardápio</FilterButton>
      <FilterButton pressed={archived} count={(archived ? results : others).length} onClick={() => showList(true)}>Arquivados</FilterButton>
    </FilterGroup>}
    <Summary><span role="status">{results.length} de {total} produtos · Versão {menu.version}</span>
      {selected && <Button type="button" className="min-h-12" disabled={!results.length} onClick={() => setSelected(current => {
        const next = new Set(current)
        for (const item of results) if (allShown) next.delete(item.id); else next.add(item.id)
        return next
      })}>{allShown ? "Desmarcar" : "Marcar"} {results.length === 1 ? "este" : "estes " + results.length}</Button>}
    </Summary>
    {results.map(item => {
      const shown = busy && pending?.id === item.id ? pending.availability : item.availability
      const warning = shown === "archived" ? "Arquivado · fora do cardápio" : shown !== "active" ? ""
        : item.stockOut ? "Sem estoque" : item.packagingOut ? "Sem embalagem" : !available({ ...item, availability: shown }, menu.items) ? "Falta componente" : ""
      const open = () => setEdit({ item, version: menu.version })
      if (selected) return <label key={item.id} className="grid min-h-16 cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-0 border-b border-solid border-rule py-1 pr-2 [overflow-wrap:anywhere] has-checked:bg-[#e5f4e9]">
        <Checkbox checked={selected.has(item.id)} onChange={() => toggle(item.id)} />
        <span className="font-semibold">{item.name}
          <small className="block font-normal text-muted">{item.category} · {stationName(item.station)} · {availabilityLabels[item.availability]}</small><OwnPrices item={item} /></span>
        <span>{money(startingPrice(item))}</span>
      </label>
      return <article key={item.id} className="grid grid-cols-[minmax(0,1fr)_minmax(270px,330px)_110px_auto] items-center gap-3 border-0 border-b border-solid border-rule px-4 py-3 [overflow-wrap:anywhere] max-[900px]:grid-cols-[minmax(0,1fr)_auto_auto] max-[660px]:gap-2 max-[660px]:px-1 max-[660px]:py-3">
        {/* Name and price are larger targets for the same action as Editar, which stays the keyboard stop. */}
        <button type="button" tabIndex={-1} disabled={!online} onClick={open} className={`${plainTap} text-left font-semibold`}>{item.name}
          <small className="block font-normal text-muted">{item.category} · {stationName(item.station)}{item.minutes !== null && " · " + item.minutes + " min"}</small>
          <OwnPrices item={item} />
          {warning && <small className="block font-semibold text-danger">{warning}</small>}
          {(() => { const hits = productHits(item, terms); return hits.length > 0 &&
            <small className="block font-semibold text-ok">Encontrado em: {hits.slice(0, 4).join(", ")}{hits.length > 4 && " e mais " + (hits.length - 4)}</small> })()}
        </button>
        <ChoiceGroup compact label={"Disponibilidade de " + item.name} value={shown === "archived" ? "" : shown} change={choice => void setAvailability(item, choice)}
          disabled={!online || busy} options={availabilityOptions}
          className="[&>span:first-child]:sr-only max-[900px]:col-span-full max-[900px]:row-start-2" />
        <button type="button" tabIndex={-1} disabled={!online} onClick={open}
          className={`${plainTap} text-right max-[900px]:col-start-2 max-[900px]:row-start-1`}>{money(startingPrice(item))}</button>
        <Button type="button" disabled={!online} aria-label={"Editar " + item.name} className="min-h-12 max-[900px]:col-start-3 max-[900px]:row-start-1"
          onClick={open}>Editar</Button>
        {failure?.id === item.id && <p className="col-span-full m-0 text-danger" role="alert">{failure.message}</p>}
      </article>
    })}
    </>}
    {tab === "Produtos" && selected && <div role="region" aria-label="Produtos selecionados" className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-0 border-t-2 border-solid border-current bg-white px-3 py-3">
      <strong role="status">{chosen.length} {chosen.length === 1 ? "selecionado" : "selecionados"}</strong>
      <div className="flex gap-3">
        <Button type="button" onClick={() => setSelected(null)}>Cancelar</Button>
        <Button type="button" variant="contained" color="primary" disabled={!online || !chosen.length} onClick={() => setBulk(true)}>Alterar</Button>
      </div>
    </div>}
    {bulk && <MenuBulk products={chosen} items={menu.items} online={online} close={done => { setBulk(false); if (done) setSelected(null) }} />}
    {sheets && <MenuSheets online={online} close={() => setSheets(false)} />}
    {edit && <ProductEditor key={edit.item.id + ":" + edit.item.name + ":" + edit.version} hold={() => setEdit({ ...edit, held: true })} menu={menu} edit={edit} online={online} close={() => setEdit(null)}
      duplicate={item => setEdit({ item, version: menu.version })} />}
  </main>
}
