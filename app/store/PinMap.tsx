import { useEffect, useEffectEvent, useRef, useState } from "react"
import { Map, Marker, NavigationControl, setWorkerUrl } from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url"
import { mapLocale, mapStyle, type Coverage } from "../src/mapStyle.ts"
import { home } from "../src/store/model.ts"
import { Nudge } from "./parts.tsx"
import { round, type MapProps, type Spot } from "./spot.ts"

setWorkerUrl(workerUrl)
/** The local streets with one pin. A tap moves it; the buttons nudge it for whoever cannot tap with precision. */
export default function PinMap({ point, start, pick }: MapProps) {
  const box = useRef<HTMLDivElement>(null), [map, setMap] = useState<Map>(), [failed, setFailed] = useState(false), choose = useEffectEvent(pick), [first] = useState(point ?? start)
  useEffect(() => {
    let view: Map | undefined, live = true
    void fetch("/api/map/info").then(r => r.ok ? r.json() as Promise<Coverage> : null, () => null).then(info => {
      if (!live || !box.current) return
      view = new Map({ container: box.current, locale: mapLocale, style: mapStyle(info), center: first ?? home, zoom: first ? 17 : 14, minZoom: 9, maxZoom: 19, attributionControl: false, dragRotate: false, maxPitch: 0, cooperativeGestures: false })
      view.addControl(new NavigationControl({ showCompass: false }), "top-right")
      view.on("click", e => choose(round(e.lngLat)))
      setMap(view)
    }).catch(() => setFailed(true))
    return () => { live = false; view?.remove() }
  }, [first])
  // A street chosen while the map is open brings it there. A point already marked stays in view.
  const show = useEffectEvent((view: Map, center: Spot) => { if (!point) view.jumpTo({ center, zoom: 17 }) }), startLat = start?.lat, startLng = start?.lng
  useEffect(() => { if (map && startLat !== undefined && startLng !== undefined) show(map, { lat: startLat, lng: startLng }) }, [map, startLat, startLng])
  const lat = point?.lat, lng = point?.lng
  useEffect(() => { if (!map || lat === undefined || lng === undefined) return; const marker = new Marker({ color: "#bb351d" }).setLngLat([lng, lat]).addTo(map); map.easeTo({ center: [lng, lat], zoom: Math.max(16, map.getZoom()), duration: 0 }); return () => { marker.remove() } }, [map, lat, lng])
  if (failed) return <p className="notice bad">O mapa não abriu neste aparelho. Fale com o restaurante para combinar a entrega.</p>
  return <div className="map"><div ref={box} role="application" aria-label="Mapa. Toque onde fica a entrega." /><Nudge point={point} center={() => map?.getCenter()} pick={pick} /><small>© OpenStreetMap</small></div>
}
