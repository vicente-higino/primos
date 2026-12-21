import { normalize } from "./search"
import SearchField from "./SearchField"
import { useState, type ReactNode } from "react"
import type { Group, MenuItem, Option, Product } from "./catalog"
import { componentChoices, halfKeys, initialChoices, removableNames, minimumCharge, extraCount, usesHalves, prepare, previewLine, productFor, type Choices, type Draft } from "./recipes"
import { lineLimit, plainLine, replaceLine, restoreLine, type RemovedLine } from "./cart"
import { useStations } from "./useStations"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { ChoiceGroup, Field, FilterButton, FilterGroup, Stepper } from "./ui"
import { summaryClass } from "./styles"

const hint = "block font-normal text-muted"
const optionRow = "border-0 border-t border-solid border-rule py-2"
/** An option's name as a tap target beside its stepper. */
const nameTap = "-my-1 min-h-12 min-w-0 flex-[1_1_120px] cursor-pointer touch-manipulation rounded-md border-0 bg-transparent px-0 py-1 text-left font-[inherit] text-[inherit] disabled:cursor-default"
const pressed = "aria-pressed:border-pressed aria-pressed:bg-pressed aria-pressed:text-white"

const money = (price: number) => price.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
const description = (item: Product) => item.parts.map(p =>
  (p.amount > 1 && p.unit === "un" ? p.amount + "× " : "") + p.name).join(", ")

const splits = [["whole", "Inteira"], ["split", "Meio a meio"]] as const

/** Pizza flavours: one flavour for the whole pizza, or one per half. Stored under the half keys either way. */
function Halves({ group, changes, set, flag }: { group: Group; changes: Choices; set: (values: Choices) => void; flag?: boolean }) {
  const [first, second] = halfKeys.map(key => changes[key] ?? group.defaultLabel ?? "")
  const [split, setSplit] = useState(!!first && !!second && first !== second)
  const flavours = (halves: number) => group.options.map(option => [option.label, option.label, { disabled: option.stockOut,
    detail: [option.stockOut && "esgotado", option.price ? money(option.price * halves) : ""].filter(Boolean).join(" · ") }] as const)
  const toppings = (label: string) => group.options.find(o => o.label === label)?.parts.map(part => part.name.split(" · ")[0]).join(", ")
  return <fieldset data-missing={flag || undefined} className={`my-3 min-w-0 border border-solid px-3 py-2 ${flag ? "border-danger" : "border-rule"}`}>
    <legend className={`px-[5px] font-bold ${flag ? "text-danger" : ""}`}>{group.label}</legend>
    <ChoiceGroup compact label="Pizza" value={split ? "split" : "whole"} options={splits} change={choice => {
      setSplit(choice === "split")
      if (choice === "whole" && first) set({ [halfKeys[0]]: first, [halfKeys[1]]: first })
    }} />
    {split ? halfKeys.map((key, index) => {
      const value = index ? second : first
      return <ChoiceGroup key={key} className={optionRow} label={key} value={value} maxButtons={6} placeholder="Escolha um sabor"
        change={choice => set({ [key]: choice })} hint={value && toppings(value)} error={flag && !value ? "Escolha um sabor" : undefined} options={flavours(1)} />
    }) : <ChoiceGroup className={optionRow} label="Sabor" value={first === second ? first : ""} maxButtons={6} placeholder="Escolha um sabor"
      change={choice => set({ [halfKeys[0]]: choice, [halfKeys[1]]: choice })} hint={first === second && first && toppings(first)} error={flag && !(first && first === second) ? "Escolha um sabor" : undefined} options={flavours(2)} />}
  </fieldset>
}

