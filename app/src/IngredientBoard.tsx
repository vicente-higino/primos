import { useEffect, useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import Checkbox from "@mui/material/Checkbox"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { changeIngredient, ingredientList, type IngredientCommand } from "./api"
import type { IngredientEntry, Portion } from "./catalog"
import { stations, type Station } from "./domain"
import { stationNames } from "./ticketLabels"
import { ChoiceGroup, Field, FilterButton, FilterGroup, Modal, SelectField } from "./ui"
import { availabilityChoices, checkLabel, modalHeading, summaryClass } from "./styles"

const units = (["un", "g", "ml", "porção"] as const).map(unit => [unit, unit] as const)
const plainTap = "-my-1 min-h-12 min-w-0 cursor-pointer self-stretch rounded-md border-0 bg-transparent py-1 text-left font-[inherit] text-[inherit] disabled:cursor-default"

type Saved = (list: IngredientEntry[]) => void

/** Sends one command for a dialog, keeping its busy state and error message. */
function useCommand(online: boolean, saved: Saved, close: () => void) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  async function run(command: IngredientCommand) {
    if (saving || !online) return
    setSaving(true); setError("")
    try {
      saved(await changeIngredient(command))
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar.")
      setSaving(false)
    }
  }
  return { saving, error, run }
}

function NewIngredient({ online, close, saved }: { online: boolean; close: () => void; saved: Saved }) {
  const [name, setName] = useState("")
  const [unit, setUnit] = useState<Portion["unit"]>("porção")
  const { saving, error, run } = useCommand(online, saved, close)
  return <Modal aria-labelledby="new-ingredient-title" onCancel={event => { if (saving) event.preventDefault(); else close() }} className="w-[min(520px,96vw)]">
    <form className="grid gap-4" onSubmit={event => { event.preventDefault(); void run({ action: "create", name, unit }) }}>
      <div className={modalHeading}>
        <Typography variant="h2" id="new-ingredient-title">Novo ingrediente</Typography>
        <Button className="text-[1.4rem] leading-none" type="button" aria-label="Fechar" disabled={saving} onClick={close}>×</Button>
      </div>
      <Field label="Nome do ingrediente" required value={name} input={{ maxLength: 100 }} onChange={event => setName(event.target.value)} />
      <ChoiceGroup compact label="Unidade" value={unit} change={setUnit} options={units} />
      <small className="text-muted">Fica disponível para as receitas. Nomes iguais com a mesma unidade não são duplicados.</small>
      {error && <p className="m-0 text-danger" role="alert">{error}</p>}
      <Button type="submit" variant="contained" color="primary" disabled={saving || !online || !name.trim()}>{saving ? "Salvando…" : "Criar ingrediente"}</Button>
    </form>
  </Modal>
}

