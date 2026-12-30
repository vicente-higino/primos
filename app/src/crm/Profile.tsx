import AccountCode from "../store/AccountCode"
import { useState } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { download } from "../api"
import { sameAddress } from "../customers"
import { dateLabel } from "../finance"
import { Dialog, Line, Loaded, Panel, percent, reais, ReasonForm, Submit } from "../financial/parts"
import { Notice } from "../Shell"
import { checkLabel, managementRow, rowActions } from "../styles"
import { sourceLabels } from "../ticketLabels"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup } from "../ui"
import { useCommand, useCrm, useData } from "./context"
import { dayOrNone, Figure, figures, phoneText, plural, Tags, when } from "./customerParts"
import { channelList, channels, consentSources, customerStatuses, preferenceKinds, type Balance, type Channel, type ConsentSource, type Counted, type CustomerStats, type Profile as ProfileData } from "./model"
import { peakText } from "./habits"
import { rhythms } from "./rhythm"
import { AddressForm, AdjustForm, fieldsOf, PreferencesForm, ProfileForm, ReferrerForm, RewardForm, TierForm } from "./ProfileForms"
import { HistoryTab, TimelinePanel } from "./ProfileHistory"

export type Tab = "summary" | "history" | "habits" | "addresses" | "consent" | "data"
type FormName = "profile" | "preferences" | "adjust" | "tier" | "reward" | "referrer"
export const isTab = (v: unknown): v is Tab => ["summary", "history", "habits", "addresses", "consent", "data"].includes(v as string)

export default function Profile({ id, tab, setTab, back, show }: { id: number; tab: Tab; setTab: (tab: Tab) => void; back: () => void; show: (id: number) => void }) {
  const { access, lists } = useCrm(), { data, failed, problem } = useData<ProfileData>("customers/" + id)
  const tabs: [Tab, string][] = [["summary", "Resumo"], ["history", "Histórico"], ["habits", "Hábitos"], ["addresses", "Endereços"], ["consent", "Permissões"], ...(access["customers.consent"] ? [["data", "Dados"] as [Tab, string]] : [])]
  return <div className="grid gap-4">
    <Button className="justify-self-start" onClick={back}>Voltar à lista</Button>
    <Loaded what="cliente" data={data} failed={failed} problem={problem || "Cliente não encontrado."}>{p => <>
      <div className="flex flex-wrap items-center gap-3"><h2 className="m-0 text-[1.6rem] font-bold">{p.name}</h2>{p.preferredName && <span>“{p.preferredName}”</span>}<Tags ids={p.tagIds} tags={lists.tags} /></div>
      {p.status !== "active" && <Notice severity={p.status === "restricted" ? "error" : "info"}>{customerStatuses[p.status]}</Notice>}
      {p.mergedInto !== null && <Notice severity="info" action={<Button onClick={() => show(p.mergedInto!)}>Abrir cadastro</Button>}>Unido a outro cadastro.</Notice>}
      {p.duplicates.length > 0 && <Duplicated profile={p} />}
      <FilterGroup label="Partes do cadastro">{tabs.map(([key, label]) => <FilterButton key={key} pressed={tab === key} onClick={() => setTab(key)}>{label}</FilterButton>)}</FilterGroup>
      {tab === "history" ? <HistoryTab customerId={id} /> : tab === "habits" ? <Habits id={id} /> : tab === "addresses" ? <Addresses profile={p} /> : tab === "consent" ? <Consents profile={p} /> : tab === "data" && access["customers.consent"] ? <DataTab profile={p} back={back} /> : <Summary profile={p} />}
    </>}</Loaded>
  </div>
}

function Duplicated({ profile }: { profile: ProfileData }) {
  const { open } = useCrm()
  return <Notice severity="warning"><div className="grid gap-2">{profile.duplicates.map(d => {
    const other = d.a.id === profile.id ? d.b : d.a
    return <div key={other.id} className="flex flex-wrap items-center justify-between gap-3"><span>Pode ser a mesma pessoa: <b>{other.name}</b> · {d.reasons.join(", ")}</span><Button onClick={() => open("duplicates", { target: profile.id, source: other.id })}>Comparar</Button></div>
  })}</div></Notice>
}

