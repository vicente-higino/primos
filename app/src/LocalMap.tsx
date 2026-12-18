import { lazy, Suspense, useEffect, useState } from "react"
import { findAddress } from "./api"
import type { AddressMatch } from "./addresses"
import type { Area, Point } from "./areas"
import "./Areas.css"

const VectorMap = lazy(() => import("./VectorMap"))
export type MapProps = {
  areas: Area[]; points: Point[]; mark: (p: Point) => void
  mode?: "draw" | "overview" | "pin"; selected?: number; tools?: React.ReactNode
}

export function LocalMap(props: MapProps) {
  return <Suspense fallback={<p role="status">Carregando mapa…</p>}><VectorMap {...props} /></Suspense>
}

export function Suggestions({ query, number, choose, close }: {
  query: string; number?: string; choose: (match: AddressMatch) => void; close: () => void
}) {
  const [results, setResults] = useState<AddressMatch[] | null>()
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const rows = await findAddress({ action: "search", query, number }, controller.signal)
        if (!controller.signal.aborted) setResults(rows)
      } catch { if (!controller.signal.aborted) setResults(null) }
    }, 220)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, number])
  return <div className="map-results">
    {results?.map(row => <button type="button" key={row.id+":"+(row.label??"")} onClick={() => choose(row)}>
      <b>{row.street}{row.number && ", " + row.number}</b>
      <span>{[row.district, row.city].filter(Boolean).join(" · ") || "Bairro não identificado"}</span>
      {row.label && <span>Entrada · {row.label}</span>}
      {row.source==="estimate" && <span>Posição estimada</span>}
    </button>)}
    {!results?.length && <p role="status">{results === undefined ? "Buscando…" : results === null
      ? "Busca local indisponível. Informe manualmente." : "Rua não encontrada. Informe manualmente ou marque o mapa."}</p>}
    <button type="button" onClick={close}>Fechar busca</button>
  </div>
}
