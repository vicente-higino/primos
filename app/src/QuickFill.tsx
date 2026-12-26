import { financialDate, dateLabel } from "./finance"
import { addDays } from "./payments"
import { hasPhrase, togglePhrase } from "./phrases"
import { FilterButton, FilterGroup } from "./ui"

const row = "[&>button]:min-h-12 [&>button]:min-w-12 [&>button]:flex-[1_1_4rem] [&>button]:px-1.5"

/** Common answers as buttons that fill the field above, which stays free to type in. */
export default function QuickFill({ label, options, value, choose, className = "" }: {
  label: string; options: readonly (readonly [value: string, name: string])[]; value: string; choose: (value: string) => void; className?: string
}) {
  if (!options.length) return null
  return <FilterGroup label={label} className={`${row} ${className}`}>
    {options.map(([option, name]) => <FilterButton key={option} type="button" pressed={value.trim() === option} onClick={() => choose(option)}>{name}</FilterButton>)}
  </FilterGroup>
}

type DayProps = { value: string; choose: (day: string) => void; /** From the server where the screen has it. */ today?: string }
/** Days counted from today, for the date field above. With `optional`, the pressed one tapped again leaves no date. */
function Days({ label, days, value, choose, today = financialDate(Date.now()), optional }: DayProps & { label: string; days: readonly (readonly [offset: number, name: string])[]; optional?: boolean }) {
  return <FilterGroup label={label} className={row}>
    {days.map(([offset, name]) => { const day = addDays(today, offset); return <FilterButton key={offset} type="button" title={dateLabel(day)} pressed={value === day} onClick={() => choose(optional && value === day ? "" : day)}>{name}</FilterButton> })}
  </FilterGroup>
}
export const ExpiryDays = (props: DayProps) => <Days {...props} optional label="Vence em quantos dias" days={[[3, "3 dias"], [5, "5 dias"], [7, "7 dias"], [30, "30 dias"]]} />
/** When money moved or goods came. */
export const RecentDays = (props: DayProps) => <Days {...props} label="Preencher dia" days={[[0, "Hoje"], [-1, "Ontem"], [-2, "Anteontem"]]} />
export const DueDays = (props: DayProps) => <Days {...props} label="Preencher vencimento" days={[[0, "Hoje"], [7, "7 dias"], [15, "15 dias"], [30, "30 dias"]]} />
/** When something should come or be done. */
export const SoonDays = (props: DayProps & { optional?: boolean }) => <Days {...props} label="Preencher previsão" days={[[0, "Hoje"], [1, "Amanhã"], [2, "2 dias"], [7, "7 dias"]]} />
export const UntilDays = (props: DayProps) => <Days {...props} optional label="Preencher validade" days={[[30, "30 dias"], [90, "90 dias"], [180, "180 dias"], [365, "1 ano"]]} />

/** Payment terms in days, as typed: "30, 60". */
export const Terms = ({ value, choose }: { value: string; choose: (terms: string) => void }) =>
  <QuickFill label="Preencher prazo" options={[["7", "7 dias"], ["14", "14 dias"], ["28", "28 dias"], ["30", "30 dias"], ["30, 60", "30 e 60"]]} value={value} choose={next => choose(next === value.trim() ? "" : next)} />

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