/** Disclosure row for an optional section: name on the left, chosen/limit on the right, highlighted once something is chosen. */
function Section({ label, detail, count, limit }: { label: string; detail?: string; count: number; limit: number }) {
  return <summary className={`${summaryClass} ${optionRow} flex list-none items-center gap-2 [&::-webkit-details-marker]:hidden`}>
    <span aria-hidden className="w-4 shrink-0 text-center text-[.8em] transition-transform group-open/section:rotate-90">▶</span>
    <span className="min-w-0 flex-1">{label}{detail && <small className="ml-1.5 font-normal text-muted">{detail}</small>}</span>
    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm tabular-nums ${count ? "bg-ok text-white" : "font-normal text-muted"}`}>
      {count}/{limit}
    </span>
  </summary>
}

export function Options({ line, update, menuItems, child = false, hideNotes = false, flag = false }: {
  hideNotes?: boolean; menuItems: MenuItem[]; line: Draft; update: (line: Draft) => void; child?: boolean
  /** Mark every required choice still missing, after "Completar item". */
  flag?: boolean
}) {
  const item = productFor(menuItems, line.productId)
  const preview = previewLine(line, menuItems)
  const { extraTotal } = preview
  const unanswered = (label: string) => flag && preview.missing.includes(label)
  const pizza = usesHalves(item)
  const missing = item.missing ?? []
  // Base removals plus those of the options and add-ons chosen on this line.
  const removable = removableNames(item, line.changes)
  const removedCount = removable.filter(name => line.changes["-" + name] || missing.includes(name)).length
  function choose(key: string, value: string) {
    chooseAll({ [key]: value })
  }
  function chooseAll(values: Choices) {
    const changes = { ...line.changes }
    for (const [key, value] of Object.entries(values)) {
      if (value) changes[key] = value
      else delete changes[key]
    }
    update({ ...line, changes })
  }

  return <div>
    {item.parts.length > 0 && <small className={hint}>{description(item)}</small>}
    {item.components?.map(component => {
      const product = productFor(menuItems, component.productId)
      const prefix = "@" + product.id + ":"
      const childLine = { ...line, name: product.name, productId: product.id, changes: componentChoices(line.changes, product.id) }
      return <fieldset key={product.id} className="my-3 min-w-0 border border-solid border-rule px-3 py-2">
        <legend className="px-[5px] font-bold">{component.quantity}× {product.name}</legend>
        <small className={hint}>Escolhas por unidade · +{money((prepare({ ...product, base: 0 }, childLine.changes, true).price - product.groups.reduce((sum, group) => sum + minimumCharge(group), 0)) * component.quantity)} no combo</small>
        <Options child flag={flag} line={childLine} menuItems={menuItems} update={edited => {
          const changes = Object.fromEntries(Object.entries(line.changes).filter(([key]) => !key.startsWith(prefix)))
          for (const [key, value] of Object.entries(edited.changes)) changes[prefix + key] = value
          update({ ...line, changes })
        }} />
      </fieldset>
    })}
    {item.groups.map(group => {
      if (group.halves) return <Halves key={group.label} group={group} changes={line.changes} set={chooseAll} flag={unanswered(group.label)} />
      const min = group.min ?? 1
      const max = group.max ?? 1
      const included = child ? minimumCharge(group) : 0
      if (max > 1) {
        const count = group.options.reduce((sum, option) => sum + Number(line.changes["#" + option.id] ?? 0), 0)
        const short = unanswered(group.label)
        return <fieldset key={group.label} data-missing={short || undefined} className={`my-3 min-w-0 border border-solid px-3 py-2 ${short ? "border-danger" : "border-rule"}`}>
          <legend className={`px-[5px] font-bold ${count < min ? "text-danger" : ""}`} aria-live="polite">{group.label} · {count}/{max} {min > 0 ? "(mín. " + min + ")" : "(opcional)"}</legend>
          {short && <small className="block font-semibold text-danger">Escolha {min - count} {min - count === 1 ? "opção" : "opções"}</small>}
          {group.extraPrice !== undefined && max > min && <small className={hint}>
            {min > 0 && (min + (min === 1 ? " incluso" : " inclusos") + " · ")}+{money(group.extraPrice)} por unidade extra
          </small>}
          {included > 0 && <small className={hint}>Inclui {money(included)} por unidade neste grupo. Só o excedente é cobrado.</small>}
          {group.options.map(option => {
            const key = "#" + option.id
            if (group.extraPrice !== undefined) {
              const units = Number(line.changes[key] ?? 0)
              // Tapping the name moves every unit of the group here; once it holds them all, it adds one more.
              const holdsAll = units > 0 && units === count
              const target = Math.min(max, Math.max(count, min, 1))
              const swap = () => holdsAll ? choose(key, String(units + 1))
                : chooseAll(Object.fromEntries(group.options.map(other => ["#" + other.id, other === option ? String(target) : ""])))
              return <div className={`${optionRow} flex flex-wrap items-center justify-between gap-2 font-semibold`} key={key}>
                <button type="button" aria-label={(holdsAll ? "Mais 1 · " : "Trocar para ") + option.label}
                  disabled={option.stockOut || holdsAll && count >= max} onClick={swap} className={nameTap}>
                  {option.label}{option.stockOut && " · esgotado"}
                  {option.price > 0 && <small className={hint}>+{money(option.price)} por unidade</small>}
                </button>
                <Stepper className="ml-auto" value={units} name={option.label} canDecrease={units > 0} canIncrease={!option.stockOut && count < max}
                  decrease={() => choose(key, units > 1 ? String(units - 1) : "")} increase={() => choose(key, String(units + 1))} />
              </div>
            }
            const checked = line.changes[key] === "1"
            return <label key={key} className={`${optionRow} flex min-h-12 cursor-pointer touch-manipulation items-center gap-1 font-semibold has-checked:bg-[#e5f4e9] has-disabled:cursor-default has-disabled:bg-[#eee] has-disabled:text-muted`}>
              <Checkbox color="success" checked={checked} disabled={!checked && (count >= max || option.stockOut)}
                onChange={event => choose(key, event.target.checked ? "1" : "")} />
              {option.label}{option.stockOut && " · esgotado"} {option.price > 0 && <small className="ml-auto pr-2 font-normal text-muted">{included > 0 ? "" : "+"}{money(option.price)}</small>}
            </label>
          })}
        </fieldset>
      }
      const fixed = min === 1 && group.options.length === 1
      const value = fixed ? group.options[0].label : line.changes[group.label] ?? group.defaultLabel ?? ""
      const selected = group.options.find(option => option.label === value)
      const price = (option: Option) => {
        const amount = option.price + (min === 0 ? group.extraPrice ?? 0 : 0)
        return child && amount === included ? "incluso"
          : amount ? (child || item.base || group.label === "Refrigerante" ? "+" : "") + money(amount - included) : ""
      }
      // Buttons for short groups; long ones such as pizza flavours stay a select.
      return <ChoiceGroup key={group.label} className={optionRow} label={group.label} disabled={fixed} value={value} maxButtons={6}
        placeholder="Escolha uma opção" change={choice => choose(group.label, choice)} error={unanswered(group.label) ? "Escolha uma opção" : undefined}
        hint={pizza && selected && group.label !== "Refrigerante" && selected.parts.map(part => part.name.split(" · ")[0]).join(", ")}
        options={[...(min === 0 ? [["", "Nenhuma"] as const] : []), ...group.options.map(option => [option.label, option.label,
          { disabled: option.stockOut, detail: [option.stockOut && "esgotado", price(option)].filter(Boolean).join(" · ") }] as const)]} />
    })}
    {removable.length > 0 && <details className="group/section">
      <Section label="Retirar ingredientes" count={removedCount} limit={removable.length} />
      <div className="mb-2.5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,128px),1fr))] gap-2">{removable.map(name => {
        const key = "-" + name
        // Ingredients marked Esgotado go out removed and cannot be added back.
        const out = missing.includes(name)
        return <Button type="button" key={name} aria-pressed={out || !!line.changes[key]} disabled={out}
          className={`px-2 text-[.94rem] [overflow-wrap:anywhere] aria-pressed:border-current aria-pressed:bg-[#fff0e8] aria-pressed:text-[#8d2b14] disabled:aria-pressed:text-[#8d2b14]! ${out ? "flex-col gap-0 leading-tight" : "aria-pressed:line-through aria-pressed:decoration-2"}`}
          onClick={() => choose(key, line.changes[key] ? "" : "remove")}>
          <span>{name}</span>{out && <small className="font-normal">em falta</small>}
        </Button>
      })}</div>
    </details>}
    {item.extras.length > 0 && <details className="group/section">
      <Section label="Adicionais" detail={pizza ? "por metade" : undefined} count={extraTotal} limit={item.limit} />
      {item.extras.map(extra => {
        const key = "+" + extra.label
        const value = line.changes[key] ?? ""
        const available = item.limit - extraTotal + (value ? extraCount(item, value) : 0)
        if (!pizza) {
          const count = Number(value)
          return <div className={`${optionRow} flex flex-wrap items-center justify-between gap-2.5`} key={key}>
            {/* The name adds one too; the stepper stays the keyboard route. */}
            <button type="button" tabIndex={-1} aria-label={"Mais 1 · " + extra.label} disabled={extra.stockOut || count >= available}
              onClick={() => choose(key, String(count + 1))} className={nameTap}>
              {extra.label}{extra.stockOut && " · esgotado"}<small className={hint}>+{money(extra.price)} cada</small>
            </button>
            <Stepper className="ml-auto" value={count} name={extra.label} canDecrease={!!count} canIncrease={!extra.stockOut && count < available}
              increaseLabel={"Acrescentar " + extra.label}
              decrease={() => choose(key, count > 1 ? String(count - 1) : "")} increase={() => choose(key, String(count + 1))} />
          </div>
        }
        return <ChoiceGroup key={key} compact className={optionRow} label={extra.label + (extra.stockOut ? " · esgotado" : "")} value={value}
          change={choice => choose(key, choice)} options={[["", "Nenhum"] as const, ...["1ª metade", "2ª metade", "inteira"].map(choice => {
            const count = extraCount(item, choice)
            return [choice, choice, { disabled: extra.stockOut || count > available, detail: "+" + money(count * extra.price) }] as const
          })]} />
      })}
    </details>}
    {!child && !hideNotes && <Field className={`${optionRow} pt-3`} multiline minRows={2} maxRows={4}
      label={<span className="flex items-baseline justify-between gap-2">Observação para a cozinha
        {line.notes && <small className="font-normal tabular-nums text-muted">{line.notes.length}/140</small>}</span>}
      input={{ "aria-label": "Observação · " + line.name, maxLength: 140, enterKeyHint: "done" }}
      value={line.notes ?? ""} onChange={event => update({ ...line, notes: event.target.value })} />}
  </div>
}

