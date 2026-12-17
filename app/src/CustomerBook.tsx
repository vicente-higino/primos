import { useEffect, useState } from "react"
import { request } from "./api"
import { openDialog } from "./dialog"
import { TicketLine } from "./Ingredients"
import { type Address, type Customer, type ProfileInput, type SearchResult, profileIssue } from "./customers"
import type { RestaurantOrder } from "./domain"
import SearchField from "./SearchField"
import { money, typeLabels } from "./ticketLabels"
import "./CustomerBook.css"

const blankAddress = { label: "", address: "", reference: "" }

export default function CustomerBook({ orders, online, close, select, initial, seed }: {
  orders: RestaurantOrder[]; online: boolean; close: () => void
  select: (customer: Customer, address?: Address, order?: RestaurantOrder) => void
  initial?: Customer; seed: ProfileInput
}) {
  const [query, setQuery] = useState(initial?.phone ?? seed.phone)
  const [offset, setOffset] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState<SearchResult>()
  const [current, setCurrent] = useState(initial)
  const [profile, setProfile] = useState<ProfileInput>()
  const [index, setIndex] = useState(0)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const history = current ? orders.filter(o => o.customerId === current.id) : []
  const selected = current?.addresses[index]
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
    setCurrent(c); setProfile(undefined); setError(""); setIndex(0)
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
    if (profile) setProfile({ ...profile, addresses: profile.addresses.map((a,j) => i === j ? { ...a,...part } : a) })
  }
  return <dialog ref={openDialog} aria-labelledby="customers-title" className="customer-book"
    onCancel={e => saving ? e.preventDefault() : close()}>
    <header>
      <h2 id="customers-title">{profile ? profile.id ? "Editar cadastro" : "Novo cliente" : current?.name ?? "Clientes"}</h2>
      <button type="button" disabled={saving} onClick={close}>Fechar</button>
    </header>
    <div className="customer-scroll" key={profile ? "edit" : current?.id ?? "search"}>
      {profile ? <>
        <label className="field-label">Nome do cliente<input value={profile.name} maxLength={120}
          onChange={e => setProfile({ ...profile, name:e.target.value })} /></label>
        <label className="field-label">Telefone com DDD<input value={profile.phone} type="tel" maxLength={24}
          onChange={e => setProfile({ ...profile, phone:e.target.value })} /></label>
        {profile.addresses.map((a,i) => <div className="profile-address" key={i}>
          <label className="field-label">Identificação do endereço<input placeholder="Casa ou trabalho" maxLength={40}
            value={a.label} onChange={e => change(i,{label:e.target.value})}/></label>
          <label className="field-label">Endereço completo<input maxLength={240} value={a.address} onChange={e => change(i,{address:e.target.value})}/></label>
          <label className="field-label">Referência<input maxLength={160} value={a.reference} onChange={e => change(i,{reference:e.target.value})}/></label>
          <button type="button" className="caution" onClick={() => {
            if (!a.address || window.confirm("Remover este endereço do cadastro?"))
              setProfile({...profile,addresses:profile.addresses.filter((_,j) => j !== i)})
          }}>Remover endereço</button>
        </div>)}
        {profile.addresses.length < 12 && <button type="button" onClick={() => setProfile({ ...profile,
          addresses:[...profile.addresses,blankAddress] })}>Adicionar endereço</button>}
      </> : current ? <>
        <p>{current.phone}{saved && <strong role="status"> · Cadastro salvo</strong>}</p>
        <div className="action-line">
          <button type="button" onClick={() => search(query)}>Voltar à busca</button>
          <button type="button" onClick={() => setProfile(current)}>Editar cadastro</button>
        </div>
        {!!current.addresses.length && <label className="field-label">Endereço para entrega
          <select value={index} onChange={e => setIndex(Number(e.target.value))}>
            {current.addresses.map((a,i) => <option value={i} key={i}>{a.label}</option>)}
          </select>
          {selected?.address} {selected?.reference}
        </label>}
        <h3>Pedidos anteriores ({history.length})</h3>
        {!history.length && <p>Nenhum pedido vinculado.</p>}
        {history.map(o => <details key={o.id}>
          <summary>#{o.number} · {new Date(o.createdAt).toLocaleDateString("pt-BR")} · {money(o.total)} · {o.canceled ? "Cancelado" : o.status === "completed" ? "Concluído" : "Em aberto"}</summary>
          <p>{typeLabels[o.orderType]} {o.delivery?.address}</p>
          <ul>{o.lines.map(l => <TicketLine line={l} key={l.id} demo={false} />)}</ul>
          <button type="button" disabled={!online} onClick={() => select(current,selected,o)}>Repetir pedido</button>
        </details>)}
      </> : <>
        <SearchField label="Buscar por nome ou telefone" value={query} update={search} />
        {result ? <>
          {!result.customers.length && <p role="status">Nenhum cliente encontrado.</p>}
          {result.customers.map(c => <button type="button" className="profile-hit" key={c.id} onClick={() => show(c)}>
            <strong>{c.name}</strong><span>{c.phone}</span></button>)}
          <div className="action-line">
            {offset > 0 && <button type="button" onClick={() => search(query,offset-20)}>Anteriores</button>}
            {result.more && <button type="button" onClick={() => search(query,offset+20)}>Próximos</button>}
          </div>
        </> : online && !error && <p role="status">Buscando…</p>}
        {error && <button type="button" onClick={() => search(query)}>Tentar novamente</button>}
      </>}
    </div>
    <div className="customer-actions">
      {(!online || error) && <p role="alert" className="late">{online ? error : "Aguarde a conexão."}</p>}
      {profile ? <>
        <button type="button" disabled={saving} onClick={() => { setProfile(undefined); setError("") }}>Voltar</button>
        <button className="primary" type="button" disabled={saving || !online} onClick={save}>{saving ? "Salvando…" : "Salvar cliente"}</button>
      </> : current ? <button type="button" disabled={!online} className="primary" onClick={() => select(current,selected)}>Usar no pedido</button>
        : <button type="button" className="primary" disabled={!online} onClick={() => {
          setError("")
          const isPhone = /^[+()\d -]+$/.test(query)
          setProfile({ ...seed, name: !isPhone && query ? query : seed.name, phone: isPhone ? query : seed.phone })
        }}>Novo cliente</button>}
    </div>
  </dialog>
}