function IngredientEditor({ entry, others, menuVersion, online, close, saved }: {
  entry: IngredientEntry; others: IngredientEntry[]; menuVersion: number; online: boolean; close: () => void; saved: Saved
}) {
  const [name, setName] = useState(entry.name)
  const [unit, setUnit] = useState<Portion["unit"]>(entry.unit)
  const [into, setInto] = useState("")
  const { saving, error, run } = useCommand(online, saved, close)
  // Summary picks save at once and keep the dialog open; others holds the latest list.
  const highlight = (others.find(other => other.id === entry.id) ?? entry).highlight
  const [picking, setPicking] = useState(false)
  const [pickError, setPickError] = useState("")
  async function pick(station: Station, highlighted: boolean) {
    if (picking || saving || !online) return
    setPicking(true); setPickError("")
    try {
      saved(await changeIngredient({ action: "highlight", id: entry.id, station, highlighted }))
    } catch (reason) {
      setPickError(reason instanceof Error ? reason.message : "Não foi possível salvar.")
    } finally { setPicking(false) }
  }
  const targets = others.filter(other => other.id !== entry.id && other.unit === entry.unit && !other.hidden)
  const target = targets.find(other => String(other.id) === into)
  function merge() {
    if (target && window.confirm("Juntar “" + entry.name + "” com “" + target.name + "”? As receitas passam a usar “" + target.name + "” e “" + entry.name + "” sai da lista."))
      void run({ action: "merge", id: entry.id, into: target.id, menuVersion })
  }
  return <Modal aria-labelledby="ingredient-title" onCancel={event => { if (saving) event.preventDefault(); else close() }}
    className="w-[min(520px,96vw)]">
    <form className="grid gap-4" onSubmit={(event: FormEvent) => { event.preventDefault(); void run({ action: "edit", id: entry.id, name, unit, menuVersion }) }}>
      <div className={modalHeading}>
        <Typography variant="h2" id="ingredient-title">Editar ingrediente</Typography>
        <Button className="text-[1.4rem] leading-none" type="button" aria-label="Fechar" disabled={saving} onClick={close}>×</Button>
      </div>
      <Field label="Nome do ingrediente" required value={name} input={{ maxLength: 100 }} onChange={event => setName(event.target.value)} />
      <ChoiceGroup compact label="Unidade" value={unit} change={setUnit} options={units} disabled={entry.tracked}
        hint={entry.tracked ? "Controlado no estoque: a unidade não pode mudar." : "As quantidades das receitas não são convertidas."} />
      <div>
        <strong>Usado em {entry.products.length} {entry.products.length === 1 ? "produto" : "produtos"}</strong>
        <small className="block text-muted">{entry.products.join(" · ") || "Nenhum produto publicado."}</small>
      </div>
      <fieldset className="m-0 grid gap-1 border-0 p-0">
        <legend className="p-0 font-semibold">Resumo da fila na cozinha</legend>
        <small className="text-muted">Estações que mostram o total deste ingrediente em “Ingredientes da fila”. Salva na hora.</small>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,150px),1fr))] gap-x-3">
          {stations.map(station => <label key={station} className={checkLabel}>
            <Checkbox color="success" checked={highlight.includes(station)} disabled={picking || saving || !online}
              onChange={event => void pick(station, event.target.checked)} />{stationNames[station]}
          </label>)}
        </div>
        {pickError && <p className="m-0 text-danger" role="alert">{pickError}</p>}
      </fieldset>
      {error && <p className="m-0 text-danger" role="alert">{error}</p>}
      <Button type="submit" variant="contained" color="primary" disabled={saving || !online || !name.trim()}>{saving ? "Publicando…" : "Publicar alterações"}</Button>
      {/* Rare, lasting changes stay below the save button, apart from everyday edits. */}
      <section className="grid gap-3 border-0 border-t border-solid border-rule pt-4">
        {targets.length > 0 && <div className="grid gap-2">
          <SelectField label="Juntar com outro ingrediente" value={into} onChange={event => setInto(event.target.value as string)}
            hint={"As receitas passam a usar o escolhido. Mesma unidade (" + entry.unit + ") e saldo zerado no estoque."}>
            <option value="">Escolha o ingrediente que fica</option>
            {targets.map(other => <option key={other.id} value={other.id}>{other.name}</option>)}
          </SelectField>
          <Button type="button" variant="outlined" color="error" className="min-h-12" disabled={saving || !online || !target} onClick={merge}>Juntar</Button>
        </div>}
        {entry.hidden ? <Button type="button" variant="outlined" className="min-h-12" disabled={saving || !online}
          onClick={() => void run({ action: "hide", id: entry.id, hidden: false })}>Mostrar ingrediente</Button>
          : entry.products.length === 0 && <Button type="button" variant="outlined" color="error" className="min-h-12" disabled={saving || !online}
            onClick={() => void run({ action: "hide", id: entry.id, hidden: true })}>Ocultar ingrediente</Button>}
      </section>
    </form>
  </Modal>
}

/**
 * Kitchen panel: loads the list only when opened, so busy screens do not fetch it on every update.
 * A station sees only the ingredients its recipes prepare; without one, every ingredient a product uses.
 */
export function MissingIngredients({ online, station, large = false }: { online: boolean; station?: Station; large?: boolean }) {
  const [open, setOpen] = useState(false)
  return <details className="mb-[18px] border-y border-rule bg-white px-3.5" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className={`${summaryClass} ${large ? "min-h-14 text-[1.12rem]" : ""}`}>Marcar ingredientes em falta</summary>
    {open && <div className="pb-3"><IngredientBoard online={online} station={station ?? "all"} /></div>}
  </details>
}

/**
 * Ingredients with Disponível / Esgotado. Cardápio passes menuVersion to allow editing; the kitchen
 * shows the same toggles without it. Esgotado blocks products that cannot go out without the ingredient.
 */
