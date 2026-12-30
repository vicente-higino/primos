import { useState } from "react"
import { dateLabel } from "../finance"
import { ChoiceGroup, Empty, Field } from "../ui"
import { useCommand, useData, useFinance } from "./context"
import { Loaded, percent, Submit } from "./parts"
import { rateOn, type CommissionRate } from "./reports"
import { readPercent } from "./simulator"

const highest = .6

function Rates({ rates }: { rates: CommissionRate[] }) {
  const { lists: { today } } = useFinance(), current = rateOn(rates, today)
  // A second one with the same day replaces the first, which stays in the list.
  const state = (rate: CommissionRate) => rate === current ? "Em vigor" : rates.find(r => r.from === rate.from) !== rate ? "Substituída" : rate.from > today ? "Programada" : "Anterior"
  if (!rates.length) return <Empty>Nenhuma comissão cadastrada.</Empty>
  return <ul aria-label="Comissões cadastradas" className="m-0 list-none p-0">{rates.map(rate => <li key={rate.id} className="flex flex-wrap items-baseline justify-between gap-x-5 border-0 border-t border-solid border-rule py-3">
    <span className="min-w-0"><b>{percent(rate.percent, 2)}</b> desde {dateLabel(rate.from)}<small className="block text-muted">{rate.delivery ? "Itens e taxa de entrega" : "Só os itens"} · {rate.actor}</small></span><span className={rate === current ? "font-bold text-ok" : "text-muted"}>{state(rate)}</span></li>)}</ul>
}

/** What iFood charges, from a day on. Earlier rates stay for the sales of their time. */
export default function Commission() {
  const { lists } = useFinance(), { data, failed, problem } = useData<CommissionRate[]>("commission"), { busy, blocked, error, send } = useCommand()
  const [value, setValue] = useState(""), [delivery, setDelivery] = useState<"yes" | "no" | "">(""), [from, setFrom] = useState(lists.today), rate = readPercent(value), wrong = !!value.trim() && (rate === null || rate > highest)
  return <div className="grid gap-4"><form className="grid gap-4" onSubmit={e => { e.preventDefault(); if (rate !== null && delivery) void send("commission", { basis: Math.round(rate * 10_000), delivery: delivery === "yes", from }, () => { setValue(""); setDelivery("") }, "Comissão salva.") }}>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="Comissão do iFood (%)" required value={value} error={wrong} input={{ inputMode: "decimal", maxLength: 6, autoComplete: "off" }} onChange={e => setValue(e.target.value)} />
      <Field type="date" label="Vale desde" required value={from} onChange={e => setFrom(e.target.value)} /></div>
    <ChoiceGroup label="Cobrada sobre" value={delivery} change={setDelivery} options={[["no", "Só os itens"], ["yes", "Itens e taxa de entrega"]]} />
    <Submit error={error} busy={busy} disabled={blocked || rate === null || wrong || !delivery || !from}>Salvar comissão</Submit></form>
    <Loaded what="comissões" data={data} failed={failed} problem={problem}>{rates => <Rates rates={rates} />}</Loaded></div>
}
