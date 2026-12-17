import { useEffect, useRef, useState, type PointerEvent } from "react"
import { normalize } from "./search"
import { validPoint, type Area, type Point } from "./areas"
import { clampSpan, frame, home, projection, type MapData, type Pixel, type View } from "./mapView"
import { StreetMap } from "./StreetMap"
import "./Areas.css"

const round = (n: number) => Math.round(n * 1e6) / 1e6
const distance = (a: Pixel, b: Pixel) => Math.hypot(a.x-b.x, a.y-b.y)

export function LocalMap({ areas, points, mark, mode = "pin", selected, tools }: {
  areas: Area[]; points: Point[]; mark: (p: Point) => void
  mode?: "draw" | "overview" | "pin"; selected?: number; tools?: React.ReactNode
}) {
  const [map, setMap] = useState<MapData | null>()
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({width:0,height:0})
  const bounds = () => points.length || mode !== "overview" ? points : areas.filter(a => a.active).flatMap(a => a.points)
  const [initial] = useState(bounds)
  const [current, setCurrent] = useState<View>()
  const view = current ?? (size.width ? frame(initial,size) : home)
  const { center, span } = view
  const { location } = projection(view,size)
  const [street, setStreet] = useState("")
  const [lat, setLat] = useState("")
  const [lng, setLng] = useState("")
  const [highlight, setHighlight] = useState("")
  const pointers = useRef(new Map<number,Pixel>())
  const dragged = useRef(false)
  useEffect(() => {
    const element = svg.current!
    const observer = new ResizeObserver(([entry]) => {
      const {width,height} = entry.contentRect
      if (width && height) setSize({width,height})
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    void fetch("/jardim-america.json", { signal: controller.signal })
      .then(r => r.json()).then(setMap).catch(() => { if (!controller.signal.aborted) setMap(null) })
    return () => controller.abort()
  }, [])
  const roads = map?.streets ?? []
  const query = normalize(street.trim())
  const suggestions = query.length < 2 ? [] : [...new Set(roads.map(([name]) => name).filter(n => normalize(n).includes(query)))].slice(0,5)
  const position = { lat: Number(lat.replace(",",".")), lng: Number(lng.replace(",",".")) }
  const outside = map && (center.lat < map.bounds[0] || center.lat > map.bounds[2] || center.lng < map.bounds[1] || center.lng > map.bounds[3])
  const meters = span * 102500 / (size.width || 1)
  const scale = [1,2,5,10,20,50,100,200,500,1000,2000,5000,10000].filter(m => m/meters <= 90).at(-1) ?? 1
  function pan(x: number,y: number) {
    setCurrent({ center: location({ x: size.width*(.5+x*.3), y:size.height*(.5+y*.3) }), span })
  }
  function pixel(e: PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    return { x:e.clientX-rect.left, y:e.clientY-rect.top }
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const previous = pointers.current.get(e.pointerId)
    if (!previous) return
    const next = pixel(e)
    if (!dragged.current && distance(previous,next) < 6) return
    dragged.current = true
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1]
    pointers.current.set(e.pointerId,next)
    // Keep the point under the stationary finger fixed when pinching.
    setCurrent(last => {
      const from = last ?? view
      const anchor = other ?? previous
      const target = other ?? next
      const point = projection(from,size).location(anchor)
      const zoom = other ? clampSpan(from.span * Math.max(8,distance(previous,other))/Math.max(8,distance(next,other))) : from.span
      const center = projection({center:point, span:zoom},size).location({x:size.width-target.x,y:size.height-target.y})
      return validPoint(center) ? { center, span:zoom } : from
    })
  }
  function reset(next: View) {
    setCurrent(next)
    setStreet("")
    setHighlight("")
  }
  return <div className="local-map">
    <div className="map-toolbar">
      <input type="search" aria-label="Localizar rua no mapa" value={street} onChange={e => setStreet(e.target.value)}
        placeholder="Buscar rua" onKeyDown={e => { if (e.key === "Escape" && street) { e.preventDefault(); setStreet("") } }} />
      <button type="button" aria-label="Reduzir" disabled={span === clampSpan(span*1.6)} onClick={() => setCurrent({center,span:clampSpan(span*1.6)})}>−</button>
      <button type="button" aria-label="Ampliar" disabled={span === clampSpan(span/1.6)} onClick={() => setCurrent({center,span:clampSpan(span/1.6)})}>+</button>
      {query.length >= 2 && map && <div className="map-results">
        {suggestions.map(name => <button key={name} type="button" onClick={() => {
          const road = roads.filter(([n]) => n === name).flatMap(r => r[2])
          const [lat,lng] = road[Math.floor(road.length/2)]
          setCurrent({center:{lat,lng},span:.009}); setStreet(""); setHighlight(name)
        }}>{name}</button>)}
        {!suggestions.length && <p>Rua não localizada no mapa local.</p>}
        <button type="button" onClick={() => setStreet("")}>Fechar busca</button>
      </div>}
    </div>
    {highlight && <button className="street-match" type="button" onClick={() => setHighlight("")}>{highlight} · Limpar destaque</button>}
    <div className="map-frame">
      <svg ref={svg} role="img" aria-label="Mapa local com áreas de entrega"
        onPointerDown={e => {
          if (e.button !== 0 || pointers.current.size >= 2) return
          e.currentTarget.setPointerCapture(e.pointerId)
          dragged.current = pointers.current.size > 0
          pointers.current.set(e.pointerId,pixel(e))
        }} onPointerMove={move}
        onLostPointerCapture={e => pointers.current.delete(e.pointerId)}
        onPointerCancel={e => pointers.current.delete(e.pointerId)}
        onPointerUp={e => {
          const start = pointers.current.get(e.pointerId)
          pointers.current.delete(e.pointerId)
          if (!start || dragged.current || distance(start,pixel(e)) >= 6) return
          const p = location(pixel(e))
          if (validPoint(p)) mark({lat:round(p.lat),lng:round(p.lng)})
        }}>
        {size.width > 0 && <StreetMap {...{map, view, size, areas, points, highlight, mode, selected}} />}
      </svg>
      {(!map || outside) && <p className="map-status" role="status">{map === undefined ? "Carregando mapa…" : "Sem ruas locais neste trecho. Use coordenadas ou selecione a área."}</p>}
      <span className="map-scale"><span style={{width:scale/meters}} />{scale >= 1000 ? scale/1000+" km" : scale+" m"}</span>
      <small>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> · ODbL</small>
    </div>
    {tools}
    <div className="map-controls">
      <button type="button" onClick={() => reset(frame(bounds(),size))}>Enquadrar</button>
      {([[-1,0,"←","Oeste"],[0,-1,"↑","Norte"],[0,1,"↓","Sul"],[1,0,"→","Leste"]] as const).map(([x,y,label,name]) =>
        <button key={name} type="button" aria-label={name} onClick={() => pan(x,y)}>{label}</button>)}
    </div>
    <details>
      <summary>Usar coordenadas</summary>
      <p>Centro {round(center.lat)}, {round(center.lng)} · Norte ↑</p>
      <button type="button" onClick={() => reset(home)}>Voltar a Jardim América</button>
      <div className="form-row">
        <label className="field-label">Latitude<input value={lat} onChange={e => setLat(e.target.value)} /></label>
        <label className="field-label">Longitude<input value={lng} onChange={e => setLng(e.target.value)} /></label>
      </div>
      <button type="button" disabled={!lat.trim() || !lng.trim() || !validPoint(position)}
        onClick={() => { setCurrent({center:position,span}); if (mode !== "overview") mark(position) }}>
        {mode === "overview" ? "Localizar coordenadas" : "Marcar coordenadas"}</button>
    </details>
  </div>
}