export default function IngredientBoard({ online, stockVersion, menuVersion, station }: {
  online: boolean; stockVersion?: number; menuVersion?: number
  /** Kitchen only: a station, or "all" for every ingredient a product uses. */
  station?: Station | "all"
}) {
  const [list, setList] = useState<IngredientEntry[] | null>(null)
  const [search, setSearch] = useState("")
  const [busy, setBusy] = useState<number | null>(null)
  const [failure, setFailure] = useState<{ id: number; message: string } | null>(null)
  const [editing, setEditing] = useState<IngredientEntry | null>(null)
  const [creating, setCreating] = useState(false)
  const [hiddenView, setHiddenView] = useState(false)
  useEffect(() => {
    if (!online) return
    let live = true
    ingredientList().then(result => { if (live) setList(result) }).catch(() => undefined)
    return () => { live = false }
  }, [online, stockVersion, menuVersion])
  async function hide(entry: IngredientEntry, hidden: boolean) {
    await send(entry, { action: "hide", id: entry.id, hidden })
  }
  async function toggle(entry: IngredientEntry, available: boolean) {
    await send(entry, { action: "availability", id: entry.id, available })
  }
  async function send(entry: IngredientEntry, command: IngredientCommand) {
    if (busy !== null || !online) return
    setBusy(entry.id); setFailure(null)
    try {
      setList(await changeIngredient(command))
    } catch (reason) {
      setFailure({ id: entry.id, message: reason instanceof Error ? reason.message : "Não foi possível salvar." })
    } finally { setBusy(null) }
  }
  if (!list) return <p role="status">{online ? "Carregando ingredientes…" : "Aguarde a conexão."}</p>
  const edit = menuVersion !== undefined
  const relevant = (entry: IngredientEntry) => station === undefined || (station === "all" ? entry.products.length > 0 : entry.stations.includes(station))
  const visible = list.filter(entry => !entry.hidden && relevant(entry))
  const hidden = list.filter(entry => entry.hidden)
  // Back to Ativos once nothing is hidden, instead of an empty list.
  const viewHidden = edit && hiddenView && hidden.length > 0
  const showing = viewHidden ? hidden : visible
  const out = visible.filter(entry => !entry.available).length
  const results = showing.filter(entry => normalize(entry.name).includes(normalize(search.trim())))
  return <section className="grid gap-3">
    <div className={`grid gap-3 ${edit ? "grid-cols-[minmax(0,1fr)_auto] max-[480px]:grid-cols-1" : ""}`}>
      <SearchField label="Buscar ingrediente" value={search} update={setSearch} />
      {edit && <Button variant="contained" color="primary" className="min-h-12" disabled={!online} onClick={() => setCreating(true)}>Novo ingrediente</Button>}
    </div>
    {edit && hidden.length > 0 && <FilterGroup label="Ingredientes">
      <FilterButton pressed={!viewHidden} count={visible.length} onClick={() => setHiddenView(false)}>Ativos</FilterButton>
      <FilterButton pressed={viewHidden} count={hidden.length} onClick={() => setHiddenView(true)}>Ocultos</FilterButton>
    </FilterGroup>}
    <span role="status" className="text-muted">{viewHidden ? results.length + " de " + hidden.length + " ocultos" : results.length + " de " + visible.length + " ingredientes · " + out + " em falta"}</span>
    <div>
      {results.map(entry => {
        const shown = busy === entry.id ? (entry.available ? "soldOut" : "active") : entry.available ? "active" : "soldOut"
        const details = <>{entry.name}
          <small className="block font-normal text-muted">{entry.unit} · Usado em {entry.products.length} {entry.products.length === 1 ? "produto" : "produtos"}{entry.tracked && " · Estoque"}{edit && entry.highlight.length > 0 && " · Resumo: " + entry.highlight.map(station => stationNames[station]).join(", ")}</small>
        </>
        return <article key={entry.id} className={`grid ${edit ? "grid-cols-[minmax(0,1fr)_minmax(220px,280px)_auto]" : "grid-cols-[minmax(0,1fr)_minmax(220px,280px)]"} items-center gap-3 border-0 border-b border-solid border-rule px-4 py-3 [overflow-wrap:anywhere] max-[760px]:grid-cols-[minmax(0,1fr)_auto] max-[660px]:gap-2 max-[660px]:px-1`}>
          {edit ? <button type="button" tabIndex={-1} disabled={!online} onClick={() => setEditing(entry)} className={`${plainTap} font-semibold`}>{details}</button>
            : <div className="min-w-0 font-semibold">{details}</div>}
          {entry.hidden ? <Button type="button" variant="outlined" className="min-h-12 max-[760px]:col-span-full max-[760px]:row-start-2" disabled={!online || busy !== null}
            onClick={() => void hide(entry, false)}>Mostrar</Button>
            : <ChoiceGroup compact label={"Disponibilidade de " + entry.name} value={shown} options={availabilityChoices}
              disabled={!online || busy !== null} change={choice => void toggle(entry, choice === "active")}
              className="[&>span:first-child]:sr-only max-[760px]:col-span-full max-[760px]:row-start-2" />}
          {edit && <Button type="button" disabled={!online} aria-label={"Editar " + entry.name} className="min-h-12 max-[760px]:col-start-2 max-[760px]:row-start-1"
            onClick={() => setEditing(entry)}>Editar</Button>}
          {failure?.id === entry.id && <p className="col-span-full m-0 text-danger" role="alert">{failure.message}</p>}
        </article>
      })}
      {!results.length && <p role="status">Nenhum ingrediente encontrado.</p>}
    </div>
    {editing && edit && <IngredientEditor entry={editing} others={list} menuVersion={menuVersion} online={online} close={() => setEditing(null)} saved={setList} />}
    {creating && <NewIngredient online={online} close={() => setCreating(false)} saved={setList} />}
  </section>
}
