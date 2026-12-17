import { useEffect, useState } from "react"
import { normalize } from "./search"
import { validPoint, type Area, type Point } from "./areas"
import "./Areas.css"

type MapData = {
  streets: [string, number, [number,number][]][]
  places: [string,number,number][]
}
const origin = { lat: -22.81, lng: -43.323 }
const round = (n: number) => Math.round(n * 1e6) / 1e6

export function LocalMap({ areas, points, mark, focus }: {
  areas: Area[]; points: Point[]; mark: (p: Point) => void; focus?: Point
}) {
  const [map, setMap] = useState<MapData | null>()
  const [center, setCenter] = useState(focus ?? origin)
  const [width, setWidth] = useState(.03)
  const [street, setStreet] = useState("")
  const [lat, setLat] = useState("")
  const [lng, setLng] = useState("")
  const [highlight, setHighlight] = useState("")
  useEffect(() => {
    const controller = new AbortController()
    void fetch("/jardim-america.json", { signal: controller.signal })
      .then(r => r.json()).then(setMap).catch(() => { if (!controller.signal.aborted) setMap(null) })
    return () => controller.abort()
  }, [])
  const height = width * .92
  const xy = ({lat,lng}: Point) => [250 + 500*(lng-center.lng)/width, 250 - 500*(lat-center.lat)/height]
  const shape = (vertices: Point[]) => vertices.map(p => xy(p).join(",")).join(" ")
  const roads = map?.streets ?? []
  const query = normalize(street)
  const suggestions = query.length < 2 ? [] : [...new Set(roads.map(([name]) => name).filter(n => normalize(n).includes(query)))].slice(0,5)
  const position = { lat: Number(lat.replace(",",".")), lng: Number(lng.replace(",",".")) }
  const labels: { x: number; y: number; text: string; angle: number; district: boolean; w: number; h: number }[] = []
  function label(text: string, x: number, y: number, angle: number, district = false) {
    const radians = angle * Math.PI / 180
    const half = text.length * (district ? 6.8 : 4.9)
    const w = Math.abs(Math.cos(radians))*half + 14, h = Math.abs(Math.sin(radians))*half + 16
    if (x < w || x+w > 500 || y < h || y+h > 500 || labels.some(l => l.text === text ||
        (Math.abs(l.x-x) < w+l.w && Math.abs(l.y-y) < h+l.h))) return
    labels.push({x,y,text,angle,district,w,h})
  }
  if (width >= .013) for (const [name,lat,lng] of map?.places ?? []) {
    const [x,y] = xy({ lat,lng })
    label(name,x,y,0,true)
  }
  function pan(x: number,y: number) {
    setCenter({ lat: center.lat + y*height*.3, lng: center.lng + x*width*.3 })
  }
  const outside = center.lat < -22.824 || center.lat > -22.796 || center.lng < -43.338 || center.lng > -43.308
  return <div className="local-map">
    <label className="field-label">Localizar rua no mapa
      <input value={street} onChange={e => setStreet(e.target.value)} placeholder="Jardim América e arredores" />
    </label>
    {suggestions.map(name => <button key={name} type="button" onClick={() => {
      const road = roads.filter(([n]) => n === name).flatMap(r => r[2])
      const [lat,lng] = road[Math.floor(road.length/2)]
      setCenter({ lat,lng }); setStreet(""); setHighlight(name); setWidth(.009)
    }}>{name}</button>)}
    {query.length >= 2 && !suggestions.length && <span>Rua não localizada. Confira o mapa ou as coordenadas.</span>}
    {highlight && <strong>{highlight} · marque a posição exata</strong>}
    {(!map || outside) && <p role="status">{map === undefined ? "Carregando mapa…" : "Sem ruas locais neste trecho. Use coordenadas ou selecione a área."}</p>}
    <svg viewBox="0 0 500 500" role="img" aria-label="Mapa local com áreas de entrega" onClick={e => {
      const rect = e.currentTarget.getBoundingClientRect()
      mark({ lat: round(center.lat + (.5-(e.clientY-rect.top)/rect.height)*height),
        lng: round(center.lng + ((e.clientX-rect.left)/rect.width-.5)*width) })
    }}>
      {roads.map(([name,major,path],i) => {
        const coords = path.map(([lat,lng]) => xy({lat,lng}))
        if (coords.every(([x,y]) => x < -100 || y < -100 || x > 600 || y > 600)) return null
        const [x,y] = coords[Math.floor(coords.length/2)]
        if ((major || width < .013 || name === highlight) && x > 56 && x < 444 && y > 25 && y < 475 &&
          labels.every(l => Math.abs(l.x-x) > 155 || Math.abs(l.y-y) > 70)) {
          const angle = Math.atan2(y-coords[0][1], x-coords[0][0])*180/Math.PI
          label(name,x,y,angle > 90 ? angle-180 : angle < -90 ? angle+180 : angle)
        }
        return <polyline key={i} points={coords.join(" ")} fill="none" stroke={highlight === name ? "#ffaf40" : major ? "#d4c39d" : "#fff"} strokeWidth={major ? 6 : 3} />
      })}
      {areas.filter(a => a.active).map(a => <polygon key={a.id} points={shape(a.points)} stroke="#156349" strokeWidth="2" fill="#289f7040" />)}
      {labels.map(({x,y,text,angle,district}) => <text className={district ? "district" : ""} key={x+","+y} transform={"translate("+x+" "+y+") rotate("+angle+")"}>{text}</text>)}
      <polygon points={shape(points)} fill="#b8321a24" stroke="#b8321a" strokeWidth="3" />
      {points.map((p,i) => {
        const [x,y] = xy(p)
        return <circle key={i} cx={x} cy={y} r={i === points.length-1 ? 10 : 6} stroke="white" strokeWidth="2" fill="#ae321d" />
      })}
    </svg>
    <small>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> · ODbL · Norte ↑</small>
    <div className="map-controls">
      <button type="button" aria-label="Ampliar" disabled={width < .001} onClick={() => setWidth(width/2)}>+</button>
      <button type="button" aria-label="Reduzir" disabled={width > .2} onClick={() => setWidth(width*2)}>−</button>
      {([[-1,0,"←","Oeste"],[0,1,"↑","Norte"],[0,-1,"↓","Sul"],[1,0,"→","Leste"]] as const).map(([x,y,label,name]) =>
        <button key={name} type="button" aria-label={name} onClick={() => pan(x,y)}>{label}</button>)}
    </div>
    <small>Centro {round(center.lat)}, {round(center.lng)} · largura ≈ {Math.round(width*102500)} m</small>
    <details>
      <summary>Usar coordenadas</summary>
      <div className="form-row">
        <label className="field-label">Latitude<input value={lat} onChange={e => setLat(e.target.value)} /></label>
        <label className="field-label">Longitude<input value={lng} onChange={e => setLng(e.target.value)} /></label>
      </div>
      <button type="button" disabled={!lat.trim() || !lng.trim() || !validPoint(position)}
        onClick={() => { setCenter(position); mark(position) }}>Marcar coordenadas</button>
    </details>
  </div>
}
