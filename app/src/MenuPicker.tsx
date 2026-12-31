import { countedQuery, findProducts, type Found } from "./productSearch"
import { changeBlocks, pinLines, tapsSaved, type ReadyShortcut } from "./shortcuts"
import { ShortcutCard } from "./ShortcutCards"
import type { RepeatFlag } from "./review"
import SearchField from "./SearchField"
import { memo, useCallback, useDeferredValue, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import type { Group, MenuItem, Option, Product } from "./catalog"
import { componentChoices, halfKeys, initialChoices, removableNames, minimumCharge, extraCount, usesHalves, linePreview, prepare, previewLine, productFor, quickGroup, sameChoices, standardChoices, tapOption, type Choices, type Draft } from "./recipes"
import { duplicateLine, lineLimit, plainLine, replaceLine, restoreLine, splitLine, type RemovedLine } from "./cart"
import { itemPhrases, orderPhrases } from "./phrases"
import { Phrases } from "./QuickFill"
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

/** A mouse is the main pointer, so a physical keyboard is likely and focusing a field opens no on-screen one. */
const withKeyboard = () => matchMedia("(hover: hover) and (pointer: fine)").matches

const splits = [["whole", "Inteira"], ["split", "Meio a meio"]] as const

/** Pizza flavours: one flavour for the whole pizza, or one per half. Always buttons, however many there are. Stored under the half keys either way. */
function Halves({ group, changes, set, flag, halved }: { group: Group; changes: Choices; set: (values: Choices) => void; flag?: boolean; /** Added by Meio a meio in the menu. */ halved?: boolean }) {
  const [first, second] = halfKeys.map(key => changes[key] ?? group.defaultLabel ?? "")
  // One half still open counts too, so reopening or recovering the item shows the flavour already chosen.
  const [split, setSplit] = useState(first !== second || !!halved)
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
      return <ChoiceGroup key={key} className={optionRow} label={key} value={value}
        change={choice => set({ [key]: choice })} hint={value && toppings(value)} error={flag && !value ? "Escolha um sabor" : undefined} options={flavours(1)} />
    }) : <ChoiceGroup className={optionRow} label="Sabor" value={first === second ? first : ""}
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

