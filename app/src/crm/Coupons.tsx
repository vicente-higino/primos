import { useState } from "react"
import Button from "@mui/material/Button"
import { download } from "../api"
import { dateLabel } from "../finance"
import { Dialog, Loaded, More, Panel, reais, Submit } from "../financial/parts"
import SearchField from "../SearchField"
import { formRow, managementRow, rowActions } from "../styles"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup, SelectField } from "../ui"
import { query, useCommand, useCrm, useData } from "./context"
import { CountInput, DayInput, MoneyInput } from "./Inputs"
import type { CouponRow } from "./model"

type Standing = CouponRow["status"]
const states: Record<Standing, { name: string; tone: string }> = {
  active: { name: "Ativo", tone: "text-ok" }, scheduled: { name: "Agendado", tone: "text-info" }, used: { name: "Usado", tone: "text-muted" },
  expired: { name: "Vencido", tone: "text-muted" }, paused: { name: "Pausado", tone: "text-warning" }, canceled: { name: "Cancelado", tone: "text-danger" },
}
const origins: Record<string, string> = { future: "ganho em uma compra", returned: "de uma compra devolvida", referral: "de indicação" }
const pageSize = 50

function CouponForm({ offerId, close }: { offerId?: number; close: () => void }) {
  const { lists } = useCrm(), command = useCommand()
  const promotions = lists.offers.filter(o => o.kind === "promotion" && o.trigger === "code" && o.version > 0)
  const [mode, setMode] = useState<"one" | "batch">("one"), [offer, setOffer] = useState(offerId ?? (promotions.length === 1 ? promotions[0].id : 0))
  const [code, setCode] = useState(""), [prefix, setPrefix] = useState(""), [batch, setBatch] = useState(""), [count, setCount] = useState<number>()
  const [segmentId, setSegment] = useState(0), [terms, setTerms] = useState<{ startsOn?: string; endsOn?: string; maxUses?: number; perCustomer?: number; perDay?: number; minCents?: number; maxDiscountCents?: number }>({})
  const set = (part: typeof terms) => setTerms({ ...terms, ...part }), one = mode === "one"
  const ready = offer > 0 && (one ? code.trim().length >= 3 : !!count) && !(terms.startsOn && terms.endsOn && terms.endsOn < terms.startsOn)
  function save() {
    const shared = { offerId: offer, segmentId: segmentId || null, startsOn: terms.startsOn ?? null, endsOn: terms.endsOn ?? null, minCents: terms.minCents ?? null, maxDiscountCents: terms.maxDiscountCents ?? null,
      maxUses: one ? terms.maxUses ?? null : 1, perCustomer: one ? terms.perCustomer ?? null : null, perDay: one ? terms.perDay ?? null : null }
    void command.send("createCoupons", one ? { ...shared, code, count: 1, prefix: "", batch: "" } : { ...shared, count, prefix, batch }, close, one ? "Cupom criado." : "Cupons gerados.")
  }
  return <Dialog title="Novo cupom" busy={command.busy} close={close}><form className="grid min-w-0 gap-4" onSubmit={e => { e.preventDefault(); if (ready) save() }}>
    <SelectField label="Promoção" required value={offer || ""} hint={promotions.length ? undefined : "Publique antes uma promoção que use cupom."} onChange={e => setOffer(Number(e.target.value))}>
      <option value="">Escolha</option>{promotions.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</SelectField>
    <ChoiceGroup label="Códigos" value={mode} options={[["one", "Um código"], ["batch", "Lote de códigos únicos"]]} change={setMode} />
    {one ? <>
      <Field label="Código" required value={code} input={{ maxLength: 40, autoCapitalize: "characters", autoComplete: "off" }} onChange={e => setCode(e.target.value.toUpperCase())} />
      <div className={formRow}><CountInput label="Usos no total" least={1} value={terms.maxUses} change={maxUses => set({ maxUses })} /><CountInput label="Usos por cliente" least={1} value={terms.perCustomer} change={perCustomer => set({ perCustomer })} /><CountInput label="Usos por dia" least={1} value={terms.perDay} change={perDay => set({ perDay })} /></div>
    </> : <>
      <div className={formRow}><CountInput label="Quantos códigos" required least={1} most={5_000} value={count} change={setCount} /><Field label="Começo do código" value={prefix} input={{ maxLength: 8, autoCapitalize: "characters" }} onChange={e => setPrefix(e.target.value.toUpperCase())} /></div>
      <Field label="Nome do lote" value={batch} input={{ maxLength: 80 }} onChange={e => setBatch(e.target.value)} />
    </>}
    <div className={formRow}>
      <DayInput label="Começa em" value={terms.startsOn} change={startsOn => set({ startsOn })} /><DayInput label="Vence em" value={terms.endsOn} min={terms.startsOn ?? lists.today} change={endsOn => set({ endsOn })} />
      <MoneyInput label="Pedido a partir de" value={terms.minCents} change={minCents => set({ minCents })} /><MoneyInput label="Desconto máximo" value={terms.maxDiscountCents} change={maxDiscountCents => set({ maxDiscountCents })} />
    </div>
    {lists.segments.length > 0 && <SelectField label="Só para o segmento" value={segmentId || ""} onChange={e => setSegment(Number(e.target.value))}><option value="">Todos os clientes</option>{lists.segments.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>}
    <Submit error={command.error} busy={command.busy} disabled={command.blocked || !ready} back={close}>{one ? "Criar cupom" : "Gerar cupons"}</Submit>
  </form></Dialog>
}

type Uses = { id: number; number: string; customer: string | null; discountCents: number; state: "reserved" | "used" | "released"; at: string }[]
const useStates = { reserved: "Pedido em aberto", used: "Usado", released: "Devolvido" }
function UsesDialog({ coupon, close }: { coupon: CouponRow; close: () => void }) {
  const { data, failed, problem } = useData<Uses>(`coupons/${coupon.id}/uses`)
  return <Dialog title={"Usos · " + coupon.code} close={close}><Loaded what="usos" data={data} failed={failed} problem={problem}>{rows => <div>
    {rows.map(r => <div key={r.id} className={managementRow}>
      <div><b>Pedido #{r.number}</b>{r.customer && " · " + r.customer}<small className="block text-muted">{new Date(r.at).toLocaleString("pt-BR")} · {useStates[r.state]}</small></div><b>{reais(r.discountCents)}</b></div>)}
    {!rows.length && <p className="m-0">Nenhum uso.</p>}
  </div>}</Loaded></Dialog>
}

/** The clipboard needs HTTPS or this computer. On plain HTTP the code shows selected, to copy by hand. */
function CopyCode({ code }: { code: string }) {
  const [state, setState] = useState<"copied" | "select">()
  async function copy() { try { await navigator.clipboard.writeText(code); setState("copied") } catch { setState("select") } }
  return <>
    {state === "select" && <input aria-label="Código para copiar" readOnly value={code} ref={element => element?.select()} className="min-h-12 w-40 rounded-md border border-solid border-rule px-2 text-inherit" />}
    <Button onClick={() => void copy()} aria-label={"Copiar código " + code}>{state === "copied" ? "Copiado" : "Copiar"}</Button>
  </>
}

type Target = { id?: number; batch?: string; name: string }
function CancelDialog({ target, close }: { target: Target; close: () => void }) {
  const command = useCommand(), { name, ...which } = target
  return <Dialog title="Cancelar cupom" busy={command.busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void command.send("setCoupon", { ...which, status: "canceled" }, close, "Cancelado.") }}>
    <p className="m-0">Cancelar {name}? Não volta a valer. Pedidos que já usaram não mudam.</p>
    <Submit danger error={command.error} busy={command.busy} disabled={command.blocked} back={close}>Cancelar de vez</Submit></form></Dialog>
}

function CouponLine({ coupon: c, cancel, showUses }: { coupon: CouponRow; cancel: () => void; showUses: () => void }) {
  const { access } = useCrm(), command = useCommand(), manage = access["coupons.manage"]
  const set = (status: "active" | "paused", message: string) => void command.send("setCoupon", { id: c.id, status }, undefined, message)
  const about = [c.offer, c.customer, origins[c.source], c.batch, c.status === "scheduled" && c.startsOn && "começa em " + dateLabel(c.startsOn), c.endsOn && "vence em " + dateLabel(c.endsOn), c.minCents && "pedido a partir de " + reais(c.minCents)]
  return <article aria-label={c.code} className={managementRow}>
    <div className="min-w-0 flex-1 basis-[260px]"><b className="font-mono text-[1.1rem]">{c.code}</b> <span className={"font-semibold " + states[c.status].tone}>{states[c.status].name}</span>
      <small>{about.filter(Boolean).join(" · ")}</small>
      <small>{c.maxUses ? `${c.uses} de ${c.maxUses} usos` : `${c.uses} ${c.uses === 1 ? "uso" : "usos"}`}{c.uses > 0 && ` · ${reais(c.discountCents)} em descontos · ${reais(c.revenueCents)} em vendas`}</small>
      {command.error && <span role="alert" className="text-danger">{command.error}</span>}</div>
    <div className={rowActions + " max-[760px]:grid-cols-2!"}><CopyCode code={c.code} />
      {manage && c.uses > 0 && <Button onClick={showUses}>Usos</Button>}
      {manage && c.status === "paused" && <Button disabled={command.blocked} onClick={() => set("active", "Cupom ativo.")}>Reativar</Button>}
      {manage && (c.status === "active" || c.status === "scheduled") && <Button disabled={command.blocked} onClick={() => set("paused", "Cupom pausado.")}>Pausar</Button>}
      {manage && ["active", "scheduled", "paused"].includes(c.status) && <Button color="error" className="min-[761px]:ml-3" onClick={cancel}>Cancelar</Button>}</div>
  </article>
}

export default function Coupons() {
  const { access, lists, focus } = useCrm(), manage = access["coupons.manage"], command = useCommand()
  const [filter, setFilter] = useState({ search: "", status: "" as Standing | "", offer: typeof focus.offer === "number" ? focus.offer : 0, batch: "" }), [offset, setOffset] = useState(0)
  const [creating, setCreating] = useState(false), [uses, setUses] = useState<CouponRow>(), [target, setTarget] = useState<Target>(), [fileIssue, setFileIssue] = useState("")
  const { batch, offer, status } = filter, change = (part: Partial<typeof filter>) => { setFilter({ ...filter, ...part }); setOffset(0) }
  const { data, failed, problem } = useData<{ rows: CouponRow[]; more: boolean; batches: { name: string; count: number }[] }>("coupons?" + query({ search: filter.search.trim(), status, offer: offer || undefined, batch, offset: offset || undefined }))
  const setBatch = (next: "active" | "paused", message: string) => void command.send("setCoupon", { batch, status: next }, undefined, message)
  const save = (format: "csv" | "xlsx") => download("/api/crm/export/coupons?" + query({ format, batch, offer: offer || undefined }), "cupons." + format).then(() => setFileIssue(""), () => setFileIssue("Não foi possível baixar o arquivo."))
  return <Panel title="Cupons" action={manage && <Button variant="contained" color="primary" onClick={() => setCreating(true)}>Novo cupom</Button>}>
    <div className="grid gap-3">
      <SearchField label="Buscar código" value={filter.search} update={search => change({ search })} />
      <FilterGroup label="Situação"><FilterButton pressed={!status} onClick={() => change({ status: "" })}>Todos</FilterButton>
        {(Object.keys(states) as Standing[]).map(s => <FilterButton key={s} pressed={status === s} onClick={() => change({ status: s })}>{states[s].name}</FilterButton>)}</FilterGroup>
      <div className={formRow}>
        <SelectField label="Promoção" value={offer || ""} onChange={e => change({ offer: Number(e.target.value) })}><option value="">Todas</option>{lists.offers.filter(o => o.kind === "promotion" && o.trigger === "code").map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</SelectField>
        {!!data?.batches.length && <SelectField label="Lote" value={batch} onChange={e => change({ batch: e.target.value as string })}><option value="">Todos</option>{data.batches.map(b => <option key={b.name} value={b.name}>{b.name} · {b.count}</option>)}</SelectField>}
      </div>
      {manage && <div className={rowActions}>
        <Button onClick={() => void save("csv")}>Baixar CSV</Button><Button onClick={() => void save("xlsx")}>Baixar Excel</Button>
        {batch && <><Button disabled={command.blocked} onClick={() => setBatch("paused", "Lote pausado.")}>Pausar lote</Button><Button disabled={command.blocked} onClick={() => setBatch("active", "Lote ativo.")}>Reativar lote</Button>
          <Button color="error" className="min-[761px]:ml-auto" onClick={() => setTarget({ batch, name: "o lote " + batch })}>Cancelar lote</Button></>}
      </div>}
      {(command.error || fileIssue) && <p role="alert" className="m-0! text-danger!">{command.error || fileIssue}</p>}
    </div>
    <Loaded what="cupons" data={data} failed={failed} problem={problem}>{page => <div className="mt-4">
      {page.rows.map(c => <CouponLine key={c.id} coupon={c} showUses={() => setUses(c)} cancel={() => setTarget({ id: c.id, name: "o cupom " + c.code })} />)}
      {!page.rows.length && <Empty>Nenhum cupom aqui.</Empty>}
      <More offset={offset} more={page.more} step={pageSize} change={setOffset} />
    </div>}</Loaded>
    {creating && <CouponForm offerId={offer || undefined} close={() => setCreating(false)} />}
    {uses && <UsesDialog coupon={uses} close={() => setUses(undefined)} />}
    {target && <CancelDialog target={target} close={() => setTarget(undefined)} />}
  </Panel>
}
