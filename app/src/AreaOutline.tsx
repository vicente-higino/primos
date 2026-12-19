import { useEffect, useRef, useState, type PointerEvent } from "react"
import type { Map } from "maplibre-gl"
import type { Point } from "./areas"
import type { MapProps } from "./LocalMap"

type Drag = { id: number; index: number; startX: number; startY: number; moved: boolean; original: Point[] }

export default function AreaOutline({ map, points, editor }: Pick<MapProps, "points" | "editor"> & { map: Map }) {
  const overlay = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<{ index: number; point: Point }>()
  const dots = points.map((p, i) => map.project(preview?.index === i ? preview.point : p))
  const active = preview?.index ?? editor?.selected
  const { clientWidth, clientHeight } = map.getContainer()

  // Only the numbered circles receive touches. Let pointer capture handle them
  // without a second browser gesture that can swallow the next button tap.
  useEffect(() => {
    const svg = overlay.current!
    const preventGesture = (event: TouchEvent) => event.preventDefault()
    svg.addEventListener("touchstart", preventGesture, { passive: false })
    return () => svg.removeEventListener("touchstart", preventGesture)
  }, [])

  function location(x: number, y: number) {
    const p = map.unproject([x, y])
    return { lat: Number(p.lat.toFixed(6)), lng: Number(p.lng.toFixed(6)) }
  }

  function start(event: PointerEvent<SVGSVGElement>) {
    if (!editor || !event.isPrimary || event.button !== 0 || drag.current) return
    const rect = event.currentTarget.getBoundingClientRect()
    // Transparent targets can overlap. Pick the closest center, independent of paint order.
    const distances = dots.map(p => Math.hypot(event.clientX - rect.left - p.x, event.clientY - rect.top - p.y))
    const index = distances.indexOf(Math.min(...distances))
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, index, startX: event.clientX, startY: event.clientY, moved: false, original: points }
  }

  function cancel() {
    drag.current = null
    setPreview(undefined)
  }

  function track(event: PointerEvent<SVGSVGElement>) {
    const action = drag.current
    if (!action || action.id !== event.pointerId) return
    if (!editor || points !== action.original) return cancel()
    const { index, startX, startY } = action
    const dx = event.clientX - startX, dy = event.clientY - startY
    if (Math.hypot(dx, dy) >= 5) action.moved = true
    const rect = event.currentTarget.getBoundingClientRect()
    const origin = map.project(points[index])
    // Preserve the initial grab offset so the point doesn't jump under a finger.
    const point = location(Math.max(0, Math.min(rect.width, origin.x + dx)),
      Math.max(0, Math.min(rect.height, origin.y + dy)))
    if (event.type === "pointermove") {
      if (action.moved) setPreview({ index, point })
      return
    }
    cancel()
    if (action.moved) editor.change(points.with(index, point))
    else if (editor.selected === index) editor.change(points.with(index, location(event.clientX - rect.left, event.clientY - rect.top)))
    else editor.select(index)
  }

  function dot(i: number) {
    const { x, y } = dots[i]
    const selected = i === active
    return <g key={i} transform={`translate(${x} ${y})`}>
      {selected && <circle r={19} fill="white" stroke="#124578" strokeWidth={2} />}
      <circle r={selected ? 16 : 13} fill={selected ? "#124578" : "#a33116"} stroke="white" strokeWidth={2} />
      <text className="fill-white text-[12px] font-bold [dominant-baseline:central] [text-anchor:middle]">{i+1}</text>
      <circle r={24} fill="transparent" className="pointer-events-auto cursor-grab touch-none active:cursor-grabbing" />
    </g>
  }

  return <>
    <svg ref={overlay} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full touch-none select-none"
      onPointerDown={start} onPointerMove={track} onPointerUp={track}
      onLostPointerCapture={cancel} onPointerCancel={cancel}>
      <polygon points={dots.map(p => p.x + "," + p.y).join(" ")} fill="#e34d20" fillOpacity=".12" stroke="#b8321a" strokeWidth={3} />
      {dots.map((_,i) => i === active ? null : dot(i))}
      {active !== undefined && dots[active] && dot(active)}
    </svg>
    {active === -1 && dots.length >= 2 && dots.length < 100 && dots.map((a, i) => {
      if (dots.length === 2 && i === 1) return null
      const next = (i+1) % dots.length
      const b = dots[next]
      const x = (a.x + b.x)/2, y = (a.y + b.y)/2
      if (x < 24 || y < 24 || x > clientWidth - 24 || y > clientHeight - 24) return null
      if (dots.some(p => Math.hypot(p.x-x, p.y-y) < 48)) return null
      return <button key={i} type="button" aria-label={`Inserir ponto entre ${i+1} e ${next+1}`}
        className="absolute grid size-12 -translate-1/2 cursor-pointer touch-manipulation place-items-center rounded-full"
        style={{ left: x, top: y }}
        onClick={() => editor?.change(points.toSpliced(i+1, 0, location(x,y)))}>
        <span className="grid size-6 place-items-center rounded-full border-2 border-solid border-accent bg-white text-lg leading-none font-bold text-accent">+</span>
      </button>
    })}
  </>
}
