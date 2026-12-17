import type { Area, Point } from "./areas"
import { areaColor, projection, type MapData, type View, type Size, type Pixel } from "./mapView"
const path = (points: Pixel[]) => points.map(({x,y}) => x.toFixed(1) + "," + y.toFixed(1)).join(" ")
const compact = (name: string) => name.replace(/^Rua /,"R. ").replace(/^Avenida /,"Av. ")
  .replace(/^Rodovia /,"Rod. ").replace(/^Estrada /,"Est. ").replace(" (Pista Lateral)", "")

// Clip the label baseline to the viewport, including roads that cross both edges.
function baseline(a: Pixel, b: Pixel, size: Size) {
  const dx = b.x-a.x, dy = b.y-a.y
  let start = 0, end = 1
  for (const [pos, delta, limit] of [[a.x, dx, size.width], [a.y, dy, size.height]]) {
    if (!delta) {
      if (pos < 0 || pos > limit) return
      continue
    }
    const t = -pos/delta, u = (limit-pos)/delta
    start = Math.max(start, Math.min(t,u))
    end = Math.min(end, Math.max(t,u))
  }
  if (end <= start) return
  const mid = (start+end)/2
  return { x:a.x + mid*dx, y:a.y + mid*dy, length:Math.hypot(dx,dy)*(end-start),
    angle: Math.atan2(dy,dx) * 180/Math.PI }
}

