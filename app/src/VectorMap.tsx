import { useEffect, useRef, useState } from "react"
import { setWorkerUrl, Map, Marker, LngLatBounds, ScaleControl } from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { validPoint, type Point } from "./areas"
import { mapStyle, type Coverage } from "./mapStyle"
import { Suggestions, type MapProps } from "./LocalMap"

import { areaColor } from "./mapView"
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url"

setWorkerUrl(workerUrl)
const origin = { lat: -22.81, lng: -43.323 }
const round = (n: number) => Math.round(n * 1e6) / 1e6

function frame(map: Map, points: Point[]) {
  if (points.length <= 1) map.jumpTo({ center: points[0] ?? origin, zoom: points.length ? 17 : 15 })
  else map.fitBounds(points.reduce((b,p) => b.extend(p), new LngLatBounds()), { padding: 38, duration: 0, maxZoom: 18 })
}

export default function VectorMap({ areas, points, mark, mode = "pin", selected, tools }: MapProps) {
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<Map>()
  const [notice, setNotice] = useState("Carregando mapa…")
  const [street, setStreet] = useState("")
  const [lat, setLat] = useState("")
  const [lng, setLng] = useState("")
  const [center, setCenter] = useState(origin)
  const [, redraw] = useState(0)
  const bounds = () => mode === "overview" ? areas.filter(a => a.active).flatMap(a => a.points) : points
  const [initial] = useState(bounds)
  const point = mode === "pin" ? points[0] : undefined
  const handler = useRef(mark)
  useEffect(() => { handler.current = mark }, [mark])
  useEffect(() => {
    const controller = new AbortController()
    let view: Map | undefined
    let observer: ResizeObserver | undefined
    async function start() {
      const info: Coverage | null = await fetch("/api/map/info", { signal: controller.signal })
        .then(r => r.ok ? r.json() : null).catch(() => null)
      if (controller.signal.aborted || !container.current) return
      const m = new Map({ container: container.current, style: mapStyle(info), center: origin, zoom: 15,
        minZoom: 9, maxZoom: 19, attributionControl: false, dragRotate: false, pitchWithRotate: false,
        maxPitch: 0, renderWorldCopies: false, doubleClickZoom: false, touchZoomRotate: true })
      view = m
      m.touchZoomRotate.disableRotation()
      m.addControl(new ScaleControl({ maxWidth: 80 }), "bottom-left")
      const status = () => {
        const { lat, lng } = m.getCenter()
        setCenter({ lat, lng })
        setNotice(!info || !new LngLatBounds(info.bounds).contains({ lat, lng })
          ? "Sem ruas locais neste trecho. Use coordenadas ou selecione a área." : "")
      }
      m.on("move", () => redraw(n => n+1))
      m.on("moveend", status)
      m.on("error", () => setNotice("Falha ao carregar o mapa local. Use as opções manuais."))
      m.on("click", ({ lngLat }) => handler.current({ lat: round(lngLat.lat), lng: round(lngLat.lng) }))
      observer = new ResizeObserver(() => { m.resize(); redraw(n => n+1) })
      observer.observe(container.current)
      frame(m, initial)
      status()
      setMap(m)
    }
    void start().catch(() => setNotice("Mapa indisponível neste dispositivo. Use as coordenadas ou a área."))
    return () => { controller.abort(); observer?.disconnect(); view?.remove() }
  }, [initial])
  const x = point?.lng, y = point?.lat
  useEffect(() => {
    if (!map || x === undefined || y === undefined) return
    const marker = new Marker({ color: "#bb341c", draggable: true }).setLngLat([x,y]).addTo(map)
    marker.on("dragend", () => {
      const p = marker.getLngLat()
      handler.current({ lat: round(p.lat), lng: round(p.lng) })
    })
    map.jumpTo({ center: [x,y], zoom: Math.max(16, map.getZoom()) })
    return () => { marker.remove() }
  }, [map, x, y])

  const position = { lat: Number(lat.replace(",",".")), lng: Number(lng.replace(",",".")) }
  const project = (p: Point) => map!.project(p)
  const path = (items: Point[]) => items.map(project).map(p => p.x + "," + p.y).join(" ")
  const query = street.trim()
  return <div className="local-map">
    <div className="map-toolbar">
      {mode === "pin" ? <button type="button" className="map-center" onClick={() => map && frame(map, bounds())}>
        {point ? "Ver ponto" : "Jardim América"}</button>
        : <input type="search" aria-label="Localizar rua no mapa" value={street} placeholder="Buscar rua"
          onChange={e => setStreet(e.target.value)} />}
      <button type="button" aria-label="Reduzir" onClick={() => map?.zoomOut()}>−</button>
      <button type="button" aria-label="Ampliar" onClick={() => map?.zoomIn()}>+</button>
      {query.length >= 3 && <Suggestions key={query} query={query} close={() => setStreet("")}
        choose={row => { map?.jumpTo({ center: row.point, zoom: 16 }); setStreet("") }} />}
    </div>
    <div className="map-frame" role="img" aria-label="Mapa local com áreas de entrega">
      <div ref={container} className="map-surface" />
      {map && <svg className="map-overlay" aria-hidden="true">
        {areas.map((area,i) => {
          const color = areaColor(area, i)
          const label = project(area.points[0])
          return <g key={area.id}>
            <polygon points={path(area.points)} stroke={color} strokeWidth={2.5} fill={color} fillOpacity={.12} />
            <text x={label.x} y={label.y-12}>{area.name}</text>
          </g>
        })}
        {mode === "draw" && <>
          <polygon points={path(points)} fill="#e34d20" fillOpacity=".12" stroke="#b8321a" strokeWidth={3} />
          {points.map((p,i) => {
            const { x,y } = project(p)
            return <g key={i}><circle cx={x} cy={y} r={selected === i ? 16 : 11} fill={selected === i ? "#124578" : "#a33116"}/>
              <text className="vertex" x={x} y={y}>{i+1}</text></g>
          })}
        </>}
      </svg>}
      {notice && <p className="map-status" role="status">{notice}</p>}
      <small>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> · ODbL</small>
    </div>
    {tools}
    <div className="map-controls">
      <button type="button" onClick={() => map && frame(map,bounds())}>Enquadrar</button>
      {([[-1,0,"←","Oeste"],[0,-1,"↑","Norte"],[0,1,"↓","Sul"],[1,0,"→","Leste"]] as const).map(([dx,dy,label,name]) =>
        <button key={name} type="button" aria-label={name} onClick={() => map?.panBy([dx*120,dy*120])}>{label}</button>)}
    </div>
    <details>
      <summary>Usar coordenadas</summary>
      <p>Centro {round(center.lat)}, {round(center.lng)} · Norte ↑</p>
      {mode !== "overview" && <button type="button" onClick={() => mark(center)}>Marcar centro do mapa</button>}
      <button type="button" onClick={() => map && frame(map,[])}>Voltar a Jardim América</button>
      <div className="form-row">
        <label className="field-label">Latitude<input value={lat} onChange={e => setLat(e.target.value)} /></label>
        <label className="field-label">Longitude<input value={lng} onChange={e => setLng(e.target.value)} /></label>
      </div>
      <button type="button" disabled={!lat.trim() || !lng.trim() || !validPoint(position)}
        onClick={() => { map?.jumpTo({ center: position }); if (mode !== "overview") mark(position) }}>
        {mode === "overview" ? "Localizar coordenadas" : "Marcar coordenadas"}</button>
    </details>
  </div>
}
