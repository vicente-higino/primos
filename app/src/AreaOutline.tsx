import { useEffect, useRef, useState, type PointerEvent } from "react"
import type { Map } from "maplibre-gl"
import type { Point } from "./areas"
import type { MapProps } from "./LocalMap"

type Pixel = { x: number; y: number }
type Tap = Pixel & { time: number; pointerType: string; index: number; points: Point[] }
type Drag = {
  id: number; index: number; origin: Pixel; insert: boolean
  startX: number; startY: number; moved: boolean; original: Point[]
}

export default function AreaOutline({ map, points, editor }: Pick<MapProps, "points" | "editor"> & { map: Map }) {
  const overlay = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const lastTap = useRef<Tap | null>(null)
  const [preview, setPreview] = useState<{ index: number; points: Point[] }>()
  const dots = (preview?.points ?? points).map(p => map.project(p))
  const active = preview?.index ?? editor?.selected
  const { clientWidth, clientHeight } = map.getContainer()

  // Capture on the stable overlay because the + disappears during a drag.
  // Suppress the browser gesture that can swallow the next button tap.
  useEffect(() => {
    const layer = overlay.current!
    const preventGesture = (event: TouchEvent) => event.preventDefault()
    layer.addEventListener("touchstart", preventGesture, { passive: false })
    return () => layer.removeEventListener("touchstart", preventGesture)
  }, [])

  function location(x: number, y: number) {
    const p = map.unproject([x, y])
    return { lat: Number(p.lat.toFixed(6)), lng: Number(p.lng.toFixed(6)) }
  }

  function start(event: PointerEvent, index: number, origin: Pixel, insert: boolean) {
    if (!editor || !event.isPrimary || event.button !== 0 || drag.current) return
    overlay.current!.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, index, origin, insert,
      startX: event.clientX, startY: event.clientY, moved: false, original: points }
  }

  function startDot(event: PointerEvent<HTMLButtonElement>) {
    const rect = overlay.current!.getBoundingClientRect()
    // Transparent targets can overlap. Pick the closest center, independent of paint order.
    const distances = dots.map(p => Math.hypot(event.clientX - rect.left - p.x, event.clientY - rect.top - p.y))
    const index = distances.indexOf(Math.min(...distances))
    start(event, index, dots[index], false)
  }

  function cancel() {
    if (drag.current) lastTap.current = null
    if (drag.current?.insert && drag.current.moved) editor?.previewInsert(undefined)
    drag.current = null
    setPreview(undefined)
  }

  function track(event: PointerEvent<HTMLDivElement>) {
    const action = drag.current
    if (!action || action.id !== event.pointerId) return
    if (!editor || points !== action.original) return cancel()
    const { index, startX, startY, origin, insert } = action
    const dx = event.clientX - startX, dy = event.clientY - startY
    if (!action.moved && Math.hypot(dx, dy) >= 5) {
      action.moved = true
      if (insert) editor.previewInsert(index)
    }
    const rect = event.currentTarget.getBoundingClientRect()
    if (action.moved) {
      // Preserve the grab offset. Each preview starts from the unchanged outline.
      const point = location(Math.max(0, Math.min(rect.width, origin.x + dx)),
        Math.max(0, Math.min(rect.height, origin.y + dy)))
      const next = insert ? points.toSpliced(index, 0, point) : points.with(index, point)
      if (event.type === "pointermove") return setPreview({ index, points: next })
      cancel()
      editor.change(next)
      return
    }
    if (event.type !== "pointerup") return
    const previous = lastTap.current
    cancel()
    if (insert) return editor.change(points.toSpliced(index, 0, location(origin.x, origin.y)))

    // Pointer capture and the touch gesture handler make native dblclick unreliable.
    // Require two close taps on the same unchanged dot so a small move stays possible.
    const x = event.clientX - rect.left, y = event.clientY - rect.top
    const tolerance = event.pointerType === "touch" ? 10 : 5
    if (editor.selected === index && previous?.index === index && previous.points === points
      && previous.pointerType === event.pointerType && event.timeStamp - previous.time <= 400
      && Math.hypot(x - previous.x, y - previous.y) <= tolerance) {
      return editor.change(points.toSpliced(index, 1))
    }
    if (editor.selected === index && Math.hypot(x - origin.x, y - origin.y) > tolerance) {
      return editor.change(points.with(index, location(x, y)))
    }
    lastTap.current = { index, points, x, y, time: event.timeStamp, pointerType: event.pointerType }
    editor.select(index)
  }

  function dot(i: number) {
    const { x, y } = dots[i]
    const selected = i === active
    return <g key={i} transform={`translate(${x} ${y})`}>
      {selected && <circle r={19} fill="white" stroke="#124578" strokeWidth={2} />}
      <circle r={selected ? 16 : 13} fill={selected ? "#124578" : "#a33116"} stroke="white" strokeWidth={2} />
      <text className="fill-white text-[12px] font-bold [dominant-baseline:central] [text-anchor:middle]">{i+1}</text>
    </g>
  }

  return <div ref={overlay} className="pointer-events-none absolute inset-0 touch-none select-none"
    onPointerMove={track} onPointerUp={track} onLostPointerCapture={cancel} onPointerCancel={cancel}>
    <svg aria-hidden="true" className="h-full w-full">
      <polygon points={dots.map(p => p.x + "," + p.y).join(" ")} fill="#e34d20" fillOpacity=".12" stroke="#b8321a" strokeWidth={3} />
      {dots.map((_,i) => i === active ? null : dot(i))}
      {active !== undefined && dots[active] && dot(active)}
    </svg>
    {editor && !preview && dots.map(({ x, y }, i) => {
      if (x < 0 || y < 0 || x > clientWidth || y > clientHeight) return null
      return <button key={i} type="button" aria-label={`Ponto ${i+1}`} aria-pressed={editor.selected === i}
        className="pointer-events-auto absolute size-12 -translate-1/2 cursor-grab touch-none rounded-full bg-transparent active:cursor-grabbing"
        style={{ left: x, top: y }} onPointerDown={startDot}
        onClick={event => {
          if (event.detail === 0) editor.select(editor.selected === i ? -1 : i)
        }} />
    })}
    {active === -1 && dots.length >= 2 && dots.length < 100 && dots.map((a, i) => {
      if (dots.length === 2 && i === 1) return null
      const next = (i+1) % dots.length
      const b = dots[next]
      const x = (a.x + b.x)/2, y = (a.y + b.y)/2
      if (x < 24 || y < 24 || x > clientWidth - 24 || y > clientHeight - 24) return null
      if (dots.some(p => Math.hypot(p.x-x, p.y-y) < 48)) return null
      return <button key={i} type="button" aria-label={`Inserir ponto entre ${i+1} e ${next+1}`}
        className="pointer-events-auto absolute grid size-12 -translate-1/2 cursor-grab touch-none place-items-center rounded-full active:cursor-grabbing"
        style={{ left: x, top: y }}
        onPointerDown={event => start(event, i+1, { x, y }, true)}
        onClick={event => {
          // Pointer taps commit on release. Keep keyboard and assistive activation.
          if (event.detail === 0) editor?.change(points.toSpliced(i+1, 0, location(x,y)))
        }}>
        <span className="grid size-6 place-items-center rounded-full border-2 border-solid border-accent bg-white text-lg leading-none font-bold text-accent">+</span>
      </button>
    })}
  </div>
}