// ---- Resumo

function Summary({ profile: p }: { profile: ProfileData }) {
  const { access, lists } = useCrm(), [form, setForm] = useState<FormName>(), close = () => setForm(undefined)
  const edit = access["customers.edit"] && !p.anonymized && p.mergedInto === null
  const line = (label: string, value: string | null | undefined) => value ? <Line label={label} value={value} /> : null
  return <div className="grid items-start gap-4 min-[901px]:grid-cols-2">
    <Purchases profile={p} />
    <Panel title="Contato" action={edit && <Button onClick={() => setForm("profile")}>Editar cadastro</Button>}>
      <Line label={p.shared ? "Telefone compartilhado" : "Telefone"} value={phoneText(p.phone)} />
      {p.phones.map(x => <Line key={x.phone} label={x.label || "Outro telefone"} value={phoneText(x.phone)} />)}
      {line("WhatsApp", p.whatsapp && phoneText(p.whatsapp))}{line("E-mail", p.email)}{line("CPF ou CNPJ", p.document)}
      {line("Aniversário", p.birthday && [p.birthday.day, p.birthday.month].map(n => String(n).padStart(2, "0")).join("/") + (p.birthday.year ? "/" + p.birthday.year : ""))}
      {line("Tipo", p.business ? "Empresa" : null)}{line("Como conheceu", p.origin)}{line("Canal preferido", p.preferredSource && sourceLabels[p.preferredSource])}{line("Pagamento preferido", p.preferredMethod && lists.methods.find(m => m.id === p.preferredMethod)?.name)}
      <Line label="Cadastrado em" value={dayOrNone(p.registeredOn, "Sem registro")} />
      {p.credit && <Line label={p.credit.blocked ? "Fiado bloqueado" : `Fiado de ${reais(p.credit.limit)}`} value={reais(p.credit.balance)} strong tone={p.credit.balance > 0 ? "text-danger" : ""} />}
      {p.merged.map(m => <UndoJoin key={m.mergeId} join={m} may={access["customers.merge"]} />)}
    </Panel>
    <LoyaltyPanel profile={p} edit={edit} open={setForm} />
    <Panel title="Preferências" action={edit && <Button onClick={() => setForm("preferences")}>Editar preferências</Button>}>
      {p.preferences.length ? p.preferences.map((x, i) => <Line key={i} label={preferenceKinds[x.kind]} value={x.text} tone={x.kind === "allergy" ? "text-danger" : ""} />) : <Empty>Nenhuma preferência.</Empty>}
    </Panel>
    <Notes profile={p} edit={edit} />
    {form === "profile" && <ProfileForm profile={p} close={close} />}{form === "preferences" && <PreferencesForm profile={p} close={close} />}{form === "adjust" && <AdjustForm profile={p} close={close} />}
    {form === "tier" && <TierForm profile={p} close={close} />}{form === "reward" && <RewardForm profile={p} close={close} />}{form === "referrer" && <ReferrerForm profile={p} close={close} />}
  </div>
}

