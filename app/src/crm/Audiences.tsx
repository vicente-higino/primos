import { useState } from "react"
import Button from "@mui/material/Button"
import { Dialog, Line, Loaded, Panel, percent, reais, Submit } from "../financial/parts"
import { formRow, managementRow, rowActions } from "../styles"
import { Notice } from "../Shell"
import { useCommand, useCrm, useData } from "./context"
import { plural } from "./customerParts"
import { audienceObjectives, type Audience } from "./groups"
import { CountInput, MoneyInput } from "./Inputs"
import type { CampaignFields } from "./model"

/** Works out the most a benefit could cost, then opens the ordinary campaign form. The campaign starts as a draft, with nothing on the air. */
function Plan({ group: g, close, plan }: { group: Audience; close: () => void; plan: (start: Partial<CampaignFields>) => void }) {
  const { lists, open, access } = useCrm(), { busy, blocked, error, send } = useCommand(), [benefit, setBenefit] = useState<number>(), [least, setLeast] = useState<number>(), [uses, setUses] = useState<number | undefined>(1)
  const most = benefit && uses ? g.customers * uses * benefit : null, off = benefit && least ? benefit / least : null, { marginPercent, marginHard } = lists.config
  const next = (segmentId: number) => { close(); plan({ name: g.label, objective: audienceObjectives[g.key], segmentId, budget: most, perCustomer: uses ?? null, notes: benefit ? `Planejado: benefício de ${reais(benefit)}${least ? ` em pedidos a partir de ${reais(least)}` : ""}.` : "" }) }
  return <Dialog title={g.label} busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); if (g.segmentId !== null) next(g.segmentId); else void send("saveSegment", { name: g.label, rules: g.rules }, reply => next(Number(reply.id)), "Segmento criado.") }}>
    <div><Line label="Clientes identificados" value={g.customers} /><Line label="Com permissão de contato" value={g.allowed} />{g.ticketCents !== null && <Line label="Ticket médio" value={reais(g.ticketCents)} />}</div>
    <div className={formRow}><MoneyInput label="Benefício" value={benefit} change={setBenefit} /><MoneyInput label="Pedido mínimo" value={least} change={setLeast} /><CountInput label="Usos por cliente" least={1} value={uses} change={setUses} /></div>
    <div role="status" className="rounded-md bg-chip px-3"><Line label="Custo máximo dos descontos" value={most === null ? "—" : reais(most)} strong />{off !== null && <Line label="Desconto no pedido mínimo" value={percent(off)} tone={off > .3 ? "text-warning" : ""} />}<Line label="Margem mínima da loja" value={marginPercent === null ? "Sem limite" : `${percent(marginPercent / 10_000)} · ${marginHard ? "não aplica abaixo" : "só avisa"}`} /></div>
    {benefit !== undefined && least !== undefined && benefit >= least && <Notice severity="warning">O benefício cobre o pedido mínimo inteiro.</Notice>}
    {access["promotions.view"] && <Button type="button" className="justify-self-start" onClick={() => open("simulator")}>Abrir o Simulador</Button>}
    <Submit error={error} busy={busy} disabled={blocked} back={close}>{g.segmentId === null ? "Criar segmento e campanha" : "Criar campanha"}</Submit>
  </form></Dialog>
}

/** Groups worth a campaign now. Fitting in one and permitting contact are different things, so both are shown. */
export default function Audiences({ plan }: { plan: (start: Partial<CampaignFields>) => void }) {
  const { access, open } = useCrm(), { data, failed, problem } = useData<Audience[]>("audiences"), [chosen, setChosen] = useState<Audience>()
  return <Panel title="Públicos sugeridos"><Loaded what="públicos" data={data} failed={failed} problem={problem}>{all => <><ul aria-label="Públicos sugeridos" className="m-0 list-none p-0">{all.filter(g => g.customers > 0).map(g => <li key={g.key} className={managementRow}>
    <div className="min-w-0 flex-[1_1_280px]"><b>{g.label}</b><small>{g.why}</small><span className="block">{plural(g.customers, "cliente", "clientes")} · {g.allowed} com permissão de contato{g.ticketCents !== null && ` · ticket médio ${reais(g.ticketCents)}`}</span></div>
    <div className={rowActions}>{access["customers.view"] && <Button aria-label={"Ver clientes: " + g.label} onClick={() => open("people", { group: g.key })}>Ver clientes</Button>}<Button aria-label={"Planejar campanha: " + g.label} onClick={() => setChosen(g)}>Planejar campanha</Button></div></li>)}</ul>
    {access["customers.edit"] || access["campaigns.manage"] ? <Button className="mt-3" onClick={() => open("segments", { suggestion: "Clientes que compraram um produto" })}>Quem comprou um produto</Button> : null}</>}</Loaded>
    {chosen && <Plan group={chosen} close={() => setChosen(undefined)} plan={plan} />}</Panel>
}
