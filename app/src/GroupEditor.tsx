import { useRef, useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { publishProduct } from "./api"
import type { Group, Menu, MenuItem } from "./catalog"
import { GroupFields, IngredientCatalog } from "./MenuComposition"
import { confirmLinked, editedDefault, groupLimits } from "./menuGroups"
import { priceKey, pricedAs } from "./channelPrices"
import { linkedRules } from "./groupRules"
import { checkLabel, modalHeading } from "./styles"
import { ChoiceGroup, Modal } from "./ui"

export type Use = { item: MenuItem; group: Group }
type Quantity = { min: number; max: number; extraPrice: number; defaultLabel?: string }

/**
 * Edits one option group outside the product editor. A linked group is published through the product whose prices
 * are being edited; its structure reaches every product in the link, as from the product editor.
 */
export default function GroupEditor({ uses, menu, online, close, hold }: { /** Called on every change. */ hold: () => void; uses: Use[]; menu: Menu; online: boolean; close: () => void }) {
  const [version] = useState(menu.version)
  const [source, setSource] = useState(uses[0].item.id)
  const [group, setGroup] = useState<Group>(uses[0].group)
  const [quantities, setQuantities] = useState(() => new Map<string, Quantity>())
  const form = useRef<HTMLFormElement>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const use = uses.find(u => u.item.id === source) ?? uses[0]
  const linked = uses.length > 1
  const stale = menu.version !== version
  function edit(fields: Partial<Group>) {
    hold()
    const options = fields.options
    if (options && quantities.size) {
      const drafts = new Map(quantities)
      for (const [id, draft] of drafts) {
        drafts.set(id, { ...draft, defaultLabel: editedDefault(draft.defaultLabel, group.options, options) })
      }
      setQuantities(drafts)
    }
    setGroup({ ...group, ...fields })
  }
  function settingsOf(id: string) {
    const next = uses.find(u => u.item.id === id)
    if (!next) return
    const drafts = new Map(quantities)
    const { min = 1, max = 1, extraPrice } = group
    const changed = extraPrice !== use.group.extraPrice || min !== (use.group.min ?? 1) || max !== (use.group.max ?? 1)
      || group.defaultLabel !== use.group.defaultLabel
    if (changed && extraPrice !== undefined) {
      if (!form.current?.reportValidity()) return
      drafts.set(source, { min, max, extraPrice, defaultLabel: group.defaultLabel })
    }
    const changingPrice = group.options.some(o => {
      const saved = use.group.options.find(m => m.id === o.id)
      return !!o.id && (!saved || priceKey(saved) !== priceKey(o))
    })
    if ((changingPrice || (changed && extraPrice === undefined))
      && !window.confirm("Descartar alterações de preços das opções, opção padrão ou limites sem repetição de " + use.item.name + "?")) return
    const rules = drafts.get(id) ?? linkedRules(group, next.group, true)
    hold()
    drafts.delete(id)
    setQuantities(drafts)
    setError("")
    setSource(id)
    setGroup({ ...group, ...rules, options: group.options.map(o => {
      const theirs = o.id ? next.group.options.find(m => m.id === o.id) : undefined
      return theirs ? pricedAs(o, theirs) : o
    }) })
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving || stale || !online) return
    const item = { ...use.item, groups: use.item.groups.map(g => g === use.group ? group : g) }
    const groupQuantities = [...quantities].map(([productId, fields]) => ({ productId, linkId: group.linkId, ...fields, defaultLabel: fields.defaultLabel ?? null }))
    if (!confirmLinked(item, menu.items, uses.filter(u => quantities.has(u.item.id)).map(u => u.item.name))) return
    setSaving(true)
    setError("")
    try {
      await publishProduct(version, { ...item, groupQuantities })
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível publicar.")
      setSaving(false)
    }
  }
  const edge = "px-[18px] py-2 max-[660px]:px-3 max-[660px]:py-1.5 [@media(max-height:400px)]:py-1"
  return <Modal variant="panel" aria-labelledby="group-editor-title" onCancel={event => {
    if (saving) event.preventDefault()
    else close()
  }} className="h-[min(920px,var(--visible-height,100dvh))] max-h-[min(96dvh,var(--visible-height,100dvh))] w-[min(680px,96vw)] overflow-hidden max-[660px]:max-h-[var(--visible-height,100dvh)] max-[660px]:w-full max-[660px]:rounded-none">
    <form ref={form} className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto]" onSubmit={save} onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
    }}>
      <div className={`${modalHeading} ${edge} border-0 border-b border-solid border-rule`}>
        <Typography variant="h2" id="group-editor-title" className="[overflow-wrap:anywhere] [@media(max-height:400px)]:text-[1.15rem]">
          Editar grupo<small className="block text-[.9rem] font-normal text-muted">{linked ? "Vinculado · " + uses.length + " produtos" : use.item.name}</small>
        </Typography>
        <Button className="text-[1.4rem] leading-none" type="button" aria-label="Fechar" disabled={saving} onClick={close}>×</Button>
      </div>
      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)] content-start gap-3 overflow-y-auto overscroll-contain px-[18px] py-3.5 scroll-p-3 max-[660px]:p-3">
        {linked && <div className="grid gap-2 bg-[#eef3f8] p-2.5">
          <ChoiceGroup label="Preços e quantidades de" value={source} change={settingsOf} maxButtons={6} disabled={saving}
            options={uses.map(u => [u.item.id, u.item.name, { detail: groupLimits(u === use || group.samePrices ? group : { ...u.group, ...quantities.get(u.item.id) }) }] as const)} />
          <label className={checkLabel}><Checkbox color="success" checked={!!group.samePrices} disabled={saving}
            onChange={e => edit({ samePrices: e.target.checked || undefined })} />Mesmos preços e quantidades em todos</label>
        </div>}
        <IngredientCatalog ingredients={menu.ingredients ?? []}>
          <GroupFields group={group} edit={edit} primary={use.item.station} lockHalves={quantities.size > 0} />
        </IngredientCatalog>
      </div>
      <div className={`${edge} max-h-[32dvh] overflow-auto border-0 border-t border-solid border-rule`}>
        {(error || stale || !online) && <p className="text-danger" role="alert">{!online ? "Servidor indisponível" : stale ? "O cardápio mudou. Feche e reabra o grupo." : error}</p>}
        <div className="flex justify-end">
          <Button type="submit" variant="contained" color="primary" className="max-[660px]:px-2.5" disabled={saving || stale || !online}>{saving ? "Publicando…" : "Publicar alterações"}</Button>
        </div>
      </div>
    </form>
  </Modal>
}