const typeNames = [["delivery", "Entrega"], ["pickup", "Levar"], ["dineIn", "Agora"]] as const
/** What this customer usually buys, in a glance. Past choices are shown, never applied: Repetir in Novo pedido does that. */
function Purchases({ profile: p }: { profile: ProfileData }) {
  const { data, failed, problem } = useData<CustomerStats>(`customers/${p.id}/stats`), list = (rows: Counted[], least = 2) => rows.filter(r => r.count >= least).slice(0, 3).map(r => r.name).join(", ")
  return <Panel title="Histórico de compras" className="min-[901px]:col-span-2"><Loaded what="compras" data={data} failed={failed} problem={problem}>{s => {
    if (!s.orders) return <Empty>Nenhuma compra finalizada.</Empty>
    const [[type]] = typeNames.map(([key, name]) => [name, s[key]] as const).sort((a, b) => b[1] - a[1]), late = s.rhythm && (s.rhythm.status === "late" || s.rhythm.status === "far" || s.rhythm.status === "falling"), row = (label: string, value: string | null | undefined) => value ? <Line label={label} value={<span className="font-normal whitespace-normal">{value}</span>} /> : null, t = s.trend
    return <><p className="mt-0! mb-1! text-[1.15rem] text-inherit!"><b>{plural(s.orders, "compra", "compras")}{s.netCents !== null && ` · ${reais(s.netCents)} · ticket médio de ${reais(s.ticketCents ?? 0)}`}</b></p>
      {s.rhythm && <p className="mt-0! mb-3! text-inherit!">{s.rhythm.text}{late && <b className="text-warning"> {rhythms[s.rhythm!.status]}.</b>}</p>}
      <div className="grid gap-x-8 min-[761px]:grid-cols-2"><div>{row("Costuma pedir", list(s.products))}{row("Opções", list(s.options))}{row("Adicionais", list(s.extras))}{row("Horário mais comum", s.peak && peakText(s.peak))}</div>
        <div>{row("Tipo e canal", s.orders >= 3 ? [type, s.sources[0]?.name].filter(Boolean).join(", ") : null)}{row("Primeira compra registrada", dayOrNone(s.firstOn))}{t && row("Dias com compra em 90 dias", `${t.recentDays}, antes ${t.earlierDays}`)}{t && t.recentCents !== null && row("Gasto em 90 dias", `${reais(t.recentCents)}, antes ${reais(t.earlierCents ?? 0)}`)}</div></div>
      {p.preferences.some(x => x.kind === "allergy") && <Notice severity="error">Alergia informada: {p.preferences.filter(x => x.kind === "allergy").map(x => x.text).join(", ")}. Confirme com o cliente.</Notice>}</>
  }}</Loaded></Panel>
}

function UndoJoin({ join, may }: { join: ProfileData["merged"][number]; may: boolean }) {
  const { busy, blocked, error, send } = useCommand(), [sure, setSure] = useState(false)
  return <div className={managementRow}><span>Unido com {join.name} em {when(join.at)}</span>
    {may && (sure ? <div className={rowActions}><Button disabled={busy} onClick={() => setSure(false)}>Manter unido</Button><Button color="error" disabled={blocked} onClick={() => void send("undoMerge", { id: join.mergeId }, () => setSure(false), "União desfeita.")}>Separar cadastros</Button></div> : <Button onClick={() => setSure(true)}>Desfazer união</Button>)}
    {error && <p role="alert" className="w-full text-danger!">{error}</p>}</div>
}

function BalanceLines({ label, balance, show }: { label: string; balance: Balance; show: (n: number) => string }) {
  return <><Line label={label} value={show(balance.available)} strong />
    {balance.expiring && <Line label={"Vence em " + dateLabel(balance.expiring.on)} value={show(balance.expiring.amount)} />}
    {balance.pending > 0 && <Line label="A liberar" value={show(balance.pending)} />}{balance.reserved > 0 && <Line label="Em pedido aberto" value={show(balance.reserved)} />}
    {balance.debt > 0 && <Line label="A compensar por reembolso" value={show(balance.debt)} tone="text-danger" />}</>
}

