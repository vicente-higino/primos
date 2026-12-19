import { useEffect, useEffectEvent, useRef, useState } from "react"
import { setWorkerUrl, Map, Marker, LngLatBounds, ScaleControl, type MapMouseEvent } from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { validPoint, type Point } from "./areas"
import { mapStyle, type Coverage } from "./mapStyle"
import { Suggestions, type MapProps } from "./LocalMap"

import { areaColor } from "./mapView"
import Button from "@mui/material/Button"
import OutlinedInput from "@mui/material/OutlinedInput"
import { Field } from "./ui"
import { formRow, summaryClass } from "./styles"

const svgText = "pointer-events-none font-['Segoe_UI',Arial,sans-serif] text-[12px] [dominant-baseline:central] [text-anchor:middle]"
const iconButton = "p-0 text-[1.35rem]"
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url"

setWorkerUrl(workerUrl)
const origin = { lat: -22.81, lng: -43.323 }
const round = (n: number) => Math.round(n * 1e6) / 1e6

function frame(map: Map, points: Point[]) {
  if (points.length <= 1) map.jumpTo({ center: points[0] ?? origin, zoom: points.length ? 17 : 15 })
  else map.fitBounds(points.reduce((b,p) => b.extend(p), new LngLatBounds()), { padding: 38, duration: 0, maxZoom: 18 })
}

// Hit-test in screen pixels so the touch target stays 48 px across at every zoom.
function nearestVertex({ target, point }: MapMouseEvent, points: Point[]) {
  let nearest = -1
  let distance = 24
  points.forEach((p, i) => {
    const d = point.dist(target.project(p))
    if (d <= distance) {
      distance = d
      nearest = i
    }
  })
  return nearest
}

