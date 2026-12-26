import { useEffect, useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { changeStations, getStations } from "./api"
import { useLive } from "./live"
import { Notice } from "./Shell"
import { packingStation, type ManagedStation, type StationCommand, type StationsView } from "./stations"
import { managementPanel, managementRow, modalHeading } from "./styles"
import { ChoiceGroup, CloseButton, Field, Modal, Loading } from "./ui"

const count = (n: number, one: string, many: string) => n > 0 && n + " " + (n === 1 ? one : many)

function usage({ products, screens, orders }: ManagedStation) {
  return [count(products.length, "produto", "produtos"), count(screens.length, "tela", "telas"),
    count(orders, "pedido aberto", "pedidos abertos")].filter(Boolean).join(" · ")
}

type Run = (command: StationCommand) => Promise<boolean>
type RowProps = { station: ManagedStation; disabled: boolean; run: Run; rename: () => void }

function StationRow({ station, disabled, run, rename, move, first, last }: RowProps & {
  move?: (by: number) => void; first?: boolean; last?: boolean
}) {
  const { id, name, version, archived, products, screens, orders, printers } = station
  const inUse = products.length > 0 || screens.length > 0 || orders > 0
  return <li className={`${managementRow} border-t first:!pt-3`}>
    <div>
      <b>{name}</b>
      <small>{usage(station) || "Sem uso"}</small>
      {!archived && !printers.length && <small className="!text-warning">Nenhuma impressora</small>}
      {inUse && <details>
        <summary className="min-h-12 cursor-pointer py-3 font-semibold text-ok">Ver usos</summary>
        {products.length > 0 && <small><b>Produtos:</b> {products.join(", ")}</small>}
        {screens.length > 0 && <small><b>Telas:</b> {screens.join(", ")}</small>}
        {printers.length > 0 && <small><b>Impressoras:</b> {printers.join(", ")}</small>}
      </details>}
    </div>
    <div className="flex flex-wrap gap-3 max-[760px]:w-full max-[760px]:gap-2 [&_button]:whitespace-nowrap max-[760px]:[&>button]:flex-auto max-[760px]:[&>button]:px-2">
      {move && <div className="flex gap-3 max-[760px]:gap-2">
        <Button className="min-h-12 min-w-12" aria-label={"Subir " + name} disabled={disabled || first} onClick={() => move(-1)}>↑</Button>
        <Button className="min-h-12 min-w-12" aria-label={"Descer " + name} disabled={disabled || last} onClick={() => move(1)}>↓</Button>
      </div>}
      <Button className="min-h-12" aria-label={"Renomear " + name} disabled={disabled} onClick={rename}>Renomear</Button>
      {id !== packingStation && <Button className="min-h-12" color={archived ? "success" : "error"} disabled={disabled || (!archived && inUse)}
        aria-label={(archived ? "Reativar " : "Arquivar ") + name} onClick={() => {
          if (archived || window.confirm("Arquivar a estação “" + name + "”? Ela sai das telas e das impressoras."))
            void run({ action: "archive", id, version, archived: !archived })
        }}>{archived ? "Reativar" : "Arquivar"}</Button>}
    </div>
  </li>
}

function NameDialog({ station, busy, online, error, close, run }: {
  station?: ManagedStation; busy: boolean; online: boolean; error: string; close: () => void; run: Run
}) {
  const [name, setName] = useState(station?.name ?? "")
  const value = name.trim()
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (value.length < 2) return
    if (await run(station ? { action: "rename", id: station.id, version: station.version, name: value } : { action: "create", name: value })) close()
  }
  return <Modal aria-labelledby="station-title" onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <form className="grid gap-4" onSubmit={submit}>
      <div className={modalHeading}>
        <Typography variant="h2" id="station-title">{station ? "Renomear estação" : "Nova estação"}</Typography>
        <CloseButton disabled={busy} onClick={close} />
      </div>
      <Field label="Nome da estação" required value={name} placeholder="Ex.: Montagem" input={{ maxLength: 30, autoComplete: "off" }}
        onChange={event => setName(event.target.value)} />
      {error && <p role="alert" className="m-0 text-danger">{error}</p>}
      <Button type="submit" variant="contained" color="primary" className="min-h-12"
        disabled={busy || !online || value.length < 2 || value === station?.name}>{busy ? "Salvando…" : station ? "Salvar nome" : "Criar estação"}</Button>
    </form>
  </Modal>
}

