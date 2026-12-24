import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from "react"
import { api } from "./api.ts"
import { Loading, Nudge } from "./parts.tsx"
import { round, type MapProps, type Spot } from "./spot.ts"

const PinMap = lazy(() => import("./PinMap.tsx"))
const opening = <Loading>Abrindo o mapa…</Loading>
/** Google's map while the restaurant has it on and it answers. The local one in every other case. */
export default function MapPicker(props: MapProps) {
  const [google, setGoogle] = useState<boolean>()
  useEffect(() => {
    let live = true
    api<{ google: boolean }>("map", undefined, {}, 4_000).then(r => { if (live) setGoogle(r.google) }, () => { if (live) setGoogle(false) })
    return () => { live = false }
  }, [])
  if (google === undefined) return opening
  return google ? <GoogleMap {...props} failed={() => setGoogle(false)} /> : <Suspense fallback={opening}><PinMap {...props} /></Suspense>
}

/** Google's script stays inside the frame. Only positions cross, both ways. */
function GoogleMap({ point, start, pick, failed }: MapProps & { failed: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null), center = useRef<Spot>(undefined), [ready, setReady] = useState(false)
  const show = () => frame.current?.contentWindow?.postMessage({ primos: "show", point, start }, location.origin)
  const hear = useEffectEvent((event: MessageEvent) => {
    if (event.origin !== location.origin || !frame.current || event.source !== frame.current.contentWindow) return
    const { primos, lat, lng } = event.data ?? {}
    if (primos === "hello") show()
    else if (primos === "failed") failed()
    else if (Number.isFinite(lat) && Number.isFinite(lng)) { if (primos === "pick") pick(round({ lat, lng })); else if (primos === "center") { center.current = { lat, lng }; setReady(true) } }
  }), late = useEffectEvent(failed), refresh = useEffectEvent(show)
  useEffect(() => { const listen = (event: MessageEvent) => hear(event); addEventListener("message", listen); return () => removeEventListener("message", listen) }, [])
  useEffect(() => { if (ready) return; const timer = setTimeout(() => late(), 10_000); return () => clearTimeout(timer) }, [ready])
  useEffect(() => refresh(), [point?.lat, point?.lng, start?.lat, start?.lng])
  return <div className="map"><div aria-busy={!ready}><iframe ref={frame} src="/api/store/map/google" title="Mapa do Google. Toque onde fica a entrega." />{!ready && opening}</div>{ready && <Nudge point={point} center={() => center.current} pick={pick} />}</div>
}
