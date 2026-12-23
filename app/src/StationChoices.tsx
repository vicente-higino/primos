import type { Station } from "./domain"
import { FilterButton, FilterGroup } from "./ui"
import { useStations } from "./useStations"

/** The stations a dedicated kitchen screen shows: one or more, kept in kitchen order. */
export default function StationChoices({ value, change, disabled }: { value: Station[]; change: (value: Station[]) => void; disabled?: boolean }) {
  const { stations, stationName } = useStations()
  return <div className="grid gap-1.5">
    <span aria-hidden className="font-semibold">Estações desta tela</span>
    <FilterGroup label="Estações desta tela">
      {stations.map(id => <FilterButton key={id} type="button" className="min-h-12 flex-auto" disabled={disabled} pressed={value.includes(id)}
        onClick={() => change(stations.filter(s => s === id ? !value.includes(id) : value.includes(s)))}>{stationName(id)}</FilterButton>)}
    </FilterGroup>
  </div>
}
