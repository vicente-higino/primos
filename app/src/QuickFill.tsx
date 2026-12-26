import { financialDate, dateLabel } from "./finance"
import { addDays } from "./payments"
import { hasPhrase, togglePhrase } from "./phrases"
import { FilterButton, FilterGroup } from "./ui"

const row = "[&>button]:min-h-12 [&>button]:min-w-12 [&>button]:flex-[1_1_4rem] [&>button]:px-1.5"

/** Common answers as buttons that fill the field above, which stays free to type in. */
export default function QuickFill({ label, options, value, choose, className = row }: {
  label: string; options: readonly (readonly [value: string, name: string])[]; value: string; choose: (value: string) => void; className?: string
}) {
  if (!options.length) return null
  return <FilterGroup label={label} className={className}>
    {options.map(([option, name]) => <FilterButton key={option} type="button" pressed={value.trim() === option} onClick={() => choose(option)}>{name}</FilterButton>)}
  </FilterGroup>
}

const spans = [3, 5, 7, 30]
/** Days from today for an optional expiry date. The pressed one, tapped again, leaves no date. */
export function ExpiryDays({ value, choose }: { value: string; choose: (day: string) => void }) {
  const today = financialDate(Date.now())
  return <FilterGroup label="Vence em quantos dias" className={row}>
    {spans.map(days => { const day = addDays(today, days); return <FilterButton key={days} type="button" title={dateLabel(day)} pressed={value === day} onClick={() => choose(value === day ? "" : day)}>{days} dias</FilterButton> })}
  </FilterGroup>
}

/** Phrases that go into a note, or come out of it, one tap each. */
export function Phrases({ label, phrases, value, change, limit }: { label: string; phrases: string[]; value: string; change: (value: string) => void; limit: number }) {
  if (!phrases.length) return null
  return <FilterGroup label={label} className="[&>button]:min-h-12 [&>button]:flex-[1_1_7.5rem] [&>button]:px-2">
    {phrases.map(phrase => { const next = togglePhrase(value, phrase); return <FilterButton key={phrase} type="button" pressed={hasPhrase(value, phrase)}
      disabled={next.length > limit} onClick={() => change(next)}>{phrase}</FilterButton> })}
  </FilterGroup>
}

const tables = Array.from({ length: 12 }, (_, i) => String(i + 1))
/** Mesa 1 to 12. Others are typed. The pressed one, tapped again, leaves no name. */
export function TableButtons({ value, choose, disabled }: { value: string; choose: (name: string) => void; disabled?: boolean }) {
  return <div className="grid gap-1.5"><span aria-hidden className="text-[.94rem] font-semibold">Mesa</span>
    <FilterGroup label="Mesa" className="grid grid-cols-6 gap-2">
      {tables.map(n => { const name = "Mesa " + n, on = value.trim() === name; return <FilterButton key={n} type="button" aria-label={name} className="min-h-12 min-w-0 px-0" disabled={disabled} pressed={on} onClick={() => choose(on ? "" : name)}>{n}</FilterButton> })}
    </FilterGroup></div>
}