function LoyaltyPanel({ profile: p, edit, open }: { profile: ProfileData; edit: boolean; open: (form: FormName) => void }) {
  const { access } = useCrm(), { blocked, error, send } = useCommand(), l = p.loyalty, { programs } = l, count = (n: number) => n.toLocaleString("pt-BR")
  const [canceling, setCanceling] = useState<number>()
  const any = programs.points || programs.cashback || programs.cards || programs.tiers || programs.referral || l.grants.length > 0 || p.coupons.length > 0
  const actions = <div className={`${rowActions} mt-4`}>
    {edit && (programs.enrollment || l.enrolled) && <Button disabled={blocked} onClick={() => void send("enroll", { customerId: p.id, enrolled: !l.enrolled }, undefined, l.enrolled ? "Saiu da fidelidade." : "Entrou na fidelidade.")}>{l.enrolled ? "Sair da fidelidade" : "Inscrever na fidelidade"}</Button>}
    {!p.anonymized && ((access["loyalty.adjust"] && (programs.points || programs.cards)) || (access["cashback.adjust"] && programs.cashback)) && <Button onClick={() => open("adjust")}>Ajustar saldo</Button>}
    {access["rewards.issue"] && !p.anonymized && <Button onClick={() => open("reward")}>Dar recompensa</Button>}
    {access["loyalty.adjust"] && programs.tiers && <Button onClick={() => open("tier")}>Definir nível</Button>}
    {edit && programs.referral && !l.referralCode && <Button disabled={blocked} onClick={() => void send("referralCode", { customerId: p.id }, undefined, "Código criado.")}>Criar código de indicação</Button>}
    {edit && programs.referral && <Button onClick={() => open("referrer")}>Registrar quem indicou</Button>}
  </div>
  return <Panel title="Fidelidade">
    {!any && <Empty>Nenhum programa ativo.</Empty>}
    {l.tier && <><Line label="Nível" value={l.tier.name || "Sem nível"} strong />{l.tier.benefits && <p>{l.tier.benefits}</p>}
      {l.tier.next && <Line label={"Falta para " + l.tier.next.name} value={[l.tier.next.spentCents > 0 && reais(l.tier.next.spentCents), l.tier.next.orders > 0 && plural(l.tier.next.orders, "pedido", "pedidos")].filter(Boolean).join(" e ") || "Na próxima revisão"} />}
      {l.tier.heldUntil && <Line label="Mantido até" value={dateLabel(l.tier.heldUntil)} />}{l.tier.lapsesOn && <Line label="Pode baixar em" value={dateLabel(l.tier.lapsesOn)} tone="text-warning" />}</>}
    {(programs.points || l.points.available > 0 || l.points.debt > 0) && <BalanceLines label={l.term ? l.term.charAt(0).toUpperCase() + l.term.slice(1) : "Pontos"} balance={l.points} show={count} />}
    {(programs.cashback || l.cashback.available > 0) && <BalanceLines label="Cashback" balance={l.cashback} show={reais} />}
    {l.cards.map(c => <div key={c.offerId} className="border-0 border-t border-solid border-rule py-2.5"><div className="flex justify-between gap-3"><span>{c.name}</span><b>{c.stamps} de {c.needed}</b></div>
      <progress aria-label={c.name} className="h-3 w-full accent-[var(--color-ok)]" max={c.needed} value={Math.min(c.stamps, c.needed)} /><small>{c.reward}</small></div>)}
    {l.grants.map(g => <div key={g.id} className={managementRow}><div><b>{g.name}</b><small>{g.source}{g.expiresOn && " · até " + dateLabel(g.expiresOn)}</small></div>
      {access["rewards.issue"] && canceling !== g.id && <Button onClick={() => setCanceling(g.id)}>Cancelar recompensa</Button>}
      {canceling === g.id && <div className="w-full"><ReasonForm reasons={["Dada por engano", "Cliente desistiu", "Fora da regra"]} action="Cancelar recompensa" busy={false} blocked={blocked} error={error} back={() => setCanceling(undefined)} send={reason => void send("cancelReward", { id: g.id, reason }, () => setCanceling(undefined), "Recompensa cancelada.")} /></div>}</div>)}
    {p.coupons.filter(c => c.status === "active" || c.status === "scheduled").map(c => <Line key={c.id} label={<>Cupom <b>{c.code}</b> · {c.offer}</>} value={c.endsOn ? "até " + dateLabel(c.endsOn) : "Sem vencimento"} />)}
    {l.referralCode && <Line label="Código de indicação" value={l.referralCode} />}
    {error && canceling === undefined && <p role="alert" className="text-danger!">{error}</p>}
    {actions}
  </Panel>
}

function Notes({ profile: p, edit }: { profile: ProfileData; edit: boolean }) {
  const { access } = useCrm(), { busy, blocked, error, send } = useCommand(), [text, setText] = useState(""), [restricted, setRestricted] = useState(false)
  return <Panel title="Observações">
    {p.notes.map(n => <div key={n.id} className={managementRow}><div className="min-w-0 flex-1"><span className="whitespace-pre-wrap">{n.body}</span><small>{n.restricted && "Restrita · "}{when(n.at)} · {n.actor}</small></div>{edit && <Button disabled={blocked} aria-label={"Retirar observação de " + when(n.at)} onClick={() => void send("removeNote", { id: n.id }, undefined, "Observação retirada.")}>Retirar</Button>}</div>)}
    {!p.notes.length && <Empty>Nenhuma observação.</Empty>}
    {edit && <form className="mt-3 grid gap-3" onSubmit={e => { e.preventDefault(); void send("addNote", { customerId: p.id, body: text, restricted }, () => setText(""), "Observação salva.") }}>
      <Field label="Nova observação" multiline minRows={2} value={text} onChange={e => setText(e.target.value.slice(0, 1000))} />
      {access["customers.notes"] && <label className={checkLabel}><Checkbox color="success" checked={restricted} onChange={e => setRestricted(e.target.checked)} />Só para a gerência</label>}
      <Submit error={error} busy={busy} disabled={blocked || !text.trim()}>Salvar observação</Submit>
    </form>}
  </Panel>
}