export function Options({ line, update, menuItems, child = false, hideNotes = false, flag = false, expanded = false, halved, tools }: {
  /** Show Retirar and Adicionais open from the start. Inside a combo the add-ons stay folded, or the next item would be far below. */
  expanded?: boolean
  halved?: boolean
  /** Shortcuts for the whole item, beside its recipe. Each keeps its place while it does not apply, so the options below never move. */
  tools?: ReactNode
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

  const recipe = item.parts.length > 0 && <small className={hint}>{description(item)}</small>
  const notes = !child && !hideNotes && <>
    <Field className={`${optionRow} pt-3`} multiline minRows={2} maxRows={4}
      label={<span className="flex items-baseline justify-between gap-2">Observação para a cozinha
        {line.notes && <small className="font-normal tabular-nums text-muted">{line.notes.length}/140</small>}</span>}
      input={{ "aria-label": "Observação · " + line.name, maxLength: 140, enterKeyHint: "done" }}
      value={line.notes ?? ""} onChange={event => update({ ...line, notes: event.target.value })} />
    {expanded && <Phrases label="Frases para a cozinha" phrases={itemPhrases(preview.stations)} limit={140} value={line.notes ?? ""} change={notes => update({ ...line, notes })} />}
  </>
  // An item with a choice still to make, such as the flavour of a can, comes before one that is only changed now and then.
  const asks = (id: string) => { const part = productFor(menuItems, id); return quickGroup(part) || part.groups.some(g => g.halves) ? 0 : 1 }

  return <div>
    {tools ? <div className="flex items-start justify-between gap-2"><div className="min-w-0 flex-1">{recipe}</div>{tools}</div> : recipe}
    {item.components?.toSorted((a, b) => asks(a.productId) - asks(b.productId)).map(component => {
      const product = productFor(menuItems, component.productId)
      const prefix = "@" + product.id + ":"
      const childLine = { ...line, name: product.name, productId: product.id, changes: componentChoices(line.changes, product.id) }
      return <fieldset key={product.id} className="my-3 min-w-0 border border-solid border-rule px-3 py-2">
        <legend className="px-[5px] font-bold">{component.quantity}× {product.name}</legend>
        <small className={hint}>Escolhas por unidade · +{money((prepare({ ...product, base: 0 }, childLine.changes, true).price - product.groups.reduce((sum, group) => sum + minimumCharge(group), 0)) * component.quantity)} no combo</small>
        <Options child expanded={expanded} flag={flag} line={childLine} menuItems={menuItems} update={edited => {
          const changes = Object.fromEntries(Object.entries(line.changes).filter(([key]) => !key.startsWith(prefix)))
          for (const [key, value] of Object.entries(edited.changes)) changes[prefix + key] = value
          update({ ...line, changes })
        }} />
      </fieldset>
    })}
    {item.groups.map(group => {
      if (group.halves) return <Halves key={group.label} group={group} changes={line.changes} set={chooseAll} flag={unanswered(group.label)} halved={halved} />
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
              const tap = tapOption(group, option, line.changes)
              const swap = () => { if (tap.units) chooseAll(Object.fromEntries([...tap.units].map(([k, n]) => [k, n ? String(n) : ""]))) }
              return <div className={`${optionRow} flex flex-wrap items-center justify-between gap-2 font-semibold`} key={key}>
                <button type="button" aria-label={(tap.adds ? "Mais 1 · " : "Trocar para ") + option.label}
                  disabled={option.stockOut || !tap.units} onClick={swap} className={nameTap}>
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
      // A pizza's flavours already set its price, so any other choice adds to it.
      const adds = child || !!item.base || item.groups.some(g => g.halves)
      const price = (option: Option) => {
        const amount = option.price + (min === 0 ? group.extraPrice ?? 0 : 0)
        return child && amount === included ? "incluso"
          : amount ? (adds ? "+" : "") + money(amount - included) : ""
      }
      // Buttons for up to twelve options, such as the flavours of a can. Longer groups stay a select.
      return <ChoiceGroup key={group.label} className={optionRow} label={group.label} disabled={fixed} value={value} maxButtons={12}
        placeholder="Escolha uma opção" change={choice => choose(group.label, choice)} error={unanswered(group.label) ? "Escolha uma opção" : undefined}
        hint={pizza && selected && !selected.parts.every(part => selected.label.endsWith(part.name)) && selected.parts.map(part => part.name.split(" · ")[0]).join(", ")}
        options={[...(min === 0 ? [["", "Nenhuma"] as const] : []), ...group.options.map(option => [option.label, option.label,
          { disabled: option.stockOut, detail: [option.stockOut && "esgotado", price(option)].filter(Boolean).join(" · ") }] as const)]} />
    })}
    {removable.length > 0 && <details className="group/section" open={expanded || undefined}>
      <Section label="Retirar ingredientes" count={removedCount} limit={removable.length} />
      <div className="mb-2.5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,104px),1fr))] gap-2">{removable.map(name => {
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
    {/* The many add-ons of a pizza, set per half, would put the note out of reach. */ pizza && notes && <div className="pb-3">{notes}</div>}
    {item.extras.length > 0 && <details className="group/section" open={expanded && !child || undefined}>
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
    {!pizza && notes}
  </div>
}

/** What a folded cart line differs in: choices, then what leaves and what is added, one per line of text. */
function LineSummary({ line, parts }: { line: Draft; parts: ReturnType<typeof previewLine>["parts"] }) {
  const blocks = changeBlocks(line, parts)
  const rank = (text: string) => text.startsWith("Sem ") ? 1 : text.startsWith("+ ") ? 2 : 0
  if (!blocks.length && !line.notes?.trim()) return null
  return <div className="grid gap-1 pb-1 text-[.94rem] leading-snug">
    {blocks.map(({ component, name, changes }) => <ul key={component ?? ""} className="m-0 flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0">
      {name && <li className="basis-full text-muted">{name}</li>}
      {changes.toSorted((a, b) => rank(a) - rank(b)).map(text => <li key={text}
        className={["text-ink", "font-semibold text-danger", "font-semibold text-ok"][rank(text)]}>{text}</li>)}
    </ul>)}
    {line.notes?.trim() && <p className="m-0 font-semibold text-warning"><span className="font-normal">Obs. · </span>{line.notes}</p>}
  </div>
}

/** What a card of the menu shows, worked out once for each product until the menu changes. */
type Facts = { price: number; from: boolean; stations: string[]; initial: Choices; quick?: Group; halves: boolean }
function factsOf(item: MenuItem, items: MenuItem[]): Facts {
  const { price, stations } = prepare(item, {}, true, items)
  return { price, stations: stations.filter(s => s !== "Packing" || stations.length === 1), initial: initialChoices(item, items), quick: quickGroup(item), halves: !item.components?.length && item.groups.some(g => g.halves),
    from: item.groups.some(group => group.options.some(o => o.price !== group.options[0].price)
      || (group.extraPrice !== undefined && (group.max ?? 1) > (group.min ?? 1) && (group.extraPrice || group.options[0].price))) }
}
/** Which way of adding a product was tapped: as it is, with this option of its one choice, or a pizza of two flavours. */
type Way = { label?: string; halved?: boolean }

/**
 * A product of the menu. One tap adds it, and what would be the second tap is offered beside it: the flavour of a can, or
 * Meio a meio. Drawn again only when something on it changes, since every letter typed in the order passes by here.
 */
const ProductCard = memo(function ProductCard({ found, facts, place, units, price, had, other, full, unpacked, next, press }: {
  found: Found; facts: Facts; place: string; units: number; /** With the choice the search named. */ price: number
  /** Units of the untouched line a tap would join, for the product and then for each option, separated by commas. */
  had: string
  other: boolean; full: boolean; unpacked: boolean; next: boolean; press: (found: Found, way: Way, units: number) => void
}) {
  const { item, choice } = found, { quick, halves } = facts, set = choice?.set ? choice : undefined
  const [own, ...each] = had.split(",").map(Number)
  const options = set || unpacked ? undefined : quick?.options
  // On a narrow menu many options go below their product, which then takes a single low row.
  const many = !!options && options.length > 3, low = many ? "@max-[519px]:col-start-2 @max-[519px]:mt-0 @max-[519px]:justify-self-end" : ""
  const priced = !!options && options.some(o => o.price !== options[0].price)
  const main = <Button type="button" aria-label={(own ? "Adicionar mais um " : "Adicionar ") + item.name + (set ? " · " + set.label : "")} disabled={unpacked || (!own && full)} onClick={() => press(found, {}, units)}
    className={`grid grid-rows-[auto_1fr_auto_auto] items-start justify-start justify-items-start gap-1 p-3.5 text-left leading-tight max-[759px]:p-2.5 ${many ? "@max-[519px]:col-span-full @max-[519px]:grid-cols-[1fr_auto] @max-[519px]:grid-rows-2 @max-[519px]:justify-stretch @max-[519px]:py-2" : ""} ${next ? "border-pressed shadow-[inset_0_0_0_1px_var(--color-pressed)]" : ""}`}>
    <strong>{item.name}{choice && <span className="block font-semibold text-ok">{choice.group} · {choice.label}</span>}</strong>
    <small className="font-normal text-muted">{place}</small>
    <span className={"mt-2.5 " + (many ? low + " @max-[519px]:row-start-1" : "")}>{facts.from && "A partir de "}{money(price)}</span>
    <small className={(unpacked ? "font-[650] text-warning " : "font-[650] text-ok ") + (many ? low + " @max-[519px]:row-start-2" : "")}>{unpacked ? "Sem embalagem" : own ? `+ Mais ${units > 1 ? units : "um"} · ${own} no pedido`
      : units > 1 ? "+ Adicionar " + units : other ? "+ Outra versão" : "+ Adicionar"}{next && !unpacked && " · Enter"}</small>
  </Button>
  const beside = "min-w-0 flex-col gap-0 px-1.5 text-[.92rem] leading-tight [overflow-wrap:anywhere]"
  if (options) return <div className={`${many ? "col-span-full" : "col-span-2"} grid grid-cols-subgrid gap-[inherit]`}>
    {main}
    <div role="group" aria-label={"Opções de " + item.name} className={`col-end-[-1] grid auto-rows-[minmax(48px,1fr)] grid-cols-[repeat(auto-fit,minmax(80px,1fr))] gap-2 ${many ? "col-start-2 @max-[519px]:col-start-1" : "col-start-2"}`}>
      {options.map((option, index) => <Button type="button" key={option.label} aria-label={(each[index] ? "Adicionar mais um " : "Adicionar ") + item.name + " · " + option.label}
        disabled={option.stockOut || (!each[index] && full)} onClick={() => press(found, { label: option.label }, units)} className={beside}>
        <span>{option.label}</span>{(option.stockOut || each[index] > 0 || (priced && (option.price > 0 || !item.base))) && <small className={each[index] ? "font-[650] text-ok" : "font-normal"}>{option.stockOut ? "esgotado" : each[index] ? each[index] + " no pedido" : (item.base ? "+" : "") + money(option.price)}</small>}
      </Button>)}
    </div>
  </div>
  if (halves && !unpacked) return <div className="col-span-2 grid grid-cols-subgrid gap-[inherit]">
    {main}
    <Button type="button" aria-label={"Adicionar " + item.name + " · Meio a meio"} disabled={full} onClick={() => press(found, { halved: true }, units)} className={beside}>
      <strong>Meio a meio</strong><small className="font-normal text-muted">{item.name}</small>
    </Button>
  </div>
  return main
})

/** An item of the order. Lines keep their identity until they change, so typing in one never draws the others again. */
const CartLine = memo(function CartLine({ line, menuItems, open, flag, halved, warning, full, toggle, duplicate, split, complete, replace, reset }: {
  line: Draft; menuItems: MenuItem[]; open: boolean; flag: boolean; halved: boolean; warning?: string; full: boolean
} & CartActions) {
  const { price, parts, missing } = linePreview(line, menuItems)
  const item = productFor(menuItems, line.productId)
  const optional = item.removable.length > 0 || item.extras.length > 0 || !!item.components?.length || item.groups.some(g => (g.min ?? 1) === 0 || (g.max ?? 1) > 1 || g.defaultLabel)
  const changed = open && optional && (!!line.notes?.trim() || !sameChoices(line.changes, standardChoices(item, line.changes, menuItems)))
  const tool = "min-w-0 px-2 text-[.88rem] leading-tight"
  return <section className="min-w-0 border-0 border-t-2 border-solid border-ok pb-3 [overflow-wrap:anywhere]" id={line.id}>
    <div className="flex flex-wrap items-center justify-between gap-2 py-1">
      <Button variant="text" className="block flex-[1_1_110px] px-0 py-1 text-left" type="button" aria-expanded={open} onClick={() => toggle(line.id)}>
        {line.name}<small className={hint}>{/* Left out while open: it would wrap on phones and move the controls below. */ missing.length && !open ? "A partir de " : ""}{money(price * line.quantity)} · {open ? "Recolher" : "Personalizar"}</small>
      </Button>
      <Button type="button" variant="text" className="min-w-14 flex-col gap-0.5 px-1 text-[.8rem]" disabled={full}
        aria-label={"Duplicar " + line.name} onClick={() => duplicate(line)}>
        <svg aria-hidden viewBox="0 0 24 24" className="size-5 fill-none stroke-current stroke-2"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V4H4v12h4" /></svg>
        Duplicar
      </Button>
      <Stepper className="gap-1.5" value={line.quantity} name={line.name} decreaseLabel={"Remover " + line.name} canIncrease={line.quantity < 1000}
        decrease={() => replace({ ...line, quantity: line.quantity - 1 })} increase={() => replace({ ...line, quantity: line.quantity + 1 })} />
    </div>
    {warning && <p className="mb-1 rounded-md bg-[#fff0e8] px-2 py-1.5 font-semibold text-danger">Confira · {warning}</p>}
    {!open && <LineSummary line={line} parts={parts} />}
    {!open && missing.length > 0 && <Button variant="text" color="error" className="block px-0 py-1 text-left" type="button" onClick={() => complete(line.id)}>Escolha: {missing.join(", ")}</Button>}
    {open && <Options expanded flag={flag} halved={halved} menuItems={menuItems} line={line} update={replace} tools={(optional || item.groups.length > 0) && <div className="flex shrink-0 gap-1">
      <Button type="button" variant="text" className={`${tool} ${line.quantity > 1 ? "" : "invisible"}`} disabled={full} aria-label={"Separar 1 " + line.name} onClick={() => split(line)}>Separar 1</Button>
      {optional && <Button type="button" variant="text" className={`${tool} max-w-[84px] ${changed ? "" : "invisible"}`} onClick={() => reset(line)}>Voltar ao padrão</Button>}
    </div>} />}
  </section>
})
type CartActions = { toggle: (id: string) => void; duplicate: (line: Draft) => void; split: (line: Draft) => void; complete: (id: string) => void
  replace: (line: Draft) => void; reset: (line: Draft) => void }

/** The same function on every render, always running the latest one, for the memoized parts above. */
function useStable<A extends unknown[]>(action: (...args: A) => void) {
  const latest = useRef(action)
  useLayoutEffect(() => { latest.current = action })
  return useCallback((...args: A) => latest.current(...args), [])
}

type Page = "menu" | "cart" | "details" | "checkout" | "aside"

export function MenuPicker({ packed, note, title, submitLabel, lines, update, newId, menuItems, startDetails, children, close, summary, detailsOnly, total, issue, fee, saving, unconfirmed = false, blocked, notice, receiveLabel, checkout, frequent = [], flags = [], cartNotice, suggestion, together, benefits, combinations, aside }: {
  /** Something to read while keying in the order: a column of its own on wide screens, a page on the others. count: what arrived since it opened. */
  aside?: { title: string; content: ReactNode; count: number }
  /** Combinations offered above Mais pedidos. add puts one in the order and returns its first line. */
  combinations?: { list: ReadyShortcut[]; add: (shortcut: ReadyShortcut) => string
    /** Menu editors only: pin the items of this order, or order, rename and remove pins. */
    pin?: () => void; manage?: () => void }
  /** The order leaves the restaurant, so products without packaging cannot be added. */
  packed?: boolean
  /** Product ids that open the menu as Mais pedidos. */
  frequent?: string[]
  /** Lines of a repeated order to check, each until its choices change. */
  flags?: RepeatFlag[]
  /** Shown above the items. */
  cartNotice?: ReactNode
  /** Shown while the order has no items, such as a customer's last orders. */
  suggestion?: ReactNode
  /** Up to three products that go with the order, under its items. A tap adds one as the menu does. */
  together?: MenuItem[]
  /** Offers and balances, under the items. Absent while the restaurant has none in force. */
  benefits?: ReactNode
  /** Last step before saving, such as Recebimento for deliveries. Its issue keeps the order from being saved. */
  checkout?: { title: string; content: ReactNode; issue: string }
  /** Note for the whole order, edited below the items. */
  note?: { value: string; change: (value: string) => void }
  /** Main submit button, named "receive": saves and goes on to the payment. The plain one then says the order is unpaid. */
  receiveLabel?: string
  menuItems: MenuItem[]
  lines: Draft[]
  update: (lines: Draft[]) => void
  newId: () => string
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
  /** The last submission got no answer: the items stay as sent, and the only step is sending them again. */
  unconfirmed?: boolean
  blocked: boolean
  notice: ReactNode
}) {
  const { stationName } = useStations()
  const [page, turn] = useState<Page>(startDetails === "always" ? "details" : lines.length || cartNotice ? "cart" : startDetails ? "details" : "menu")
  const [read, setRead] = useState(0), unread = aside && page !== "aside" ? aside.count - read : 0
  function setPage(next: Page) {
    if (aside && (page === "aside" || next === "aside")) setRead(aside.count)
    turn(next)
  }
  /** The last item removed, or the last one put back to standard with what it had before. */
  const [last, setUndo] = useState<{ removed: RemovedLine } | { before: Draft; after: Draft }>()
  // Changed since, in any way, an item no longer goes back to what it was before.
  const undo = last && ("removed" in last || lines.includes(last.after)) ? last : undefined
  const count = lines.reduce((sum, line) => sum + line.quantity, 0)
  const missingLine = lines.find(line => linePreview(line, menuItems).missing.length)
  const categories = useMemo(() => [...new Set(menuItems.map(item => item.category))], [menuItems])
  const facts = useMemo(() => new Map(menuItems.map(item => [item.id, factsOf(item, menuItems)])), [menuItems])
  // Kept for as long as the order is open, so products never move under a finger.
  const [usual] = useState(() => frequent.filter(id => menuItems.some(item => item.id === id)))
  const favourites = usual.length > 2 || !!combinations?.list.length
  const [chosen, setCategory] = useState(favourites ? "" : categories[0])
  const category = chosen === "" && favourites || categories.includes(chosen) ? chosen : categories[0]
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState("")
  // Set by "Completar item": open editors outline each required choice still missing.
  const [flag, setFlag] = useState(false)
  // The pizzas added by Meio a meio, which open on the two halves.
  const [halved, setHalved] = useState<readonly string[]>([])
  const query = search.trim()
  // On a slow tablet the letters appear at once and the products right after.
  const shown = useDeferredValue(query)
  const { sections, units } = useMemo((): { sections: { title?: string; products: Found[] }[]; units: number } => {
    const plain = (list: MenuItem[]): Found[] => list.map(item => ({ item }))
    if (shown) {
      const { units, text } = countedQuery(shown), products = findProducts(menuItems, text)
      return { sections: [{ products }], units }
    }
    return { units: 1, sections: category === "" ? [
      { title: "Mais pedidos", products: plain(usual.flatMap(id => menuItems.find(item => item.id === id) ?? [])) },
      { title: usual.length ? "Outros produtos" : "Produtos", products: plain(menuItems.filter(item => !usual.includes(item.id))) },
    ] : [{ products: plain(menuItems.filter(item => item.category === category)) }] }
  }, [menuItems, shown, category, usual])
  const [keyboard] = useState(withKeyboard)
  const menuArea = useRef<HTMLElement>(null)
  const searchField = useRef<HTMLDivElement>(null)
  const footer = useRef<HTMLDivElement>(null)
  const focusSearch = () => searchField.current?.querySelector("input")?.focus()
  const detailsArea = useRef<HTMLElement>(null)
  const opened = useEffectEvent(() => {
    if (!keyboard) return
    if (page === "menu") focusSearch()
    // A delivery begins with the phone.
    const phone = detailsArea.current?.querySelector<HTMLInputElement>("input[type=tel]")
    if (page === "details" && phone && !phone.readOnly && !phone.value) phone.focus()
  })
  useEffect(() => opened(), [])
  // Staff shortcuts: / goes to the search and Ctrl+Enter presses the main button. Repeats of a held key are ignored.
  const shortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (saving || event.repeat || event.defaultPrevented) return
    if (event.key === "/" && !(event.target as Element).closest("input, textarea, select")) {
      event.preventDefault()
      // On a narrow window the menu may be behind the cart.
      if (!searchField.current?.offsetParent) setPage("menu")
      requestAnimationFrame(focusSearch)
    } else if (event.key === "Enter" && event.ctrlKey) {
      event.preventDefault()
      footer.current?.querySelector<HTMLElement>("[data-next]:enabled")?.click()
    }
  })
  useEffect(() => {
    const form = footer.current?.closest("form")
    const listen = (event: globalThis.KeyboardEvent) => shortcut(event)
    form?.addEventListener("keydown", listen)
    return () => form?.removeEventListener("keydown", listen)
  }, [])
  function show(name: string) {
    setCategory(name)
    setSearch("")
    menuArea.current?.scrollTo({ top: 0 })
  }
  function searchKey(event: KeyboardEvent) {
    if (event.key === "Escape" && search) {
      event.preventDefault()
      setSearch("")
    } else if (event.key === "Enter" && !event.ctrlKey && !event.nativeEvent.isComposing && keyboard && query) {
      event.preventDefault()
      // From the letters typed now: the products on the screen may still be those of the letter before.
      const { units, text } = countedQuery(query), [best, second] = findProducts(menuItems, text)
      if (!best || event.repeat || (packed && best.item.packagingOut) || (best.guess && second)) return
      const { changes, same } = addition(best)
      if (!same && lines.length >= lineLimit) return
      press(best, {}, units)
      setSearch("")
      // Products that still need a choice open on it; the others leave the search ready for the next one.
      if (!prepare(best.item, changes, true, menuItems).missing.length) requestAnimationFrame(focusSearch)
    }
  }

  function edit(id: string, required = false) {
    setPage("cart")
    setEditing(id)
    requestAnimationFrame(() => {
      const row = document.getElementById(id)
      // With choices flagged, go to the first one still missing.
      const gap = row?.querySelector("[data-missing]")
      ;(gap?.querySelector<HTMLElement>("button:enabled, select:enabled") ?? (required ? row?.querySelector<HTMLElement>("fieldset button:enabled, [role=group] button:enabled, fieldset select, fieldset input") : null) ?? row?.querySelector("button"))?.focus({ preventScroll: true })
      ;(gap ?? row)?.scrollIntoView({ block: gap ? "center" : "start" })
    })
  }
  function complete(id: string) {
    setFlag(true)
    edit(id)
  }

  function replace(line: Draft) {
    const result = replaceLine(lines, line)
    if (result.removed) setUndo({ removed: result.removed })
    update(result.lines)
  }
  /** The choices a product is added with, and the untouched line it would join. */
  function addition({ item, choice }: Found, label?: string, split = false) {
    const quick = label && facts.get(item.id)!.quick
    const changes = { ...facts.get(item.id)!.initial, ...(quick ? { [quick.label]: label } : choice?.set ? { [choice.group]: choice.label } : {}) }
    // An untouched whole pizza and one of two flavours wait for different choices.
    const line = plainLine(lines.filter(line => halved.includes(line.id) === split), item.id, changes)
    return { changes, same: line && line.quantity < 1000 ? line : undefined }
  }
  /** Units of the untouched line each tap on a card would join. */
  function had(found: Found) {
    const { quick } = facts.get(found.item.id)!
    if (!lines.some(line => line.productId === found.item.id)) return "0"
    return [undefined, ...quick?.options.map(o => o.label) ?? []].map(label => addition(found, label).same?.quantity ?? 0).join()
  }
  // Tapping a product again adds one more to its untouched line, even before required choices; customised lines stay separate versions.
  const press = useStable((found: Found, { label, halved: split = false }: Way, units: number) => {
    const { item } = found, { changes, same } = addition(found, label, split)
    if (same) return replace({ ...same, quantity: Math.min(1000, same.quantity + units) })
    if (lines.length >= lineLimit) return
    const id = newId()
    setFlag(false)
    if (split) setHalved([...halved, id])
    update([...lines, { id, productId: item.id, name: item.name, quantity: units, changes }])
    edit(id, keyboard && prepare(item, changes, true, menuItems).missing.length > 0)
  })
  // Everything goes in folded, each item with its choices in view and its own Personalizar.
  function addCombination(shortcut: ReadyShortcut) {
    const first = combinations!.add(shortcut)
    setFlag(false)
    setPage("cart")
    setEditing("")
    requestAnimationFrame(() => {
      const row = document.getElementById(first)
      // What is missing or changed is said above the items.
      if (shortcut.unavailable.length || shortcut.flags.length) row?.parentElement?.scrollTo({ top: 0 })
      else row?.scrollIntoView({ block: "nearest" })
    })
  }
  function duplicate(line: Draft) {
    const id = newId()
    setFlag(false)
    update(duplicateLine(lines, line.id, id))
    if (halved.includes(line.id)) setHalved([...halved, id])
    edit(id)
  }
  const actions: CartActions = {
    toggle: useStable((id: string) => setEditing(editing === id ? "" : id)),
    duplicate: useStable(duplicate), complete: useStable(complete), replace: useStable(replace),
    split: useStable((line: Draft) => {
      const id = newId()
      setFlag(false)
      if (halved.includes(line.id)) setHalved([...halved, id])
      update(splitLine(lines, line.id, id))
      edit(id)
    }),
    reset: useStable((line: Draft) => {
      const { notes: _, ...rest } = line, after = { ...rest, changes: standardChoices(productFor(menuItems, line.productId), line.changes, menuItems) }
      setUndo({ before: line, after })
      update(replaceLine(lines, after).lines)
    }),
  }

  function restore() {
    if (!undo) return
    setUndo(undefined)
    if ("removed" in undo) {
      update(restoreLine(lines, undo.removed))
      edit(undo.removed.line.id)
    } else {
      update(replaceLine(lines, undo.before).lines)
      edit(undo.before.id)
    }
  }

  // On a phone the order takes the place of the menu, so the second half of a double tap would change the new item.
  const tapped = useRef({ at: -Infinity, x: 0, y: 0 })
  const remember = (event: MouseEvent) => { if (event.detail) tapped.current = { at: event.timeStamp, x: event.clientX, y: event.clientY } }
  const guard = (event: MouseEvent) => {
    const { at, x, y } = tapped.current
    // Only the first tap after the menu can be one.
    tapped.current = { at: -Infinity, x, y }
    if (!event.detail || event.timeStamp - at > 300 || Math.hypot(event.clientX - x, event.clientY - y) > 20) return
    event.preventDefault()
    event.stopPropagation()
  }

  // Two or three rows on a phone; a longer list would leave too little room for the products.
  const sticky = categories.length + (favourites ? 1 : 0) <= 9
  // The scrollbar keeps its space, so opening an item does not move the controls sideways.
  const section = "min-w-0 overflow-y-auto [scrollbar-gutter:stable] overscroll-contain p-[var(--space)] scroll-p-[var(--space)]"
  const heading = `${pressed} max-[759px]:flex-auto max-[759px]:px-[5px] max-[759px]:text-[.92rem]`
  return <>
    <header className="flex items-center justify-between gap-2.5 border-0 border-b border-solid border-rule px-[var(--space)] py-2.5 max-[759px]:gap-1.5 max-[759px]:p-2 short:py-1 max-[374px]:flex-wrap">
      <Typography variant="h2" id="new-title" className="mr-auto max-[759px]:sr-only">{title ?? "Novo pedido"}</Typography>
      {aside && <Button type="button" className={`${heading} min-[1180px]:hidden`} aria-pressed={page === "aside"} onClick={() => setPage(page === "aside" ? lines.length ? "cart" : "menu" : "aside")}>{aside.title}{unread > 0 && ` (${unread})`}</Button>}
      <Button type="button" className={`${heading} hidden max-[759px]:inline-flex`} aria-pressed={page === "menu"} onClick={() => setPage("menu")}>Cardápio</Button>
      <Button type="button" className={heading} aria-pressed={page === "details"} onClick={() => setPage("details")}>Dados</Button>
      <Button type="button" className={heading} aria-pressed={page === "cart"} onClick={() => setPage("cart")}>Pedido ({count})</Button>
      <Button type="button" className="text-[1.4rem] leading-none" aria-label="Fechar" disabled={saving} onClick={close}>×</Button>
    </header>
    <div className={`grid min-h-0 grid-cols-[minmax(0,1fr)_clamp(380px,40%,560px)] max-[759px]:grid-cols-[minmax(0,1fr)] ${aside ? "min-[1180px]:grid-cols-[minmax(270px,24%)_minmax(0,1fr)_clamp(380px,32%,520px)]" : ""}`} inert={saving || unconfirmed}>
      {/* Reversed, it opens at the newest and stays there as more arrives. */}
      {aside && <section tabIndex={0} aria-label={aside.title} className={`${section} flex flex-col-reverse border-0 border-r border-solid border-rule bg-canvas max-[1179px]:order-last ${page === "aside" ? "" : "max-[1179px]:hidden"}`}><div className="mb-auto">{aside.content}</div></section>}
      <section ref={menuArea} onClickCapture={remember} className={`${section} ${sticky ? "scroll-pt-[190px] short:scroll-pt-[var(--space)]" : ""} border-0 border-r border-solid border-rule bg-[#f5f6f3] ${page === "menu" ? "" : "max-[759px]:hidden"}`} aria-label="Cardápio">
        {/* Search and categories stay in reach while the products scroll. */}
        <div className={`-mx-[var(--space)] -mt-[var(--space)] mb-2 grid gap-2.5 bg-[#f5f6f3] px-[var(--space)] pt-[var(--space)] pb-2 max-[759px]:gap-2 ${sticky ? "sticky -top-[var(--space)] z-10 short:static" : ""}`}>
          <SearchField field={searchField} label="Buscar produto" placeholder={keyboard ? "Buscar no cardápio (tecla /)" : "Buscar no cardápio"} value={search} update={setSearch} onKey={searchKey} />
          <FilterGroup label="Categorias" className={`max-[759px]:grid max-[759px]:grid-cols-3 max-[340px]:grid-cols-2 ${query ? "max-[759px]:hidden short:hidden" : ""}`}>
            {(favourites ? ["", ...categories] : categories).map(name =>
              <FilterButton type="button" key={name} className="min-w-0 grow px-[9px] text-[.92rem] leading-tight max-[759px]:px-1" pressed={!query && name === category}
                onClick={() => show(name)}>{name || "Mais pedidos"}</FilterButton>)}</FilterGroup>
        </div>
        {!sections.some(({ products }) => products.length) && <p role="status">Nenhum produto encontrado.</p>}
        {lines.length >= lineLimit && <p role="status">Limite de {lineLimit} itens diferentes por pedido.</p>}
        {!shown && category === "" && !!combinations?.list.length && <div className="mb-5">
          <div className="mb-2 flex min-h-12 items-center justify-between gap-2">
            <h3 className="m-0 text-base">Combinações</h3>
            {combinations.manage && <Button type="button" variant="text" onClick={combinations.manage}>Organizar</Button>}
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-2.5 max-[759px]:grid-cols-[repeat(auto-fill,minmax(min(100%,138px),1fr))] max-[759px]:gap-2">
            {combinations.list.map(shortcut => <ShortcutCard key={shortcut.key} shortcut={shortcut} disabled={lines.length + shortcut.ready.length > lineLimit}
              add={() => addCombination(shortcut)} />)}
          </div>
        </div>}
        {sections.map(({ title, products }, index) => <div key={title ?? ""}>
        {title && products.length > 0 && <h3 className={`mb-2 text-base ${index ? "mt-5" : "mt-0"}`}>{title}</h3>}
        <div className="@container"><div className="grid grid-flow-dense grid-cols-[repeat(auto-fill,minmax(min(100%,170px),1fr))] gap-2.5 max-[759px]:grid-cols-[repeat(auto-fill,minmax(min(100%,138px),1fr))] max-[759px]:gap-2">{products.map((found, position) =>
          // Enter in the search adds the first result, unless a misspelt word leaves more than one.
          <ProductCard key={found.item.id} found={found} facts={facts.get(found.item.id)!} place={facts.get(found.item.id)!.stations.map(s => stationName(s)).join(" + ")} units={units} had={had(found)}
            price={found.choice?.set ? prepare(found.item, { [found.choice.group]: found.choice.label }, true, menuItems).price : facts.get(found.item.id)!.price}
            other={lines.some(line => line.productId === found.item.id)} full={lines.length >= lineLimit} unpacked={!!packed && !!found.item.packagingOut}
            next={keyboard && !!shown && position === 0 && !(found.guess && products.length > 1)} press={press} />)}</div></div></div>)}
      </section>
      <section ref={detailsArea} className={`${section} ${page === "details" ? "grid content-start gap-4" : "hidden"}`} aria-label="Dados do pedido">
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
      <section onClickCapture={guard} className={`${section} ${page === "details" || (page === "checkout" && checkout) ? "hidden" : page === "menu" ? "max-[759px]:hidden" : page === "aside" ? "max-[1179px]:hidden" : ""}`} aria-label="Itens do pedido">
        <Button type="button" variant="text" className="mb-4 flex w-full items-center justify-between gap-2.5 text-left" onClick={() => setPage("details")}>
          {summary} <small className="shrink-0 font-[650] text-ok">Editar dados</small>
        </Button>
        {cartNotice}
        {!lines.length && suggestion}
        {!lines.length && <p>Escolha um produto no cardápio para começar.</p>}
        {lines.map(line => <CartLine key={line.id} line={line} menuItems={menuItems} open={editing === line.id} flag={flag} halved={halved.includes(line.id)} full={lines.length >= lineLimit}
          warning={flags.find(flag => flag.id === line.id && flag.changes === line.changes)?.text} {...actions} />)}
        {!!together?.length && !missingLine && <div role="group" aria-label="Combina com este pedido" className="border-0 border-t-2 border-solid border-ok py-3">
          <span className="font-semibold">Combina com este pedido</span>
          <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-2">{together.map(item => { const { changes, same } = addition({ item })
            return <Button type="button" key={item.id} aria-label={"Adicionar " + item.name} disabled={!same && lines.length >= lineLimit} onClick={() => press({ item }, {}, 1)} className="min-h-12 justify-between gap-2 text-left leading-tight"><span>+ {item.name}</span><small className="shrink-0 font-normal text-muted">{prepare(item, changes, true, menuItems).missing.length > 0 && "a partir de "}{money(prepare(item, changes, true, menuItems).price)}</small></Button> })}</div>
        </div>}
        {note && lines.length > 0 && <Field className="border-0 border-t-2 border-solid border-ok pt-3" multiline minRows={2} maxRows={4}
          label={<span className="flex items-baseline justify-between gap-2">Observação do pedido
            {note.value && <small className="font-normal tabular-nums text-muted">{note.value.length}/200</small>}</span>}
          input={{ maxLength: 200, enterKeyHint: "done" }} value={note.value} onChange={event => note.change(event.target.value)} />}
        {note && lines.length > 0 && <div className="mt-2"><Phrases label="Frases para o pedido" phrases={orderPhrases} limit={200} value={note.value} change={note.change} /></div>}
        {lines.length > 0 && benefits}
        {/* Keeps the space of Fixar combinação while it does not apply, so a first choice near the end never moves the list. */}
        <div className={`mt-3 flex flex-wrap items-center justify-between gap-2 empty:hidden ${combinations?.pin && lines.length ? "min-h-12" : ""}`}>
          <Button className="hidden max-[759px]:inline-flex" type="button" onClick={() => setPage("menu")}>+ Mais itens</Button>
          {combinations?.pin && !missingLine && lines.length <= pinLines && tapsSaved(lines, menuItems) > 0
            && <Button className="ml-auto" type="button" variant="text" onClick={combinations.pin}>Fixar combinação</Button>}
        </div>
      </section>
    </div>
    <div ref={footer} className="max-h-[calc(var(--visible-height,100dvh)*.42)] overflow-y-auto bg-white border-0 border-t border-solid border-rule px-[var(--space)] pt-2 pb-[max(8px,env(safe-area-inset-bottom))] short:py-1">
      {notice}
      {undo && <div className="mb-2 flex items-center justify-between gap-2.5" role="status">
        <span>{"removed" in undo ? undo.removed.line.name + " removido" : undo.before.name + " voltou ao padrão"}</span>
        <Button type="button" disabled={saving || unconfirmed || ("removed" in undo && lines.length >= lineLimit)} onClick={restore}>Desfazer</Button>
      </div>}
      <div className={`flex items-center justify-end gap-6 max-[759px]:justify-between max-[759px]:gap-2 [&_button]:min-h-[54px] [&_button]:min-w-[200px] max-[759px]:[&_button]:min-w-0 max-[759px]:[&_button]:px-2.5 short:[&_button]:min-h-12
        ${receiveLabel ? "flex-wrap max-[759px]:[&>div:first-child]:basis-full max-[759px]:[&_button]:flex-1" : "max-[759px]:[&_button]:max-w-[52%]"}`}>
        <div className="grid leading-tight" aria-live="polite">
          <small className="text-sm font-normal text-muted">{missingLine ? "A partir de" : "Total"}{fee !== null && " · inclui " + money(fee) + " de entrega"}</small>
          <strong className="text-[1.35rem] max-[759px]:text-[1.15rem]">{money(total)}</strong>
        </div>
        {unconfirmed ? <Button key="again" data-next type="submit" variant="contained" color="primary" disabled={blocked || saving}>{saving ? "Salvando…" : "Tentar novamente"}</Button>
          : page === "details" && detailsOnly ? <Button key="review-details" data-next type="submit" variant="contained" color="primary" disabled={blocked || saving || !!issue}>{submitLabel}</Button>
          : page === "details" || page === "aside" || (page === "menu" && lines.length > 0) ?
          <Button type="button" data-next variant="contained" color="primary" onClick={() => setPage(lines.length ? "cart" : "menu")}>{lines.length ? "Ver pedido" : "Escolher itens"}</Button>
          : missingLine ? <Button type="button" data-next onClick={() => complete(missingLine.id)}>Completar item</Button>
          : issue && lines.length ? <Button type="button" data-next onClick={() => setPage("details")}>{detailsOnly !== undefined ? "Revisar dados" : "Revisar entrega"}</Button>
          : checkout && page !== "checkout" && lines.length ? <Button type="button" data-next variant="contained" color="primary" onClick={() => setPage("checkout")}>Continuar</Button>
          : <>
            {receiveLabel && <Button key="unpaid" type="submit" className="flex-col gap-0 leading-tight" disabled={blocked || saving || !lines.length}
              aria-label={submitLabel ?? "Adicionar à fila"} aria-describedby="unpaid-hint">
              {submitLabel ?? "Adicionar à fila"}<small id="unpaid-hint" className={`text-[.85rem] ${lines.length ? "text-warning" : ""}`}>Falta pagar</small>
            </Button>}
            {receiveLabel ? <Button key="receive" data-next type="submit" name="receive" variant="contained" color="success" disabled={blocked || saving || !lines.length}>
              {saving ? "Salvando…" : receiveLabel}
            </Button> : <Button key="submit" data-next type="submit" variant="contained" color="primary" disabled={blocked || saving || !lines.length || !!checkout?.issue}>
              {saving ? "Salvando…" : submitLabel ?? "Adicionar à fila"}
            </Button>}
          </>}
      </div>
    </div>
  </>
}