type Page = "menu" | "cart" | "details" | "checkout"

export function MenuPicker({ note, title, submitLabel, lines, update, newId, menuItems, kiosk, startDetails, children, close, summary, detailsOnly, total, issue, fee, saving, blocked, notice, receiveLabel, checkout }: {
  /** Last step before saving, such as Recebimento for deliveries. Its issue keeps the order from being saved. */
  checkout?: { title: string; content: ReactNode; issue: string }
  /** Note for the whole order, edited below the items. */
  note?: { value: string; change: (value: string) => void }
  /** Second submit button, named "receive", beside the main one. */
  receiveLabel?: string
  menuItems: MenuItem[]
  lines: Draft[]
  update: (lines: Draft[]) => void
  newId: () => string
  kiosk?: boolean
  startDetails?: boolean | "always"
  children: ReactNode
  close: () => void
  title?: string
  submitLabel?: string
  summary: string
  detailsOnly?: boolean
  total: number
  issue: string
  fee: number | null
  saving: boolean
  blocked: boolean
  notice: ReactNode
}) {
  const { stationName } = useStations()
  const [page, setPage] = useState<Page>(startDetails === "always" ? "details" : lines.length ? "cart" : startDetails ? "details" : "menu")
  const [removed, setRemoved] = useState<RemovedLine>()
  const count = lines.reduce((sum, line) => sum + line.quantity, 0)
  const missingLine = lines.find(line => previewLine(line, menuItems).missing.length)
  const categories = [...new Set(menuItems.map(item => item.category))]
  const [category, setCategory] = useState(categories[0])
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState("")
  // Set by "Completar item": open editors outline each required choice still missing.
  const [flag, setFlag] = useState(false)
  const query = normalize(search.trim())
  const products = menuItems.filter(item => query ? normalize(item.name + " " + item.category).includes(query) : item.category === (categories.includes(category) ? category : categories[0]))

  function edit(id: string) {
    setPage("cart")
    setEditing(id)
    requestAnimationFrame(() => {
      const row = document.getElementById(id)
      // With choices flagged, go to the first one still missing.
      const gap = row?.querySelector("[data-missing]")
      ;(gap?.querySelector<HTMLElement>("button:enabled, select:enabled") ?? row?.querySelector("button"))?.focus({ preventScroll: true })
      ;(gap ?? row)?.scrollIntoView({ block: gap ? "center" : "start" })
    })
  }
  function complete(id: string) {
    setFlag(true)
    edit(id)
  }

  function replace(line: Draft) {
    const result = replaceLine(lines, line)
    if (result.removed) setRemoved(result.removed)
    update(result.lines)
  }
  // Tapping a product again adds one more to its untouched line, even before required choices; customised lines stay separate versions.
  function add(item: MenuItem, changes: Choices, same?: Draft) {
    if (same) {
      replace({ ...same, quantity: same.quantity + 1 })
      return
    }
    const id = newId()
    setFlag(false)
    update([...lines, { id, productId: item.id, name: item.name, quantity: 1, changes }])
    edit(id)
  }

  function restore() {
    if (!removed) return
    update(restoreLine(lines, removed))
    setRemoved(undefined)
    edit(removed.line.id)
  }

  const section = "min-w-0 overflow-y-auto overscroll-contain p-[var(--space)] scroll-p-[var(--space)]"
  const heading = `${pressed} max-[759px]:flex-auto max-[759px]:px-[5px] ${kiosk ? "max-[759px]:text-[.86rem]" : "max-[759px]:text-[.92rem]"}`
  return <>
    <header className="flex items-center justify-between gap-2.5 border-0 border-b border-solid border-rule px-[var(--space)] py-2.5 max-[759px]:gap-1.5 max-[759px]:p-2 short:py-1">
      <Typography variant="h2" id="new-title" className="mr-auto max-[759px]:sr-only">{kiosk ? "Seu pedido" : title ?? "Novo pedido"}</Typography>
      <Button type="button" className={`${heading} hidden max-[759px]:inline-flex`} aria-pressed={page === "menu"} onClick={() => setPage("menu")}>Cardápio</Button>
      <Button type="button" className={heading} aria-pressed={page === "details"} onClick={() => setPage("details")}>{kiosk ? "Local" : "Dados"}</Button>
      <Button type="button" className={heading} aria-pressed={page === "cart"} onClick={() => setPage("cart")}>Pedido ({count})</Button>
      <Button type="button" className={kiosk ? "text-base text-accent" : "text-[1.4rem] leading-none"} aria-label={kiosk ? "Cancelar pedido" : "Fechar"} disabled={saving} onClick={close}>{kiosk ? "Cancelar" : "×"}</Button>
    </header>
    <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_clamp(380px,40%,560px)] max-[759px]:grid-cols-[minmax(0,1fr)]" inert={saving}>
      <section className={`${section} border-0 border-r border-solid border-rule bg-[#f5f6f3] ${page === "menu" ? "" : "max-[759px]:hidden"}`} aria-label="Cardápio">
        <div className="mb-4 flex items-center gap-2.5">
          <SearchField className="flex-1" label="Buscar produto" placeholder="Buscar no cardápio" value={search} update={setSearch} />
        </div>
        {!query && <FilterGroup className="mb-4">{categories.map(name =>
          <FilterButton type="button" key={name} className="grow px-[9px] text-[.92rem]" pressed={name === (categories.includes(category) ? category : categories[0])}
            onClick={() => setCategory(name)}>{name}</FilterButton>)}</FilterGroup>}
        {!products.length && <p role="status">Nenhum produto encontrado.</p>}
        {lines.length >= lineLimit && <p role="status">Limite de {lineLimit} itens diferentes por pedido.</p>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,170px),1fr))] gap-2.5 max-[759px]:grid-cols-[repeat(auto-fill,minmax(min(100%,138px),1fr))] max-[759px]:gap-2">{products.map(item => {
          const { price, stations } = prepare(item, {}, true, menuItems)
          const changes = initialChoices(item, menuItems)
          const line = plainLine(lines, item.id, changes)
          const same = line && line.quantity < 1000 ? line : undefined
          return <Button type="button" key={item.id} aria-label={(same ? "Adicionar mais um " : "Adicionar ") + item.name} disabled={!same && lines.length >= lineLimit} onClick={() => add(item, changes, same)}
            className="grid grid-rows-[auto_1fr_auto_auto] items-start justify-start justify-items-start gap-1 p-3.5 text-left leading-tight max-[759px]:p-2.5">
            <strong>{item.name}</strong>
            <small className="font-normal text-muted">{!kiosk && stations.filter(s => s !== "Packing" || stations.length === 1).map(s => stationName(s)).join(" + ")}</small>
            <span className="mt-2.5">{item.groups.some(group => group.options.some(o => o.price !== group.options[0].price)
              || (group.extraPrice !== undefined && (group.max ?? 1) > (group.min ?? 1) && (group.extraPrice || group.options[0].price))) && "A partir de "}
              {money(price)}</span>
            <small className="font-[650] text-ok">{same ? `+ Mais um · ${same.quantity} no pedido`
              : lines.some(line => line.productId === item.id) ? "+ Outra versão" : "+ Adicionar"}</small>
          </Button>
        })}</div>
      </section>
      <section className={`${section} ${page === "details" ? "grid content-start gap-4" : "hidden"}`} aria-label="Dados do pedido">
        {children}
        {issue && <p className="text-danger">{issue}</p>}
      </section>
      {checkout && page === "checkout" && <section className={`${section} grid content-start gap-4`} aria-label={checkout.title}>
        <Button type="button" variant="text" className="flex w-full items-center justify-between gap-2.5 text-left" onClick={() => setPage("cart")}>
          {count} {count === 1 ? "item" : "itens"} · {summary} <small className="shrink-0 font-[650] text-ok">Ver pedido</small>
        </Button>
        {checkout.content}
        {checkout.issue && <p role="status" className="m-0">{checkout.issue}</p>}
      </section>}
      <section className={`${section} ${page === "details" || (page === "checkout" && checkout) ? "hidden" : page === "menu" ? "max-[759px]:hidden" : ""}`} aria-label="Itens do pedido">
        <Button type="button" variant="text" className="mb-4 flex w-full items-center justify-between gap-2.5 text-left" onClick={() => setPage("details")}>
          {summary} <small className="shrink-0 font-[650] text-ok">{kiosk ? "Alterar" : "Editar dados"}</small>
        </Button>
        {!lines.length && <p>Escolha um produto no cardápio para começar.</p>}
        {lines.map(line => {
          const { price, parts, missing } = previewLine(line, menuItems)
          const open = editing === line.id
          const instructions = [...new Set(parts.map(p => p.instruction).filter(Boolean))].join(" · ")
          return <section className="min-w-0 border-0 border-t-2 border-solid border-ok pb-3 [overflow-wrap:anywhere]" key={line.id} id={line.id}>
            <div className="flex flex-wrap items-center justify-between gap-2 py-1">
              <Button variant="text" className="block flex-[1_1_130px] px-0 py-1 text-left" type="button" aria-expanded={open} onClick={() => setEditing(open ? "" : line.id)}>
                {line.name}<small className={hint}>{missing.length ? "A partir de " : ""}{money(price * line.quantity)} · {open ? "Recolher" : "Personalizar"}</small>
              </Button>
              <Stepper value={line.quantity} name={line.name} decreaseLabel={"Remover " + line.name} canIncrease={line.quantity < 1000}
                decrease={() => replace({ ...line, quantity: line.quantity - 1 })} increase={() => replace({ ...line, quantity: line.quantity + 1 })} />
            </div>
            {!open && instructions && <p className="text-warning">{instructions}</p>}
            {!open && line.notes && <p>{line.notes}</p>}
            {!open && missing.length > 0 && <Button variant="text" color="error" className="block px-0 py-1 text-left" type="button" onClick={() => complete(line.id)}>Escolha: {missing.join(", ")}</Button>}
            {open && <Options flag={flag} menuItems={menuItems} line={line} update={replace} />}
          </section>
        })}
        {note && lines.length > 0 && <Field className="border-0 border-t-2 border-solid border-ok pt-3" multiline minRows={2} maxRows={4}
          label={<span className="flex items-baseline justify-between gap-2">Observação do pedido
            {note.value && <small className="font-normal tabular-nums text-muted">{note.value.length}/200</small>}</span>}
          input={{ maxLength: 200, enterKeyHint: "done" }} value={note.value} onChange={event => note.change(event.target.value)} />}
        <Button className="mt-3 hidden max-[759px]:inline-flex" type="button" onClick={() => setPage("menu")}>+ Mais itens</Button>
      </section>
    </div>
    <div className="max-h-[calc(var(--visible-height,100dvh)*.42)] overflow-y-auto bg-white border-0 border-t border-solid border-rule px-[var(--space)] pt-2 pb-[max(8px,env(safe-area-inset-bottom))] short:py-1">
      {notice}
      {removed && <div className="mb-2 flex items-center justify-between gap-2.5" role="status">
        <span>{removed.line.name} removido</span>
        <Button type="button" disabled={saving || lines.length >= lineLimit} onClick={restore}>Desfazer</Button>
      </div>}
      <div className={`flex items-center justify-end gap-6 max-[759px]:justify-between max-[759px]:gap-2 [&_button]:min-h-[54px] [&_button]:min-w-[200px] max-[759px]:[&_button]:min-w-0 max-[759px]:[&_button]:px-2.5 short:[&_button]:min-h-12
        ${receiveLabel ? "flex-wrap max-[759px]:[&>div:first-child]:basis-full max-[759px]:[&_button]:flex-1" : "max-[759px]:[&_button]:max-w-[52%]"}`}>
        {kiosk && <span className="mr-auto text-muted max-[759px]:hidden">Pague no caixa</span>}
        <div className="grid leading-tight" aria-live="polite">
          <small className="text-sm font-normal text-muted">{missingLine ? "A partir de" : "Total"}{fee !== null && " · inclui " + money(fee) + " de entrega"}</small>
          <strong className="text-[1.35rem] max-[759px]:text-[1.15rem]">{money(total)}</strong>
          {kiosk && <small className="hidden text-[.85rem] max-[759px]:block">Pague no caixa</small>}
        </div>
        {page === "details" && detailsOnly ? <Button key="review-details" type="submit" variant="contained" color="primary" disabled={blocked || saving || !!issue}>{submitLabel}</Button>
          : page === "details" || (page === "menu" && lines.length > 0) ?
          <Button type="button" variant="contained" color="primary" onClick={() => setPage(lines.length ? "cart" : "menu")}>{lines.length ? "Ver pedido" : "Escolher itens"}</Button>
          : missingLine ? <Button type="button" onClick={() => complete(missingLine.id)}>Completar item</Button>
          : issue && lines.length ? <Button type="button" onClick={() => setPage("details")}>{detailsOnly !== undefined ? "Revisar dados" : "Revisar entrega"}</Button>
          : checkout && page !== "checkout" && lines.length ? <Button type="button" variant="contained" color="primary" onClick={() => setPage("checkout")}>Continuar</Button>
          : <>
            {receiveLabel && <Button key="receive" type="submit" name="receive" disabled={blocked || saving || !lines.length}>{receiveLabel}</Button>}
            <Button key="submit" type="submit" variant="contained" color="primary" disabled={blocked || saving || !lines.length || !!checkout?.issue}>
              {saving ? "Salvando…" : kiosk ? "Confirmar pedido" : submitLabel ?? "Adicionar à fila"}
            </Button>
          </>}
      </div>
    </div>
  </>
}
