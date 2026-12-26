import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import type { CatalogIngredient, Portion } from "./catalog"
import type { Station } from "./domain"
import { followSizes, namePortion, typeAmount, type DraftPart, type Lists } from "./flavours"
import { catalogList } from "./menuGroups"
import { units } from "./stock"
import { checkLabel } from "./styles"
import { PlainInput, PlainSelect } from "./ui"
import { useStations } from "./useStations"

/** One ingredient shared by every size, with the quantity of each. Untyped quantities follow the first typed one. */
export default function PartFields({ parts, names, start, catalog, label, change, remove }: {
  parts: DraftPart[]; names: string[]; start: Lists; catalog: CatalogIngredient[]; label: string
  change: (parts: DraftPart[]) => void; remove: () => void
}) {
  const { stations, stationName } = useStations()
  const part = parts[0]
  const edit = (fields: Partial<Portion>) => change(followSizes(parts.map(p => namePortion(catalog, p, fields)), start))
  return <div role="group" aria-label={part.name || label} className="grid gap-2 border-0 border-t border-solid border-rule py-2.5">
    <div className="grid grid-cols-[minmax(0,1fr)_100px_48px] gap-2">
      <PlainInput required label={label} placeholder="Ingrediente" value={part.name} input={{ maxLength: 100, list: catalogList }} onChange={e => edit({ name: e.target.value })} />
      <PlainSelect label={"Unidade · " + label} value={part.unit} onChange={e => edit({ unit: e.target.value as Portion["unit"] })}>
        {units.map(unit => <option key={unit}>{unit}</option>)}
      </PlainSelect>
      <Button type="button" color="error" className="w-12 min-w-12 p-0 text-[1.3rem]" aria-label={"Excluir " + (part.name || label)} onClick={remove}>×</Button>
    </div>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(88px,1fr))] gap-2">
      {parts.map((p, size) => <label key={size} className="grid gap-1 text-[.85rem]">{names[size] || "Quantidade"}
        <PlainInput required type="number" label={["Quantidade", part.name || label, names[size]].filter(Boolean).join(" · ")} value={p.amount || ""}
          input={{ inputMode: "decimal", step: "0.001", min: "0.001", max: "100000" }} onChange={e => change(typeAmount(parts, size, Number(e.target.value), start))} /></label>)}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <PlainSelect className="min-w-[150px] flex-1" label={"Estação · " + (part.name || label)} value={part.station} onChange={e => edit({ station: e.target.value as Station })}>
        {!stations.includes(part.station) && <option value={part.station} disabled>{stationName(part.station)} · Arquivada</option>}
        {stations.map(s => <option key={s} value={s}>{stationName(s)}</option>)}
      </PlainSelect>
      <label className={`${checkLabel} text-[.9rem]`}><Checkbox color="success" checked={!!part.removable} onChange={e => edit({ removable: e.target.checked || undefined })} />Permitir retirada</label>
    </div>
    {part.name.trim() && part.ingredientId === undefined && <small className="text-warning" role="status">Novo ingrediente: “{part.name.trim()}” em {part.unit} entra no cadastro ao publicar. Confira o nome se ele já existe.</small>}
  </div>
}
