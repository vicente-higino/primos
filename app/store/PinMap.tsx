import { useEffect, useEffectEvent, useRef, useState } from "react"
import { Map, Marker, NavigationControl, setWorkerUrl } from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url"
import { mapLocale, mapStyle, type Coverage } from "../src/mapStyle.ts"

setWorkerUrl(workerUrl)
type Point = { lat: number; lng: number }
/** The restaurant's neighbourhood, where the map opens without an address. The local map covers the whole metropolitan region. */
const home = { lat: -22.81, lng: -43.323 }
const round = (n: number) => Math.round(n * 1e6) / 1e6
/** The local streets with one pin. A tap moves it; the buttons nudge it for whoever cannot tap with precision. */
export default function PinMap({ point, start, pick }: { point: Point | null; start?: Point; pick: (p: Point) => void }) {
  const box = useRef<HTMLDivElement>(null), [map, setMap] = useState<Map>(), [failed, setFailed] = useState(false), choose = useEffectEvent(pick), [first] = useState(point ?? start)
  useEffect(() => {
    let view: Map | undefined, live = true
    void fetch("/api/map/info").then(r => r.ok ? r.json() as Promise<Coverage> : null, () => null).then(info => {
      if (!live || !box.current) return
      view = new Map({ container: box.current, locale: mapLocale, style: mapStyle(info), center: first ?? home, zoom: first ? 17 : 14, minZoom: 9, maxZoom: 19, attributionControl: false, dragRotate: false, maxPitch: 0, cooperativeGestures: false })
      view.addControl(new NavigationControl({ showCompass: false }), "top-right")
      view.on("click", e => choose({ lat: round(e.lngLat.lat), lng: round(e.lngLat.lng) }))
      setMap(view)
    }).catch(() => setFailed(true))
    return () => { live = false; view?.remove() }
  }, [first])
  // A street chosen while the map is open brings it there. A point already marked stays in view.
  const show = useEffectEvent((view: Map, center: Point) => { if (!point) view.jumpTo({ center, zoom: 17 }) }), startLat = start?.lat, startLng = start?.lng
  useEffect(() => { if (map && startLat !== undefined && startLng !== undefined) show(map, { lat: startLat, lng: startLng }) }, [map, startLat, startLng])
  const lat = point?.lat, lng = point?.lng
  useEffect(() => { if (!map || lat === undefined || lng === undefined) return; const marker = new Marker({ color: "#bb351d" }).setLngLat([lng, lat]).addTo(map); map.easeTo({ center: [lng, lat], zoom: Math.max(16, map.getZoom()), duration: 0 }); return () => { marker.remove() } }, [map, lat, lng])
  const nudge = (dLat: number, dLng: number) => { const c = point ?? map?.getCenter(); if (c) pick({ lat: round(c.lat + dLat), lng: round(c.lng + dLng) }) }
  if (failed) return <p className="notice bad">O mapa não abriu neste aparelho. Fale com o restaurante para combinar a entrega.</p>
  return <div className="map"><div ref={box} role="application" aria-label="Mapa. Toque onde fica a entrega." /><div className="pills" role="group" aria-label="Ajustar o ponto">{!point && <button type="button" onClick={() => nudge(0, 0)}>Marcar o centro</button>}{point && ([["↑", "Norte", .0001, 0], ["↓", "Sul", -.0001, 0], ["←", "Oeste", 0, -.0001], ["→", "Leste", 0, .0001]] as const).map(([sign, name, a, b]) => <button key={name} type="button" aria-label={"Mover para " + name} onClick={() => nudge(a, b)}>{sign}</button>)}</div><small>© OpenStreetMap</small></div>
}
