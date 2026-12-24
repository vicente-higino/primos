import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { publishProduct } from "./api"
import type { Menu, MenuItem } from "./catalog"
import { ExtrasFields, IngredientCatalog } from "./MenuComposition"
import { confirmLinked, ownExtras } from "./menuGroups"
import { checkLabel, modalHeading } from "./styles"
import { ChoiceGroup, Modal } from "./ui"

type Fields = Pick<MenuItem, "extras" | "limit" | "halfExtras" | "extrasSamePrices">

/**
 * Edits a product's add-ons outside the product editor. Linked add-ons are published through the product whose prices
 * and quantities are shown; names, ingredients, stations, limit and half pricing reach every product in the link.
 */
export default function ExtrasEditor({ products, menu, online, close, hold }: { /** Called on every change. */ hold: () => void; products: MenuItem[]; menu: Menu; online: boolean; close: () => void }) {
  const [version] = useState(menu.version)
  const [source, setSource] = useState(products[0].id)
  const first = products[0]
  const [fields, setFields] = useState<Fields>({ extras: first.extras, limit: first.limit, halfExtras: first.halfExtras })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const item = products.find(p => p.id === source) ?? first
  const linked = products.length > 1
  const stale = menu.version !== version
  const patch = (change: Partial<MenuItem>) => { setFields({ ...fields, ...change }); hold() }
  // Prices and quantities belong to each product: switching loads that product's and keeps the list being edited.
  function valuesOf(id: string) {
    const next = products.find(p => p.id === id)
    if (!next) return
    hold()
    setSource(id)
    setFields({ ...fields, extras: ownExtras(fields.extras, next) })
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving || stale || !online) return
    const product = { ...item, ...fields }
    if (!confirmLinked(product, menu.items)) return
    setSaving(true)
    setError("")
    try {
      await publishProduct(version, product)
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível publicar.")
      setSaving(false)
    }
  }
  const edge = "px-[18px] py-2 max-[660px]:px-3 max-[660px]:py-1.5 [@media(max-height:400px)]:py-1"
  return <Modal variant="panel" aria-labelledby="extras-editor-title" onCancel={event => {
    if (saving) event.preventDefault()
    else close()
  }} className="h-[min(920px,var(--visible-height,100dvh))] max-h-[min(96dvh,var(--visible-height,100dvh))] w-[min(680px,96vw)] overflow-hidden max-[660px]:max-h-[var(--visible-height,100dvh)] max-[660px]:w-full max-[660px]:rounded-none">
    <form className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto]" onSubmit={save} onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
    }}>
      <div className={`${modalHeading} ${edge} border-0 border-b border-solid border-rule`}>
        <Typography variant="h2" id="extras-editor-title" className="[overflow-wrap:anywhere] [@media(max-height:400px)]:text-[1.15rem]">
          Editar adicionais<small className="block text-[.9rem] font-normal text-muted">{linked ? "Vinculado · " + products.map(p => p.name).join(", ") : item.name}</small>
        </Typography>
        <Button className="text-[1.4rem] leading-none" type="button" aria-label="Fechar" disabled={saving} onClick={close}>×</Button>
      </div>
      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)] content-start gap-3 overflow-y-auto overscroll-contain px-[18px] py-3.5 scroll-p-3 max-[660px]:p-3">
        {linked && <div className="grid gap-2 bg-[#eef3f8] p-2.5">
          <ChoiceGroup label="Preços e quantidades de" value={source} change={valuesOf} maxButtons={6} disabled={saving}
            options={products.map(p => [p.id, p.name] as const)} />
          <label className={checkLabel}><Checkbox color="success" checked={!!fields.extrasSamePrices} disabled={saving}
            onChange={e => patch({ extrasSamePrices: e.target.checked || undefined })} />Mesmos preços e quantidades em todos</label>
        </div>}
        <IngredientCatalog ingredients={menu.ingredients ?? []}>
          <ExtrasFields item={{ ...item, ...fields }} patch={patch} />
        </IngredientCatalog>
      </div>
      <div className={`${edge} max-h-[32dvh] overflow-auto border-0 border-t border-solid border-rule`}>
        {(error || stale || !online) && <p className="text-danger" role="alert">{!online ? "Servidor indisponível" : stale ? "O cardápio mudou. Feche e reabra os adicionais." : error}</p>}
        <div className="flex justify-end">
          <Button type="submit" variant="contained" color="primary" className="max-[660px]:px-2.5" disabled={saving || stale || !online}>{saving ? "Publicando…" : "Publicar alterações"}</Button>
        </div>
      </div>
    </form>
  </Modal>
}