// ---- Hábitos

const weekdays: Record<string, string> = { 1: "Segunda", 2: "Terça", 3: "Quarta", 4: "Quinta", 5: "Sexta", 6: "Sábado", 7: "Domingo" }
function Ranking({ title, rows, name = v => v }: { title: string; rows: Counted[]; name?: (value: string) => string }) {
  const most = Math.max(1, ...rows.map(r => r.count))
  return <Panel title={title}>{rows.length ? rows.map(r => <div key={r.name} className="border-0 border-t border-solid border-rule py-2"><div className="flex justify-between gap-3"><span>{name(r.name)}</span><b>{r.count}</b></div>
    <div aria-hidden className="mt-1 h-1.5 rounded bg-info" style={{ width: `${r.count / most * 100}%` }} /></div>) : <Empty>Poucos dados.</Empty>}</Panel>
}
function Habits({ id }: { id: number }) {
  const { access } = useCrm(), { data, failed, problem } = useData<CustomerStats>(`customers/${id}/stats`)
  return <Loaded what="compras" data={data} failed={failed} problem={problem}>{s => !s.orders ? <Panel><Empty>Nenhuma compra finalizada{s.canceled > 0 && ` · ${plural(s.canceled, "pedido cancelado", "pedidos cancelados")}`}.</Empty></Panel> : <div className="grid gap-4">
    <Panel title="Compras"><div className={figures}>
      <Figure label="Compras finalizadas" value={s.orders} detail={s.canceled > 0 && plural(s.canceled, "cancelada", "canceladas")} />
      <Figure label="Última compra" value={dayOrNone(s.lastOn)} detail={s.daysSince !== null && `há ${plural(s.daysSince, "dia", "dias")}`} />
      <Figure label="Primeira compra" value={dayOrNone(s.firstOn)} />
      <Figure label="Intervalo médio" value={s.daysBetween === null ? "Poucos dados" : plural(s.daysBetween, "dia", "dias")} detail={s.rhythm?.usual != null && "Mais comum " + plural(s.rhythm.usual, "dia", "dias")} />
      {s.recentCents && <Figure label="Pago em 90 dias" value={reais(s.recentCents.last90)} detail={`30 dias ${reais(s.recentCents.last30)} · 365 dias ${reais(s.recentCents.last365)}`} />}
      {access["customers.insights"] && s.netCents !== null && <><Figure label="Total pago" value={reais(s.netCents)} detail={s.grossCents !== s.netCents && "Sem descontos " + reais(s.grossCents!)} /><Figure label="Ticket médio" value={reais(s.ticketCents ?? 0)} />
        <Figure label="Descontos recebidos" value={reais(s.discountCents ?? 0)} detail={s.cashbackCents ? "Cashback usado " + reais(s.cashbackCents) : undefined} /></>}
      {s.contributionCents !== null && <Figure label="Contribuição estimada" value={s.contributionMissing >= s.orders ? "Sem custos cadastrados" : reais(s.contributionCents)} detail={s.contributionMissing > 0 && s.contributionMissing < s.orders && plural(s.contributionMissing, "pedido sem custo", "pedidos sem custo")} />}
      <Figure label="Com benefício" value={percent(s.withBenefit / s.orders, 0)} />
      <Figure label="Entrega" value={percent(s.delivery / s.orders, 0)} detail={`Levar ${percent(s.pickup / s.orders, 0)} · Agora ${percent(s.dineIn / s.orders, 0)}`} />
    </div></Panel>
    <div className="grid items-start gap-4 min-[761px]:grid-cols-2">
      <Ranking title="Produtos" rows={s.products} /><Ranking title="Pedidos juntos" rows={s.combinations} /><Ranking title="Opções escolhidas" rows={s.options} /><Ranking title="Adicionais" rows={s.extras} /><Ranking title="Retira" rows={s.changes.filter(c => c.name.startsWith("Sem "))} /><Ranking title="Pagamento" rows={s.methods} /><Ranking title="Canal" rows={s.sources} />
      <Ranking title="Dia da semana" rows={s.weekdays} name={v => weekdays[v]} /><Ranking title="Horário" rows={s.hours} name={v => v.padStart(2, "0") + "h"} />
    </div>
  </div>}</Loaded>
}

