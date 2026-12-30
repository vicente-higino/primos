import { lazy, Suspense, useEffect, useRef, useState } from "react"
import { findAddress } from "./api"
import type { AddressMatch } from "./addresses"
import type { Area, Point } from "./areas"
import Button from "@mui/material/Button"
import ScreenGuard from "./ScreenGuard"
import { Loading } from "./ui"

const VectorMap = lazy(() => import("./VectorMap"))
export type MapProps = {
  areas: Area[]; points: Point[]; mark: (p: Point) => void
  mode?: "draw" | "overview" | "pin"; tools?: React.ReactNode
  /** Zoom, pan and coordinate controls. Off shows a short preview with a fixed pin. */
  controls?: boolean
  /** Overview only: numbered delivery pins; late ones are red. */
  stops?: { id: string; point: Point; label: string; late: boolean; pick: () => void }[]
  editor?: {
    selected: number; select: (index: number) => void; change: (points: Point[]) => void
    previewInsert: (index: number | undefined) => void
  }
}

export function LocalMap(props: MapProps) {
  return <ScreenGuard><Suspense fallback={<Loading>Carregando mapa…</Loading>}><VectorMap {...props} /></Suspense></ScreenGuard>
}

const option = "block w-full rounded-none border-0 border-b border-solid border-rule px-3.5 py-2.5 text-left text-base font-normal"

export function Suggestions({ query, number, choose, close, compact = false }: {
  query: string; number?: string; choose: (match: AddressMatch) => void; close: () => void
  /** Shorter list for the order form, where the keyboard may cover the screen. */
  compact?: boolean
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
  // The list opens below its field, which may sit just above the action bar or the keyboard.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { if (results !== undefined) list.current?.scrollIntoView({ block: "nearest" }) }, [results])
  return <div ref={list} className={`absolute top-[calc(100%+4px)] z-[5] w-full scroll-my-3 overflow-auto rounded-md border border-solid border-rule bg-white shadow-[0_6px_18px_#1a38271c] ${compact ? "max-h-[min(var(--visible-height,100dvh)*.36,300px)] overscroll-contain" : "max-h-[44dvh]"} [&_span]:block [&_span]:font-normal [&_span]:text-muted`}>
    {results?.map(row => <Button variant="text" className={option} type="button" key={row.id+":"+(row.label??"")} onClick={() => choose(row)}>
      <b>{row.street}{row.number && ", " + row.number}</b>
      <span>{[row.district, row.city].filter(Boolean).join(" · ") || "Bairro não identificado"}</span>
      {row.label && <span>Entrada · {row.label}</span>}
      {row.source==="estimate" && <span>Posição estimada</span>}
      {row.source==="order" && <span>Posição de pedido anterior</span>}
    </Button>)}
    {results === undefined ? <Loading row>Buscando ruas…</Loading> : !results?.length && <p className="w-full border-0 border-b border-solid border-rule px-3.5 py-2.5" role="status">{results === null
      ? "Busca local indisponível. Informe manualmente." : "Rua não encontrada. Informe manualmente ou marque o mapa."}</p>}
    <Button variant="text" className={`${option} text-ok`} type="button" onClick={close}>Fechar busca</Button>
  </div>
}
