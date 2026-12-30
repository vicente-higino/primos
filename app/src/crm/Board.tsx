import { HelpButton } from "../help/Help"
import { useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import { useLive } from "../live"
import { useHistoryState } from "../navigation"
import type { Access } from "../permissions"
import { Notice } from "../Shell"
import { FilterButton, FilterGroup, PageHeading, Loading, Empty } from "../ui"
import { useReport } from "../useReport"
import { CrmContext, type CustomerSection, type Focus, type Lists, type PromotionSection } from "./context"
import { openCrm, type Group } from "./sections"

type Section = CustomerSection | PromotionSection

/** Frame of Clientes and Promoções: groups, their sections, the message after a change. `start` is a section another screen asked for. */
export default function Board<Key extends Section>({ title, name, groups, show, access, start, leave, menu }: { title: string; name: string; groups: Group<Key>[]; show: Record<Key, () => ReactNode>; access: Access; start?: { section: Section; focus?: Focus }; leave: (section: Section, focus?: Focus) => void; menu?: () => void }) {
  const { online, clock } = useLive()
  const shown = openCrm(groups, access), keys: Section[] = shown.flatMap(g => g.sections.map(s => s.key))
  const [chosen, setSection] = useHistoryState<Section>(name, start?.section ?? keys[0], (value): value is Section => keys.some(k => k === value)), section = keys.includes(chosen) ? chosen : keys[0]
  const group = shown.find(g => g.sections.some(s => s.key === section))
  const [visit, setVisit] = useState<{ id: number; focus: Focus }>({ id: 0, focus: start?.focus ?? {} }), [refresh, setRefresh] = useState(0), [message, setMessage] = useState("")
  const day = Math.floor((clock - 3 * 3_600_000) / 86_400_000), { data: lists, failed, problem } = useReport<Lists>("/api/crm/lists", online, refresh, day)
  function open(next: Section, focus: Focus = {}) {
    if (!groups.some(g => g.sections.some(s => s.key === next))) { leave(next, focus); return }
    if (!keys.includes(next)) return
    setVisit({ id: visit.id + 1, focus })
    setMessage("")
    if (next !== section) { setSection(next); window.scrollTo({ top: 0 }) }
  }
  if (!section || !group) return <Notice severity="info">Sua função não abre nenhuma parte desta tela.</Notice>
  if (!lists) return failed ? <Notice severity="error">{problem || `Falha ao abrir ${title}.`} <Button onClick={() => setRefresh(refresh + 1)}>Tentar novamente</Button></Notice> : online ? <Loading page>Carregando {title.toLocaleLowerCase("pt-BR")}…</Loading> : <Empty>Aguarde a conexão.</Empty>
  return <CrmContext value={{ access, lists, refresh, focus: visit.focus, open, menu, changed: text => { setRefresh(n => n + 1); if (text) setMessage(text) } }}><div className="mx-auto max-w-[1180px] [overflow-wrap:anywhere] max-[760px]:[&_h2]:text-[1.23rem]">
    <PageHeading title={title} className="print:hidden" help={<HelpButton place={(name === "clientes" ? "customers/" : "promotions/") + section} />}><Button disabled={!online} onClick={() => { setMessage(""); setRefresh(refresh + 1) }}>Atualizar</Button></PageHeading>
    <FilterGroup label={"Áreas de " + title} className="mb-3 print:hidden">{shown.map(g => <FilterButton key={g.label} pressed={g === group} onClick={() => { if (g !== group) open(g.sections[0].key) }}>{g.label}</FilterButton>)}</FilterGroup>
    {group.sections.length > 1 && <nav aria-label={group.label} className="mb-4 flex flex-wrap gap-x-1 border-0 border-b border-solid border-rule print:hidden">{group.sections.map(s => <Button key={s.key} variant="text" aria-current={s.key === section ? "page" : undefined} className={`rounded-none px-3 ${s.key === section ? "text-accent shadow-[inset_0_-3px_var(--color-accent)]" : "text-muted"}`} onClick={() => open(s.key)}>{s.label}</Button>)}</nav>}
    <div role="status" className="print:hidden">{message && <p className="mb-3 font-semibold text-ok">{message}</p>}</div>
    {!online && <Notice severity="warning">Sem conexão com o servidor. Os números podem estar desatualizados.</Notice>}
    <div key={section + visit.id}>{show[group.sections.find(s => s.key === section)!.key]()}</div>
  </div></CrmContext>
}