// ---- Endereços

function Addresses({ profile: p }: { profile: ProfileData }) {
  const { access, lists } = useCrm(), { blocked, error, send } = useCommand(), [editing, setEditing] = useState<number | null>()
  const edit = access["customers.edit"] && !p.anonymized && p.mergedInto === null, current = p.addresses.findIndex(a => !a.archived)
  const save = (addresses: ProfileData["addresses"], message: string) => void send("saveProfile", { id: p.id, version: p.version, fields: { ...fieldsOf(p), addresses } }, undefined, message)
  return <Panel title="Endereços" action={edit && <Button variant="contained" color="primary" onClick={() => setEditing(null)}>Novo endereço</Button>}>
    {error && <p role="alert" className="text-danger!">{error}</p>}
    {!p.addresses.length && <Empty>Nenhum endereço salvo.</Empty>}
    <ul aria-label="Endereços" className="m-0 list-none p-0">{p.addresses.map((a, i) => {
      const use = p.addressUse.find(u => sameAddress(u.address, a.address)), others = p.addresses.filter((_, j) => j !== i)
      return <li key={i} className={managementRow}>
        <div className="min-w-0 flex-1"><b>{a.label}{i === current && " · preferido"}{a.archived && " · arquivado"}</b><span className="block">{a.address}</span>
          <small>{[a.complement, a.reference, a.instructions, lists.areas.find(x => x.id === a.areaId)?.name, a.point && "Ponto no mapa salvo"].filter(Boolean).join(" · ")}</small>
          <small>{use ? `${plural(use.orders, "entrega", "entregas")} · última em ${dateLabel(use.lastOn)}` : "Nunca usado"}</small></div>
        {edit && <div className={rowActions}>
          {!a.archived && i !== current && <Button disabled={blocked} onClick={() => save([a, ...others], "Endereço preferido alterado.")}>Tornar preferido</Button>}
          <Button disabled={blocked} onClick={() => setEditing(i)}>Editar</Button>
          <Button disabled={blocked} onClick={() => save(a.archived ? p.addresses.map((x, j) => i === j ? { ...x, archived: undefined } : x) : [...others, { ...a, archived: true }], a.archived ? "Endereço restaurado." : "Endereço arquivado.")}>{a.archived ? "Restaurar" : "Arquivar"}</Button>
        </div>}
      </li>
    })}</ul>
    {editing !== undefined && <AddressForm profile={p} index={editing} close={() => setEditing(undefined)} />}
  </Panel>
}

// ---- Permissões