export function StreetMap({ map, view, size, highlight, areas, points, mode, selected }: {
  map?: MapData | null; view: View; size: Size; highlight: string
  areas: Area[]; points: Point[]; mode: "draw" | "overview" | "pin"; selected?: number
}) {
  const { project } = projection(view,size)
  const vertices = points.map(project)
  const shapes = areas.map((area,i) => ({area, color:areaColor(area,i), nodes:area.points.map(project)}))
    .filter(s => s.area.active)
  const boxes = vertices.map(p => mode === "pin" ? { x:p.x, y:p.y-20, w:18, h:22 } : { ...p, w:16, h:18 })
  boxes.push({x:54, y:size.height-12, w:54, h:12}, {x:size.width-70, y:size.height-12, w:70, h:12})
  const labels: {text:string; x:number; y:number; angle:number; kind:string; color?:string}[] = []
  const used = new Set<string>()
  function label(text:string, p:Pixel, angle:number, kind:string, color?:string) {
    if (used.has(text)) return
    const radians = angle * Math.PI/180
    const half = text.length * (kind === "district" ? 5.2 : 3.7)
    const w = Math.abs(Math.cos(radians))*half + 11, h = Math.abs(Math.sin(radians))*half + 13
    const { x,y } = p
    if (x < w || x+w > size.width || y < h || y+h > size.height ||
        boxes.some(b => Math.abs(x-b.x)<w+b.w && Math.abs(y-b.y)<h+b.h)) return
    boxes.push({x,y,w,h})
    used.add(text)
    labels.push({text,x,y,angle,kind,color})
  }
  for (const {area,nodes,color} of shapes) {
    // Put the name inside the widest visible interval of the middle scanline.
    const ys = nodes.map(n => n.y)
    const y = (Math.max(0,Math.min(...ys)) + Math.min(size.height,Math.max(...ys)))/2
    const cuts: number[] = []
    nodes.forEach((a,i) => {
      const b = nodes[(i+1)%nodes.length]
      if ((a.y > y) !== (b.y > y)) cuts.push(Math.max(0,Math.min(size.width,a.x+(y-a.y)*(b.x-a.x)/(b.y-a.y))))
    })
    cuts.sort((a,b) => a-b)
    let width = 0, x = 0
    for (let i=1; i<cuts.length; i+=2) if (cuts[i]-cuts[i-1] > width) {
      width = cuts[i]-cuts[i-1]
      x = cuts[i-1]+width/2
    }
    if (width > area.name.length*8+12) label(area.name,{x,y},0,"area-name",color)
  }
  const density = size.width / view.span
  const roads = ["","",""]
  const names = []
  for (const [name,major,coords] of map?.streets ?? []) {
    const nodes = coords.map(([lat,lng]) => project({lat,lng}))
    if (nodes.every(p => p.x < -10) || nodes.every(p => p.y < -10) ||
        nodes.every(p => p.x > size.width+10) || nodes.every(p => p.y > size.height+10)) continue
    const layer = name === highlight ? 2 : major ? 1 : 0
    roads[layer] += "M" + path(nodes)
    if (!layer && density < 23000) continue
    const text = compact(name)
    for (let i=1; i<nodes.length; i++) {
      const span = baseline(nodes[i-1],nodes[i],size)
      if (!span || span.length < (layer ? 18 : text.length*3.2)) continue
      const angle = span.angle > 90 ? span.angle-180 : span.angle < -90 ? span.angle+180 : span.angle
      names.push({...span,angle,text,layer})
    }
  }
  names.sort((a,b) => b.layer-a.layer || b.length-a.length)
  for (const n of names) if (n.layer === 2) label(n.text,n,n.angle,"matched")
  if (density < 45000) for (const [name,lat,lng] of map?.places ?? []) label(name,project({lat,lng}),0,"district")
  for (const n of names) label(n.text,n,n.angle,n.layer ? "avenue" : "street")
  const roadWidth = Math.max(2,Math.min(13, density/5500))
  const outline = path(vertices)
  return <>
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={roads[0]} stroke="#d4dcd9" strokeWidth={roadWidth+1.4} />
      <path d={roads[0]} stroke="#fff" strokeWidth={roadWidth} />
      <path d={roads[1]} stroke="#d8b878" strokeWidth={roadWidth+4} />
      <path d={roads[1]} stroke="#ffe5ad" strokeWidth={roadWidth+2} />
      <path d={roads[2]} stroke="#fff" strokeWidth={roadWidth+7} />
      <path d={roads[2]} stroke="#3283cb" strokeWidth={roadWidth+3} />
    </g>
    {shapes.map(({area,nodes,color}) => <polygon key={area.id} points={path(nodes)} stroke={color}
      fill={color} fillOpacity={mode === "draw" ? .07 : .14} strokeWidth={2.25} strokeLinejoin="round" />)}
    {mode === "draw" && <>
      <polygon points={outline} fill="#e34d20" fillOpacity=".10" />
      {vertices.length > 2 && <line x1={vertices[0].x} y1={vertices[0].y} x2={vertices.at(-1)!.x} y2={vertices.at(-1)!.y}
        stroke="#b8321a" strokeWidth="2.5" strokeDasharray="6 5" />}
      <polyline points={outline} fill="none" stroke="#fff" strokeWidth="5" />
      <polyline points={outline} fill="none" stroke="#b8321a" strokeWidth="2.8" />
    </>}
    {labels.map(({text,x,y,angle,kind,color}) => <text key={text} className={kind} style={{fill:color}}
      transform={"translate("+x+" "+y+") rotate("+angle+")"}>{text}</text>)}
    {vertices.map(({x,y},i) => <g key={i} transform={"translate("+x+" "+y+")"}>
      {mode === "pin" ? <>
        <path fill="#bb351d" stroke="white" strokeWidth="2" d="M0 0C-4 -7 -15 -16 -15 -25a15 15 0 1 1 30 0C15 -16 4 -7 0 0Z"/>
        <circle cy="-25" r="5" fill="white" />
      </> : selected !== i && vertices.some((v,j) => j !== i && Math.hypot(v.x-x,v.y-y) < 26)
        ? <circle r="5" fill="#b8321a" stroke="white" strokeWidth="2" /> : <>
        {selected === i && <circle r="17" fill="white" stroke="#165d99" strokeWidth="3" />}
        <circle r="12" stroke="white" strokeWidth="2" fill={selected === i ? "#165d99" : "#b8321a"} />
        <text className="vertex">{i+1}</text>
      </>}
    </g>)}
  </>
}
