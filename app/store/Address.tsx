import { lazy, Suspense, useEffect, useState } from "react"
import type { Place } from "../src/store/model.ts"
import { api, ApiError } from "./api.ts"
import { Entry, Loading } from "./parts.tsx"
import { money } from "./store.ts"

const PinMap = lazy(() => import("./PinMap.tsx"))
type Match = { street: string; district: string; city: string; number: string; point: { lat: number; lng: number }; exact: boolean }
export type Cover = { name: string; feeCents: number; minimumCents: number } | { problem: string }
export const emptyPlace: Place = { street: "", number: "", district: "", city: "", complement: "", cep: "", reference: "", instructions: "", point: null }

/** Where to deliver. Streets come from the restaurant's own map; the position decides the fee, so an uncertain one is confirmed. */
export default function Address({ place, change, wrong }: { place: Place; change: (next: Partial<Place>) => void; wrong: (field: keyof Place) => string | undefined }) {
  const [rows, setRows] = useState<Match[] | null>([]), [asking, setAsking] = useState(false), [exact, setExact] = useState(!!place.point), [map, setMap] = useState(false), [note, setNote] = useState(""), [cover, setCover] = useState<Cover>(), [chosen, setChosen] = useState(!!place.district && !!place.street)
  const { street, number, district, city } = place
  useEffect(() => {
    if (!asking || street.trim().length < 3) { setRows([]); return }
    let live = true
    const timer = setTimeout(() => { api<{ available: boolean; rows: Match[] }>("streets", { action: "search", query: street.trim() }).then(r => { if (live) setRows(r.available ? r.rows : null) }, () => { if (live) setRows(null) }) }, 250)
    return () => { live = false; clearTimeout(timer) }
  }, [asking, street])
  const locate = async (at: { lat: number; lng: number }, fill: boolean) => {
    try {
      const { rows: [near], cover: found } = await api<{ rows: Match[]; cover: Cover }>("streets", { action: "point", point: at })
      setCover(found); setExact(true); setNote("")
      change({ point: at, ...(fill && near ? { street: near.street, district: near.district, city: near.city, ...(near.number ? { number: near.number } : {}) } : {}) })
      if (fill && near) setChosen(true)
    } catch (error) { setNote((error as ApiError).message) }
  }
  // The number settles the position. An estimate is shown on the map to be confirmed.
  const settle = async () => {
    if (!chosen || !number.trim() || (place.point && exact)) return
    try {
      const { rows: [hit], cover: found } = await api<{ rows: Match[]; cover?: Cover }>("streets", { action: "number", street, district, city, number: number.trim() })
      if (hit?.exact) { change({ point: hit.point }); setCover(found); setExact(true); setNote(""); setMap(false) } else { if (hit) change({ point: null }); setStart(hit?.point); setExact(false); setMap(true); setNote("Não temos a posição exata deste número. Toque no mapa onde fica a entrega.") }
    } catch (error) { setNote((error as ApiError).message) }
  }
  const [start, setStart] = useState<{ lat: number; lng: number }>()
  const here = () => navigator.geolocation.getCurrentPosition(p => void locate({ lat: p.coords.latitude, lng: p.coords.longitude }, true).then(() => setMap(true)), () => setNote("Não conseguimos sua localização. Digite o endereço."), { enableHighAccuracy: true, timeout: 10_000 })
  const field = (key: keyof Omit<Place, "point">, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Entry label={label} error={wrong(key)} value={place[key]} onChange={e => change({ [key]: e.target.value })} {...props} />
  return <div className="address">
    {"geolocation" in navigator && isSecureContext && <button type="button" className="button" onClick={here}>Usar minha localização</button>}
    <div className="suggest">{field("street", "Rua", { autoComplete: "address-line1", maxLength: 120, onChange: e => { change({ street: e.target.value, point: null }); setAsking(true); setChosen(false); setExact(false); setCover(undefined) } })}
      {asking && (rows === null || rows.length > 0) && <ul>{rows?.map((r, i) => <li key={i}><button type="button" onClick={() => { change({ street: r.street, district: r.district, city: r.city, point: null }); setStart(r.point); setAsking(false); setChosen(true); setExact(false) }}><b>{r.street}</b><span>{[r.district, r.city].filter(Boolean).join(" · ")}</span></button></li>)}{rows === null && <li><p>Busca indisponível. Preencha o endereço e marque o ponto no mapa.</p></li>}</ul>}</div>
    <div className="pair">{field("number", "Número", { maxLength: 12, inputMode: "text", autoComplete: "off", placeholder: "ou S/N", onChange: e => { change({ number: e.target.value, point: null }); setExact(false); setCover(undefined) }, onBlur: () => void settle() })}{field("complement", "Complemento", { maxLength: 60, autoComplete: "address-line2", placeholder: "apto, bloco, casa" })}</div>
    <div className="pair">{field("district", "Bairro", { maxLength: 80, autoComplete: "address-level3" })}{field("city", "Cidade", { maxLength: 80, autoComplete: "address-level2" })}</div>
    <div className="pair">{field("cep", "CEP (opcional)", { inputMode: "numeric", autoComplete: "postal-code", maxLength: 9, onChange: e => { const d = e.target.value.replace(/\D/g, "").slice(0, 8); change({ cep: d.length > 5 ? d.slice(0, 5) + "-" + d.slice(5) : d }) } })}{field("reference", "Ponto de referência", { maxLength: 80 })}</div>
    {field("instructions", "Instruções para a entrega", { maxLength: 80, placeholder: "interfone, portaria" })}
    {note && <p role="status" className="notice warn">{note}</p>}
    {(map || !!wrong("point")) && <Suspense fallback={<Loading>Abrindo o mapa…</Loading>}><PinMap point={place.point} start={start} pick={p => void locate(p, false)} /></Suspense>}
    {!map && <button type="button" className="plain" onClick={() => setMap(true)}>{place.point ? "Conferir no mapa" : "Marcar no mapa"}</button>}
    {wrong("point") && <p role="alert" className="bad">{wrong("point")}</p>}
    {cover && (("problem" in cover) ? <p className="notice bad" role="alert">{cover.problem}</p> : <p className="notice ok" role="status">Entregamos aí{cover.name && ` · ${cover.name}`} · {cover.feeCents ? "taxa " + money(cover.feeCents) : "sem taxa"}{cover.minimumCents > 0 && ` · mínimo ${money(cover.minimumCents)}`}</p>)}
  </div>
}