export default function VectorMap({ areas, points, mark, mode = "pin", selected, selectVertex, tools }: MapProps) {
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
  const markPoint = useEffectEvent(mark)
  const handlePointer = useEffectEvent((event: MapMouseEvent) => {
    const index = mode === "draw" && selectVertex ? nearestVertex(event, points) : -1
    // Allow small adjustments inside the selected dot's own touch target.
    const canSelect = index !== -1 && index !== selected
    if (event.type === "mousemove") {
      if (mode === "draw") event.target.getCanvas().style.cursor = canSelect ? "pointer" : ""
      return
    }
    if (canSelect) return selectVertex?.(index)
    mark({ lat: round(event.lngLat.lat), lng: round(event.lngLat.lng) })
  })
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
      m.on("click", event => handlePointer(event))
      m.on("mousemove", event => handlePointer(event))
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
      markPoint({ lat: round(p.lat), lng: round(p.lng) })
    })
    map.jumpTo({ center: [x,y], zoom: Math.max(16, map.getZoom()) })
    return () => { marker.remove() }
  }, [map, x, y])

  const position = { lat: Number(lat.replace(",",".")), lng: Number(lng.replace(",",".")) }
  const project = (p: Point) => map!.project(p)
  const path = (items: Point[]) => items.map(project).map(p => p.x + "," + p.y).join(" ")
  function vertexDot(i: number) {
    const { x, y } = project(points[i])
    const active = selected === i
    return <g key={i}>
      {active && <circle cx={x} cy={y} r={19} fill="white" stroke="#124578" strokeWidth={2} />}
      <circle cx={x} cy={y} r={active ? 16 : 13} fill={active ? "#124578" : "#a33116"} stroke="white" strokeWidth={2} />
      <text className={`${svgText} fill-white font-bold stroke-none`} x={x} y={y}>{i+1}</text>
    </g>
  }
  const query = street.trim()
  const pin = mode === "pin"
  return <div className="@container grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2.5">
    <div className="relative grid grid-cols-[minmax(0,1fr)_48px_48px] gap-1.5">
      {pin ? <Button type="button" className="p-0 text-base" onClick={() => map && frame(map, bounds())}>
        {point ? "Ver ponto" : "Jardim América"}</Button>
        : <OutlinedInput type="search" value={street} placeholder="Buscar rua"
          slotProps={{ input: { "aria-label": "Localizar rua no mapa" } }} onChange={e => setStreet(e.target.value)} />}
      <Button type="button" className={iconButton} aria-label="Reduzir" onClick={() => map?.zoomOut()}>−</Button>
      <Button type="button" className={iconButton} aria-label="Ampliar" onClick={() => map?.zoomIn()}>+</Button>
      {query.length >= 3 && <Suggestions key={query} query={query} close={() => setStreet("")}
        choose={row => { map?.jumpTo({ center: row.point, zoom: 16 }); setStreet("") }} />}
    </div>
    <div className="relative overflow-hidden rounded-lg bg-[#e7ece9] [&_.maplibregl-marker]:z-[1] [&_.maplibregl-marker:active]:cursor-grabbing [&_.maplibregl-marker_svg]:h-auto [&_.maplibregl-marker_svg]:w-auto" role="img" aria-label="Mapa local com áreas de entrega">
      <div ref={container} className={`block w-full cursor-crosshair touch-none select-none active:cursor-grabbing [&_.maplibregl-canvas]:cursor-crosshair ${pin
        ? "h-[clamp(230px,34dvh,350px)]" : "h-[clamp(360px,54dvh,620px)] max-[760px]:h-[clamp(270px,48dvh,440px)]"}`} />
      {map && <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
        {areas.map((area,i) => {
          const color = areaColor(area, i)
          const label = project(area.points[0])
          return <g key={area.id}>
            <polygon points={path(area.points)} stroke={color} strokeWidth={2.5} fill={color} fillOpacity={.12} />
            <text className={`${svgText} fill-[#47565a] font-medium stroke-[#ffffffed] stroke-[length:3.5px] [paint-order:stroke] [stroke-linejoin:round]`} x={label.x} y={label.y-12}>{area.name}</text>
          </g>
        })}
        {mode === "draw" && <>
          <polygon points={path(points)} fill="#e34d20" fillOpacity=".12" stroke="#b8321a" strokeWidth={3} />
          {points.map((_,i) => i === selected ? null : vertexDot(i))}
          {selected !== undefined && points[selected] && vertexDot(selected)}
        </>}
      </svg>}
      {notice && <p className="pointer-events-none absolute top-1.5 z-[2] mx-1.5 rounded bg-[#ffffffed] px-2.5 py-1.5 text-[.9rem]" role="status">{notice}</p>}
      <small className="absolute right-0 bottom-0 z-[2] bg-[#ffffffec] px-1.5 py-[3px] text-[11px] text-[#30454b]">© <a className="text-inherit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> · ODbL</small>
    </div>
    {tools}
    <div className="grid grid-cols-[minmax(98px,1fr)_repeat(4,48px)] gap-1.5 @max-[320px]:grid-cols-4">
      <Button type="button" className="p-0 text-[.95rem] @max-[320px]:col-span-full" onClick={() => map && frame(map,bounds())}>Enquadrar</Button>
      {([[-1,0,"←","Oeste"],[0,-1,"↑","Norte"],[0,1,"↓","Sul"],[1,0,"→","Leste"]] as const).map(([dx,dy,label,name]) =>
        <Button key={name} type="button" className={iconButton} aria-label={name} onClick={() => map?.panBy([dx*120,dy*120])}>{label}</Button>)}
    </div>
    <details className={`[&>button]:mt-2.5 [&>button]:mr-2 ${pin ? "open:pb-1.5" : ""}`}>
      <summary className={summaryClass}>Usar coordenadas</summary>
      <p>Centro {round(center.lat)}, {round(center.lng)} · Norte ↑</p>
      {mode !== "overview" && <Button type="button" onClick={() => mark(center)}>Marcar centro do mapa</Button>}
      <Button type="button" onClick={() => map && frame(map,[])}>Voltar a Jardim América</Button>
      <div className={`${formRow} mt-2.5`}>
        <Field label="Latitude" value={lat} onChange={e => setLat(e.target.value)} />
        <Field label="Longitude" value={lng} onChange={e => setLng(e.target.value)} />
      </div>
      <Button type="button" disabled={!lat.trim() || !lng.trim() || !validPoint(position)}
        onClick={() => { map?.jumpTo({ center: position }); if (mode !== "overview") mark(position) }}>
        {mode === "overview" ? "Localizar coordenadas" : "Marcar coordenadas"}</Button>
    </details>
  </div>
}