export default function StationsPanel({ online, refresh }: { online: boolean; refresh: number }) {
  // Each live snapshot can change what is in use.
  const { orders } = useLive()
  const [view, setView] = useState<StationsView>()
  const list = view?.stations
  const [editing, setEditing] = useState<{ station?: ManagedStation }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!online || busy) return
    const controller = new AbortController()
    getStations(controller.signal).then(latest => {
      if (controller.signal.aborted) return
      setView(latest)
      setFailed(false)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [online, busy, refresh, orders])

  const run: Run = async command => {
    if (busy || !online) return false
    setBusy(true)
    setError("")
    try {
      setView(await changeStations(command))
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a estação.")
      return false
    } finally { setBusy(false) }
  }
  const prep = list?.filter(s => !s.archived && s.id !== packingStation) ?? []
  const packing = list?.find(s => s.id === packingStation)
  const archived = list?.filter(s => s.archived) ?? []
  const disabled = busy || !online || failed
  const show = (station?: ManagedStation) => { setError(""); setEditing({ station }) }
  const move = (index: number, by: number) => {
    const ids = prep.map(s => s.id)
    ids.splice(index + by, 0, ...ids.splice(index, 1))
    void run({ action: "reorder", ids })
  }
  return <section className={managementPanel}>
    {view && <div className="mb-6 grid gap-3">
      <Typography variant="h2">Acompanhamento da cozinha</Typography>
      <ChoiceGroup label="Como a cozinha recebe os pedidos" value={view.paper ? "paper" : "screens"} disabled={disabled} className="max-w-[560px]"
        change={value => void run({ action: "paper", paper: value === "paper" })}
        options={[["screens", "Telas", { detail: "Iniciar e Pronto em cada estação" }], ["paper", "Só comandas", { detail: "Um Pronto por pedido" }]]} />
      {view.paper && view.unprinted.length > 0 && <Notice severity="warning">Sem impressora de papel para comandas: {view.unprinted.join(", ")}.</Notice>}
    </div>}
    <div className={managementRow}>
      <Typography variant="h2">Estações da cozinha</Typography>
      <Button variant="contained" color="primary" className="min-h-12" disabled={disabled || !list} onClick={() => show()}>Nova estação</Button>
    </div>
    {failed && <Notice severity="error">Falha ao carregar as estações.</Notice>}
    {error && !editing && <Notice severity="error">{error}</Notice>}
    {!list && !failed && <Loading>Carregando estações…</Loading>}
    {list && <ul className="m-0 list-none p-0" aria-label="Estações em uso">
      {prep.map((station, index) => <StationRow key={station.id} station={station} disabled={disabled} run={run} rename={() => show(station)}
        move={by => move(index, by)} first={index === 0} last={index === prep.length - 1} />)}
      {packing && <StationRow station={packing} disabled={disabled} run={run} rename={() => show(packing)} />}
    </ul>}
    {archived.length > 0 && <>
      <Typography variant="h3" className="!mt-6 text-[1.1rem] font-bold">Arquivadas</Typography>
      <ul className="m-0 list-none p-0" aria-label="Estações arquivadas">
        {archived.map(station => <StationRow key={station.id} station={station} disabled={disabled} run={run} rename={() => show(station)} />)}
      </ul>
    </>}
    {editing && <NameDialog station={editing.station} busy={busy} online={online} error={error} run={run}
      close={() => { setEditing(undefined); setError("") }} />}
  </section>
}
