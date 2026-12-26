import Button from "@mui/material/Button"
import type { CatalogIngredient, Portion } from "./catalog"
import { normalize } from "./search"
import { editorSummary } from "./styles"
import type { Station } from "./domain"
import { PlainInput } from "./ui"

const listId = "packaging-catalog"

/** Boxes and wrappers one unit of the product takes when it leaves the restaurant. Always whole units. */
export default function PackagingEditor({ packaging, ingredients, station, update }: {
  packaging: Portion[]; ingredients: CatalogIngredient[]; station: Station; update: (packaging: Portion[]) => void
}) {
  const units = ingredients.filter(i => i.unit === "un")
  const change = (index: number, fields: Partial<Portion>) => update(packaging.map((p, i) => {
    if (i !== index) return p
    const next = { ...p, ...fields }
    return { ...next, ingredientId: units.find(u => normalize(u.name) === normalize(next.name))?.id }
  }))
  return <details className="my-2">
    <summary className={editorSummary}>Embalagem para levar e entrega · {packaging.length}</summary>
    <datalist id={listId}>{units.map(i => <option key={i.id} value={i.name} />)}</datalist>
    {packaging.map((p, i) => <div key={i} className="grid grid-cols-[minmax(0,1fr)_100px_48px] items-center gap-2 border-0 border-t border-solid border-rule py-2 max-[660px]:grid-cols-[minmax(0,1fr)_76px_48px]">
      <PlainInput required label={`Embalagem ${i + 1}`} placeholder="Ex.: Caixa de pizza 45 cm" value={p.name} input={{ maxLength: 100, list: listId }} onChange={e => change(i, { name: e.target.value })} />
      <PlainInput required label={`Unidades da embalagem ${i + 1}`} type="number" value={p.amount || ""} input={{ inputMode: "numeric", step: "1", min: "1", max: "100" }}
        onChange={e => change(i, { amount: Number(e.target.value) })} />
      <Button type="button" color="error" className="w-12 min-w-12 p-0 text-[1.3rem]" aria-label={`Excluir embalagem ${i + 1}`} onClick={() => update(packaging.filter((_, index) => index !== i))}>×</Button>
      {p.name.trim() && p.ingredientId === undefined && <small className="col-span-full text-warning" role="status">Nova embalagem: “{p.name.trim()}” entra no cadastro ao publicar. Confira o nome se ela já existe.</small>}
    </div>)}
    <Button type="button" onClick={() => update([...packaging, { name: "", amount: 1, unit: "un", station }])}>+ Embalagem</Button>
  </details>
}
