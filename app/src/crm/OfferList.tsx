import { useState } from "react"
import Button from "@mui/material/Button"
import { dateLabel, financialDate } from "../finance"
import { Loaded, Panel, reais } from "../financial/parts"
import { managementRow } from "../styles"
import { Empty, FilterButton, FilterGroup } from "../ui"
import { useCrm, useData } from "./context"
import type { OfferRow } from "./model"
import { DuplicateDialog, HistoryDialog, OfferActions, OfferHead, PresetDialog, PromotionForm, type Draft } from "./OfferForm"
import type { Promotion } from "./offers"

const filters = [["now", "Atuais"], ["active", "Ativas"], ["scheduled", "Agendadas"], ["draft", "Rascunhos"], ["paused", "Pausadas"], ["expired", "Encerradas"], ["archived", "Arquivadas"]] as const
type Filter = typeof filters[number][0]

export default function OfferList() {
  const { access, focus, open } = useCrm(), wanted = typeof focus.offer === "number" ? focus.offer : undefined
  const [filter, setFilter] = useState<Filter>("now"), [only, setOnly] = useState(wanted)
  const { data, failed, problem } = useData<OfferRow[]>("offers?kinds=promotion" + (filter === "archived" ? "&archived=1" : ""))
  const [editing, setEditing] = useState<Draft<"promotion">>(), [choosing, setChoosing] = useState(false), [history, setHistory] = useState<OfferRow>(), [copying, setCopying] = useState<OfferRow>()
  const campaign = typeof focus.campaign === "number" ? focus.campaign : null
  const edit = (row: OfferRow) => setEditing({ kind: "promotion", id: row.id, revision: row.revision, name: row.name, campaignId: row.campaignId, definition: (row.draft ?? row.definition) as Promotion, row })
  return <Panel title="Promoções" action={access["promotions.edit"] && <Button variant="contained" color="primary" onClick={() => setChoosing(true)}>Nova promoção</Button>}>
    <FilterGroup label="Situação" className="mb-4">{filters.map(([key, label]) => <FilterButton key={key} pressed={!only && filter === key} count={data && filter !== "archived" && key !== "archived" ? data.filter(r => key === "now" ? r.standing !== "expired" : r.standing === key).length : undefined} onClick={() => { setFilter(key); setOnly(undefined) }}>{label}</FilterButton>)}</FilterGroup>
    <Loaded what="promoções" data={data} failed={failed} problem={problem}>{all => {
      const rows = all.filter(r => only ? r.id === only : filter === "archived" || (filter === "now" ? r.standing !== "expired" : r.standing === filter))
      return rows.length ? <div>{rows.map(row => <article key={row.id} aria-label={row.name} className={managementRow + " grid! gap-2"}>
        <OfferHead row={row} /><p className="m-0! text-inherit!">{row.summary}</p>
        <small>{row.uses.toLocaleString("pt-BR")} {row.uses === 1 ? "uso" : "usos"} · {reais(row.discountCents)} em descontos{row.version > 0 && ` · publicada em ${dateLabel(financialDate(Date.parse(row.at)))} por ${row.updatedBy}`}</small>
        <OfferActions row={row} edit={() => edit(row)} history={() => setHistory(row)} duplicate={() => setCopying(row)} canEdit={access["promotions.edit"]} canPublish={access["promotions.publish"]} canPause={access["promotions.publish"] || access["promotions.pause"]} />
        {row.version > 0 && (row.definition as Promotion).trigger === "code" && access["coupons.manage"] && <Button className="justify-self-start" onClick={() => open("coupons", { offer: row.id })}>Cupons desta promoção</Button>}
      </article>)}</div> : <Empty>Nenhuma promoção aqui.</Empty>
    }}</Loaded>
    {only && <Button className="mt-3" onClick={() => setOnly(undefined)}>Ver todas</Button>}
    {choosing && <PresetDialog close={() => setChoosing(false)} choose={(definition, name) => { setChoosing(false); setEditing({ kind: "promotion", name, campaignId: campaign, definition }) }} />}
    {editing && <PromotionForm start={editing} close={() => setEditing(undefined)} />}
    {history && <HistoryDialog row={history} close={() => setHistory(undefined)} />}
    {copying && <DuplicateDialog row={copying} close={() => setCopying(undefined)} />}
  </Panel>
}