function Consents({ profile: p }: { profile: ProfileData }) {
  const { access, lists, open } = useCrm(), { busy, blocked, error, send } = useCommand(), may = access["customers.consent"] && !p.anonymized
  const saved = (c: Channel) => p.consents.find(x => x.channel === c), [draft, setDraft] = useState<Partial<Record<Channel, boolean>>>({}), [source, setSource] = useState<ConsentSource>("counter")
  const changes = channelList.filter(c => draft[c] !== undefined && draft[c] !== saved(c)?.granted), allows = changes.some(c => draft[c])
  return <div className="grid gap-4">{access["store.customers"] && <AccountCode customerId={p.id} />}<Panel title="Permissões de contato"><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("consent", { customerId: p.id, source, channels: changes.map(channel => ({ channel, granted: draft[channel] })) }, () => setDraft({}), "Permissões registradas.") }}>
    {channelList.map(c => {
      const now = saved(c)
      return <div key={c} className="border-0 border-t border-solid border-rule pt-3">
        <ChoiceGroup label={channels[c]} disabled={!may} value={(draft[c] ?? now?.granted) === undefined ? "" : (draft[c] ?? now!.granted) ? "yes" : "no"} change={v => setDraft({ ...draft, [c]: v === "yes" })} options={[["yes", "Permite", { tone: "ok" }], ["no", "Não permite", { tone: "danger" }]]} />
        <small className="mt-1 block text-muted">{now ? `${now.granted ? "Permitiu" : "Não permite"} · ${consentSources[now.source as ConsentSource] ?? now.source} · ${when(now.at)} · ${now.actor}` : "Sem registro: não contatar"}</small>
      </div>
    })}
    {may && changes.length > 0 && <ChoiceGroup label="Como o cliente informou" value={source} change={setSource} options={(["counter", "phone", "form", "message", "request"] as const).map(s => [s, consentSources[s]] as const)} />}
    {allows && (lists.config.policy.trim() ? <blockquote className="m-0 border-0 border-s-4 border-solid border-rule ps-3">{lists.config.policy}</blockquote> : <Notice severity="warning" action={<Button type="button" onClick={() => open("contact")}>Abrir Contato</Button>}>Escreva antes o texto de permissão.</Notice>)}
    {may && <div className={rowActions}>
      <Button type="button" disabled={busy} onClick={() => setDraft(Object.fromEntries(channelList.map(c => [c, false])))}>Retirar todas</Button>
      <Button type="submit" variant="contained" color="primary" disabled={blocked || !changes.length || (allows && !lists.config.policy.trim())}>Registrar permissões</Button></div>}
    {error && <p role="alert" className="text-danger!">{error}</p>}
  </form></Panel>{access["customers.consent"] && <TimelinePanel customerId={p.id} only="consent" title="Histórico de permissões" />}</div>
}

// ---- Dados do titular

function DataTab({ profile: p, back }: { profile: ProfileData; back: () => void }) {
  const [removing, setRemoving] = useState(false), [error, setError] = useState("")
  return <Panel title="Dados do cliente"><div className={rowActions}>
    <Button onClick={() => { setError(""); void download(`/api/crm/customers/${p.id}/copy`, `cliente-${p.id}.json`).catch(() => setError("Não foi possível baixar os dados.")) }}>Baixar cópia dos dados</Button>
    {!p.anonymized && p.mergedInto === null && <Button color="error" className="ml-auto" onClick={() => setRemoving(true)}>Anonimizar cliente</Button>}
  </div>{error && <p role="alert" className="text-danger!">{error}</p>}{p.anonymized && <p>Cliente anonimizado.</p>}{removing && <Anonymize profile={p} close={() => setRemoving(false)} done={back} />}</Panel>
}
function Anonymize({ profile: p, close, done }: { profile: ProfileData; close: () => void; done: () => void }) {
  const { data, failed } = useData<{ problems: string[]; orders: number }>(`customers/${p.id}/anonymize`), { busy, blocked, error, send } = useCommand(), [reason, setReason] = useState(""), [word, setWord] = useState("")
  return <Dialog title="Anonimizar cliente" busy={busy} close={close}><Loaded what="cadastro" data={data} failed={failed}>{c => c.problems.length ? <Notice severity="warning">{c.problems.join(" ")}</Notice> : <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("anonymize", { customerId: p.id, version: p.version, reason }, done, "Cliente anonimizado.") }}>
    <Notice severity="warning">Não pode ser desfeito. Nome, telefones, endereços, observações e saldos saem do cadastro e de {plural(c.orders, "pedido", "pedidos")}. Valores, datas e itens ficam. Cópias de segurança antigas ainda têm os dados.</Notice>
    <Field label="Pedido ou motivo" required value={reason} input={{ maxLength: 240 }} onChange={e => setReason(e.target.value)} />
    <Field label="Digite ANONIMIZAR" required value={word} input={{ maxLength: 12, autoComplete: "off" }} onChange={e => setWord(e.target.value)} />
    <Submit error={error} busy={busy} danger disabled={blocked || !reason.trim() || word.trim().toUpperCase() !== "ANONIMIZAR"} back={close}>Anonimizar</Submit>
  </form>}</Loaded></Dialog>
}
