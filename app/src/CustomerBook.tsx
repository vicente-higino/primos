import { useLive } from "./live"
import { useEffect, useRef, useState } from "react"
import { customerOrders, request } from "./api"
import { TicketLine } from "./Ingredients"
import { type Address, freeLabels, type Customer, type ProfileInput, type SearchResult, addressLimit, profileIssue, savedAddress } from "./customers"
import type { RestaurantOrder } from "./domain"
import { CreditDetails } from "./CreditPanel"
import { permissions } from "./staff"
import QuickFill from "./QuickFill"
import SearchField from "./SearchField"
import { menuLabel, money, typeLabels } from "./ticketLabels"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { Field, Modal, Loading } from "./ui"
import { SavedAddresses } from "./CustomerLink"
import { actionLine, checkLabel, summaryClass } from "./styles"

const bar = "flex items-center justify-between gap-2.5 border-0 border-solid border-rule px-4 py-3"
const block = "grid grid-cols-[minmax(0,1fr)] content-start gap-3 border-0 border-t border-solid border-rule pt-3"

const blankAddress = { label: "", address: "", reference: "" }

export default function CustomerBook({ orders, close, select, initial, seed, only, start, useLabel = "Usar no pedido" }: {
  orders: RestaurantOrder[]; close: () => void
  /** Left out where the person may only look and edit. `picked`: the address was tapped, not just the first one. */
  select?: (customer: Customer, address?: Address, order?: RestaurantOrder, picked?: boolean) => void
  /** Only this customer, without the search. */ only?: boolean; /** Opens the form at once, for the initial customer or a new one. */ start?: "edit"; useLabel?: string
  initial?: Customer; seed: ProfileInput
}) {
  const { online, staff, terminal } = useLive()
  const access = staff && permissions(staff)
  const credit = access && terminal !== "Delivery" && (access["credit.view"] || access["credit.manage"])
  const [query, setQuery] = useState(initial?.phone ?? seed.phone)
  const [offset, setOffset] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState<SearchResult>()
  const [current, setCurrent] = useState(initial)
  const [profile, setProfile] = useState<ProfileInput | undefined>(start && (initial ?? seed))
  const [index, setIndex] = useState(0)
  // Until the operator picks an address, repeating uses the one that order went to.
  const [picked, setPicked] = useState(false)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  // The live list only holds today's closed orders, so past orders load from the server, again whenever the list reloads.
  const [loaded, setLoaded] = useState<{ id: number; orders: RestaurantOrder[] }>()
  const history = current && loaded?.id === current.id ? loaded.orders : []
  useEffect(() => {
    if (!current || !online) return
    const controller = new AbortController()
    void customerOrders(current.id, controller.signal)
      .then(rows => { if (!controller.signal.aborted) setLoaded({ id: current.id, orders: rows }) })
      .catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [current, online, orders])
  const selected = current?.addresses[index]
  // Each step replaces the button that opened it, so move keyboard focus to the new heading.
  const step = profile ? "edit" : current?.id ?? "search"
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step) return
    shown.current = step
    // Typing in the search field also returns to the list; leave that focus alone.
    if (!heading.current?.closest("dialog")?.contains(document.activeElement)) heading.current?.focus()
  }, [step])
  useEffect(() => {
    if (current || profile || !online) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void request<SearchResult>("/api/customers", { method:"POST", signal:controller.signal,
        body: JSON.stringify({ action:"search", query, offset }) })
        .then(rows => { if (!controller.signal.aborted) setResult(rows) })
        .catch(e => { if (!controller.signal.aborted) setError(e.message) })
    },180)
    return () => { clearTimeout(timer); controller.abort() }
  }, [current,profile,online,query,offset,refresh])
  function search(text: string, start = 0) {
    setError(""); setResult(undefined); setCurrent(undefined); setProfile(undefined)
    setOffset(start); setQuery(text); setRefresh(refresh+1); setSaved(false)
  }
  function show(c: Customer) {
    setCurrent(c); setProfile(undefined); setError(""); setIndex(0); setPicked(false)
  }
  async function save() {
    if (saving || !profile) return
    const issue = profileIssue(profile)
    if (issue) { setError(issue); return }
    setSaving(true)
    try {
      const customer = await request<Customer>("/api/customers", {
        method:"POST", body: JSON.stringify({ action:"save", profile }) })
      show(customer)
      setSaved(true)
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível salvar.") }
    finally { setSaving(false) }
  }
  const change = (i: number, part: Partial<Address>) => {
    // Changing the address text drops its saved pin; the next order with it can save a new one.
    if (profile) setProfile({ ...profile, addresses: profile.addresses.map((a,j) => i !== j ? a
      : part.address !== undefined && part.address !== a.address ? { ...a, ...part, point: undefined } : { ...a, ...part }) })
  }
  return <Modal variant="panel" aria-labelledby="customers-title"
    className="h-[min(780px,var(--visible-height,100dvh))] max-h-[var(--visible-height,100dvh)] w-[min(600px,100vw)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden [overflow-wrap:anywhere] open:grid"
    onCancel={e => saving ? e.preventDefault() : close()}>
    <header className={`${bar} border-b`}>
      <Typography variant="h2" id="customers-title" ref={heading} tabIndex={-1}>{profile ? profile.id ? "Editar cadastro" : "Novo cliente" : current?.name ?? "Clientes"}</Typography>
      <Button type="button" className="shrink-0" disabled={saving} onClick={close}>Fechar</Button>
    </header>
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3 overflow-y-auto p-4 scroll-p-4" key={step}>
      {profile ? <>
        <Field label="Nome do cliente" value={profile.name} input={{ maxLength: 120 }}
          onChange={e => setProfile({ ...profile, name:e.target.value })} />
        <Field label="Telefone com DDD" value={profile.phone} type="tel" input={{ maxLength: 24 }}
          onChange={e => setProfile({ ...profile, phone:e.target.value })} />
        {(profile.shared || error.includes("já tem cadastro")) && <label className={checkLabel}><Checkbox color="success" checked={!!profile.shared} onChange={e => { setProfile({ ...profile, shared: e.target.checked }); setError("") }} />É outra pessoa neste número</label>}
        {profile.addresses.map((a,i) => <div className={block} key={i}>
          <Field label="Identificação do endereço" placeholder="Casa ou trabalho" input={{ maxLength: 40 }}
            value={a.label} onChange={e => change(i,{label:e.target.value})} />
          <QuickFill label="Preencher identificação" options={freeLabels(profile.addresses, i)} value={a.label} choose={label => change(i,{label})} />
          <Field label="Endereço completo" input={{ maxLength: 240 }} value={a.address} onChange={e => change(i,{address:e.target.value})} />
          <Field label="Referência" input={{ maxLength: 160 }} value={a.reference} onChange={e => change(i,{reference:e.target.value})}
            hint={a.point ? "Ponto no mapa salvo" : "Sem ponto no mapa"} />
          <Button type="button" color="error" onClick={() => {
            if (!a.address || window.confirm("Remover este endereço do cadastro?"))
              setProfile({...profile,addresses:profile.addresses.filter((_,j) => j !== i)})
          }}>Remover endereço</Button>
        </div>)}
        {profile.addresses.length < addressLimit && <Button type="button" onClick={() => setProfile({ ...profile,
          addresses:[...profile.addresses,blankAddress] })}>Adicionar endereço</Button>}
      </> : current ? <>
        <p>{current.phone}{saved && <strong role="status"> · Cadastro salvo</strong>}</p>
        <div className={`${actionLine} my-0`}>
          {!only && <Button type="button" onClick={() => search(query)}>Voltar à busca</Button>}
          <Button type="button" onClick={() => setProfile(current)}>Editar cadastro</Button>
        </div>
        <SavedAddresses title="Endereço para entrega" addresses={current.addresses} selected={(_,i) => i === index} choose={(_,i) => { setIndex(i); setPicked(true) }} />
        {!current.addresses.length && <p>Nenhum endereço salvo.</p>}
        {credit && <details><summary className={summaryClass}>Fiado</summary><CreditDetails key={current.id} customerId={current.id!} name={current.name} /></details>}
        <h3 className="m-0">Pedidos anteriores{loaded?.id === current.id && ` (${history.length === 30 ? "últimos 30" : history.length})`}</h3>
        {loaded?.id !== current.id ? !error && <Loading row>Carregando pedidos…</Loading> : !history.length && <p>Nenhum pedido vinculado.</p>}
        {history.map(o => <div key={o.id} className="flex flex-wrap items-start justify-between gap-x-3 border-0 border-t border-solid border-rule pt-3">
          <details className="min-w-0 flex-[1_1_220px]">
          <summary className={summaryClass}>#{o.number} · {new Date(o.createdAt).toLocaleDateString("pt-BR")} · {money(o.total)} · {o.canceled ? "Cancelado" : o.status === "completed" ? "Concluído" : "Em aberto"}
            <small className="block font-normal text-ink">{o.lines.map(l => l.quantity + "× " + menuLabel(l.name)).join(", ")}</small></summary>
          <p>{typeLabels[o.orderType]} {o.delivery?.address}</p>
          <ul className="my-3 p-0">{o.lines.map(l => <TicketLine line={l} key={l.id} demo={false} />)}</ul>
          </details>
          {select && <Button type="button" className="ml-auto" aria-label={"Repetir pedido #" + o.number} disabled={!online} onClick={() => select(current, (!picked && o.delivery && savedAddress(current, o.delivery.address)) || selected, o, picked)}>Repetir</Button>}
        </div>)}
      </> : <>
        <SearchField label="Buscar por nome ou telefone" value={query} update={search} />
        {result ? <>
          {!result.customers.length && <p role="status">Nenhum cliente encontrado.</p>}
          {result.customers.map(c => <Button type="button" className="flex-wrap justify-between text-left" key={c.id} onClick={() => show(c)}>
            <strong>{c.name}</strong><span>{c.phone}</span></Button>)}
          <div className={`${actionLine} my-0`}>
            {offset > 0 && <Button type="button" onClick={() => search(query,offset-20)}>Anteriores</Button>}
            {result.more && <Button type="button" onClick={() => search(query,offset+20)}>Próximos</Button>}
          </div>
        </> : online && !error && <Loading>Buscando clientes…</Loading>}
        {error && <Button type="button" onClick={() => search(query)}>Tentar novamente</Button>}
      </>}
    </div>
    <div className={`${bar} max-h-[35dvh] flex-wrap overflow-auto border-t`}>
      {(!online || error) && <p role="alert" className="w-full text-danger">{online ? error : "Aguarde a conexão."}</p>}
      {profile ? <>
        <Button type="button" disabled={saving} onClick={() => { if (only && !current) { close(); return } setProfile(undefined); setError("") }}>Voltar</Button>
        <Button variant="contained" color="primary" className="ml-auto" type="button" disabled={saving || !online} onClick={save}>{saving ? "Salvando…" : "Salvar cliente"}</Button>
      </> : current ? select && <Button type="button" variant="contained" color="primary" className="ml-auto" disabled={!online} onClick={() => select(current,selected,undefined,picked)}>{useLabel}</Button>
        : <Button type="button" variant="contained" color="primary" className="ml-auto" disabled={!online} onClick={() => {
          setError("")
          const isPhone = /^[+()\d -]+$/.test(query)
          setProfile({ ...seed, name: !isPhone && query ? query : seed.name, phone: isPhone ? query : seed.phone })
        }}>Novo cliente</Button>}
    </div>
  </Modal>
}
