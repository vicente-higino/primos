import { useEffect, useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { changeIngredient, ingredientList } from "./api"
import type { IngredientEntry, Portion } from "./catalog"
import { ChoiceGroup, Field, Modal } from "./ui"
import { availabilityChoices, modalHeading, summaryClass } from "./styles"

const units = (["un", "g", "ml", "porção"] as const).map(unit => [unit, unit] as const)
const plainTap = "-my-1 min-h-12 min-w-0 cursor-pointer self-stretch rounded-md border-0 bg-transparent py-1 text-left font-[inherit] text-[inherit] disabled:cursor-default"

function IngredientEditor({ entry, menuVersion, online, close, saved }: {
  entry: IngredientEntry; menuVersion: number; online: boolean; close: () => void; saved: (list: IngredientEntry[]) => void
}) {
  const [name, setName] = useState(entry.name)
  const [unit, setUnit] = useState<Portion["unit"]>(entry.unit)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving || !online) return
    setSaving(true); setError("")
    try {
      saved(await changeIngredient({ action: "edit", id: entry.id, name, unit, menuVersion }))
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível publicar.")
      setSaving(false)
    }
  }
  return <Modal aria-labelledby="ingredient-title" onCancel={event => { if (saving) event.preventDefault(); else close() }}
    className="w-[min(520px,96vw)]">
    <form className="grid gap-4" onSubmit={save}>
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
      {error && <p className="m-0 text-danger" role="alert">{error}</p>}
      <Button type="submit" variant="contained" color="primary" disabled={saving || !online || !name.trim()}>{saving ? "Publicando…" : "Publicar alterações"}</Button>
    </form>
  </Modal>
}

/** Kitchen panel: loads the list only when opened, so busy screens do not fetch it on every update. */
export function MissingIngredients({ online, large = false }: { online: boolean; large?: boolean }) {
  const [open, setOpen] = useState(false)
  return <details className="mb-[18px] border-y border-rule bg-white px-3.5" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className={`${summaryClass} ${large ? "min-h-14 text-[1.12rem]" : ""}`}>Marcar ingredientes em falta</summary>
    {open && <div className="pb-3"><IngredientBoard online={online} /></div>}
  </details>
}

/**
 * Ingredients with Disponível / Esgotado. Cardápio passes menuVersion to allow editing; the kitchen
 * shows the same toggles without it. Esgotado blocks products that cannot go out without the ingredient.
 */
export default function IngredientBoard({ online, stockVersion, menuVersion }: { online: boolean; stockVersion?: number; menuVersion?: number }) {
  const [list, setList] = useState<IngredientEntry[] | null>(null)
  const [search, setSearch] = useState("")
  const [busy, setBusy] = useState<number | null>(null)
  const [failure, setFailure] = useState<{ id: number; message: string } | null>(null)
  const [editing, setEditing] = useState<IngredientEntry | null>(null)
  useEffect(() => {
    if (!online) return
    let live = true
    ingredientList().then(result => { if (live) setList(result) }).catch(() => undefined)
    return () => { live = false }
  }, [online, stockVersion, menuVersion])
  async function toggle(entry: IngredientEntry, available: boolean) {
    if (busy !== null || !online) return
    setBusy(entry.id); setFailure(null)
    try {
      setList(await changeIngredient({ action: "availability", id: entry.id, available }))
    } catch (reason) {
      setFailure({ id: entry.id, message: reason instanceof Error ? reason.message : "Não foi possível salvar." })
    } finally { setBusy(null) }
  }
  if (!list) return <p role="status">{online ? "Carregando ingredientes…" : "Aguarde a conexão."}</p>
  const out = list.filter(entry => !entry.available).length
  const results = list.filter(entry => normalize(entry.name).includes(normalize(search.trim())))
  const edit = menuVersion !== undefined
  return <section className="grid gap-3">
    <SearchField label="Buscar ingrediente" value={search} update={setSearch} />
    <span role="status" className="text-muted">{results.length} de {list.length} ingredientes · {out} em falta</span>
    <div>
      {results.map(entry => {
        const shown = busy === entry.id ? (entry.available ? "soldOut" : "active") : entry.available ? "active" : "soldOut"
        const details = <>{entry.name}
          <small className="block font-normal text-muted">{entry.unit} · Usado em {entry.products.length} {entry.products.length === 1 ? "produto" : "produtos"}{entry.tracked && " · Estoque"}</small>
        </>
        return <article key={entry.id} className={`grid ${edit ? "grid-cols-[minmax(0,1fr)_minmax(220px,280px)_auto]" : "grid-cols-[minmax(0,1fr)_minmax(220px,280px)]"} items-center gap-3 border-0 border-b border-solid border-rule px-4 py-3 [overflow-wrap:anywhere] max-[760px]:grid-cols-[minmax(0,1fr)_auto] max-[660px]:gap-2 max-[660px]:px-1`}>
          {edit ? <button type="button" tabIndex={-1} disabled={!online} onClick={() => setEditing(entry)} className={`${plainTap} font-semibold`}>{details}</button>
            : <div className="min-w-0 font-semibold">{details}</div>}
          <ChoiceGroup compact label={"Disponibilidade de " + entry.name} value={shown} options={availabilityChoices}
            disabled={!online || busy !== null} change={choice => void toggle(entry, choice === "active")}
            className="[&>span:first-child]:sr-only max-[760px]:col-span-full max-[760px]:row-start-2" />
          {edit && <Button type="button" disabled={!online} aria-label={"Editar " + entry.name} className="min-h-12 max-[760px]:col-start-2 max-[760px]:row-start-1"
            onClick={() => setEditing(entry)}>Editar</Button>}
          {failure?.id === entry.id && <p className="col-span-full m-0 text-danger" role="alert">{failure.message}</p>}
        </article>
      })}
      {!results.length && <p role="status">Nenhum ingrediente encontrado.</p>}
    </div>
    {editing && edit && <IngredientEditor entry={editing} menuVersion={menuVersion} online={online} close={() => setEditing(null)} saved={setList} />}
  </section>
}
