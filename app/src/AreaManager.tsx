import { useEffect, useState } from "react"
import { request } from "./api"
import { contains, type Area, type DeliveryPlan, validPolygon, type Point } from "./areas"
import { cents } from "./cash"
import { money } from "./ticketLabels"
import { LocalMap } from "./LocalMap"
import { areaColor } from "./mapView"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { ChoiceGroup, Field, PlainSelect } from "./ui"
import { Notice } from "./Shell"
import { checkLabel } from "./styles"
import MeasuredHint from "./MeasuredHint"
import { useMeasuredTimes } from "./measuredTimes"

type OnlineLookup = { configured: boolean; enabled: boolean }

/** Switch for the optional Google house-number lookup. Every change is audited on the server. */
function GoogleLookup({ online }: { online: boolean }) {
  const [state, setState] = useState<OnlineLookup>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    request<OnlineLookup>("/api/addresses/online", { signal: controller.signal }).then(setState, () => {})
    return () => controller.abort()
  }, [online])
  async function change(value: "on" | "off") {
    setBusy(true)
    setMessage("")
    try {
      const next = await request<OnlineLookup>("/api/addresses/online", { method: "POST", body: JSON.stringify({ enabled: value === "on" }) })
      setState(next)
      setMessage(next.enabled ? "Busca online ligada." : "Busca online desligada.")
    } catch (e) { setMessage(e instanceof Error ? e.message : "Erro ao salvar.") }
    finally { setBusy(false) }
  }
  if (!state) return null
  return <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3 border-0 border-t-2 border-solid border-current bg-white p-[18px] max-[760px]:order-2 max-[760px]:p-3.5 [&_small]:text-[.91rem] [&_small]:text-muted">
    <Typography variant="h2" className="text-[1.16rem]">Números pelo Google Maps</Typography>
    <ChoiceGroup label="Busca online (demonstração)" value={state.enabled ? "on" : "off"} disabled={busy || !online || !state.configured}
      options={[["on", "Ligada", { tone: "ok" }], ["off", "Desligada"]] as const} change={change}
      hint={state.configured ? undefined : "Sem chave do Google no servidor."} />
    {message && <p role="status">{message}</p>}
  </div>
}

const reais = (n: number | null) => n === null ? "" : (n/100).toFixed(2).replace(".",",")

export default function AreaManager({ plan, online, newId }: {
  plan: DeliveryPlan; online: boolean; newId: () => string
}) {
  const [base, setBase] = useState(plan)
  const [area, setArea] = useState<Area>()
  const [vertex, setVertex] = useState(-1)
  const [inserting, setInserting] = useState<number>()
  const [undo, setUndo] = useState<Point[][]>([])
  const [fee, setFee] = useState(reais(plan.feeCents))
  const [minutes, setMinutes] = useState(String(plan.minutes))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const times = useMeasuredTimes(online && !!area)
  const stale = base.version < plan.version
  const value = cents(fee)
  const duration = Number(minutes)
  const valid = (area && !fee || value !== null && value <= 999999)
    && (area && !minutes || Number.isInteger(duration) && duration > 0 && duration <= 1440)
  function open(next?: Area, snapshot = plan) {
    setVertex(-1)
    setInserting(undefined)
    setUndo([])
    setArea(next)
    setBase(snapshot)
    setFee(reais(next ? next.feeCents : snapshot.feeCents))
    setMinutes(next ? String(next.minutes ?? "") : String(snapshot.minutes))
    setMessage("")
  }
  async function save() {
    if (!valid || busy || stale) return
    const updated = area ? { ...area, feeCents: value, minutes: minutes ? duration : null } : undefined
    const next = updated ? { ...base, areas: base.areas.some(a => a.id === updated.id)
      ? base.areas.map(a => a.id === updated.id ? updated : a) : [...base.areas,updated] }
      : { ...base, feeCents: value!, minutes: duration }
    setBusy(true)
    try {
      await request("/api/areas", { method: "POST", body: JSON.stringify(next) })
      open(undefined, { ...next, version: next.version + 1 })
      setMessage("Configuração salva.")
    } catch (e) { setMessage(e instanceof Error ? e.message : "Erro ao salvar.") }
    finally { setBusy(false) }
  }
  const points = area?.points ?? []
  const limits = validPolygon(points)
  const areas = base.areas.map(a => a.id === area?.id ? {...a,active:false} : a)
  function changePoints(next: Point[]) {
    if (!area || busy) return
    setUndo([...undo.slice(-99),points])
    setArea({...area,points:next})
    setVertex(-1)
  }
  const actions = <>
    {message && <p role="status">{message}</p>}
    <Button variant="contained" color="primary" disabled={stale || busy || inserting !== undefined || !valid || !online || !!area && (!area.name.trim() || !limits)}
      onClick={save}>{busy ? "Salvando…" : area ? "Salvar área" : "Salvar padrão"}</Button>
    {area && <Button color="error" disabled={busy} onClick={() => open()}>Descartar edição</Button>}
  </>
  return <section className="mx-auto grid max-w-[1250px] grid-cols-[minmax(0,1fr)] content-start gap-4">
    <Typography variant="h2">Áreas de entrega</Typography>
    {stale && <Notice severity="warning" action={<Button onClick={() => open()}>Recarregar</Button>}>Outra tela alterou as áreas.</Notice>}
    <div className={`grid grid-cols-[minmax(300px,31%)_minmax(0,1fr)] gap-[22px] [&>*]:min-w-0 max-[760px]:grid-cols-[minmax(0,1fr)] ${area ? "min-[761px]:grid-rows-[auto_1fr] min-[761px]:gap-y-3" : ""}`}>
      <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3 max-[760px]:contents">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3 border-0 border-t-2 border-solid border-current bg-white p-[18px] max-[760px]:p-3.5 [&_small]:text-[.91rem] [&_small]:text-muted">
          <Typography variant="h2" className="text-[1.16rem]">{area ? "Limites da área" : "Padrão da loja"}</Typography>
          {area && <>
            <Field label="Nome da área" value={area.name} input={{ maxLength: 80 }} onChange={e => setArea({ ...area, name: e.target.value })} />
            <label className={checkLabel}><Checkbox color="success" checked={area.active} onChange={e => setArea({ ...area, active: e.target.checked })} />Disponível para entregas</label>
          </>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Taxa (R$)" value={fee} input={{ inputMode: "decimal" }} onChange={e => setFee(e.target.value)} placeholder={reais(base.feeCents)} />
            <Field label="Trajeto (min)" value={minutes} input={{ inputMode: "numeric" }} onChange={e => setMinutes(e.target.value)} placeholder={String(base.minutes)} />
            {area && <MeasuredHint className="col-span-2" figure={times?.areas.find(row => row.id === area.id)} current={minutes ? duration : base.minutes}
              disabled={busy} apply={next => setMinutes(String(next))} />}
          </div>
          {!valid && <p className="text-danger">Taxa de 0 a 9.999,99 e trajeto de 1 a 1440 minutos.</p>}
          {!area && actions}
        </div>
        {!area && <>
          <GoogleLookup online={online} />
          <Button disabled={busy || stale || base.areas.length >= 100} onClick={() => open({ id: newId(), name: "", points: [], active: true, feeCents: null, minutes: null }, base)}>+ Nova área</Button>
          {base.areas.map((a,i) => <Button key={a.id} disabled={stale || busy} onClick={() => open(a,base)}
            className="grid grid-cols-[12px_1fr] items-center justify-start gap-x-3 gap-y-1 py-3 text-left [overflow-wrap:anywhere] max-[760px]:order-1">
            <span className="size-3 rounded-[3px]" style={{background:areaColor(a,i)}} />
            <strong>{a.name} · {a.active ? "Editar" : "Desativada"}</strong>
            <span className="col-start-2 font-normal text-muted">{money((a.feeCents ?? base.feeCents)/100)} · {a.minutes ?? base.minutes} min</span>
          </Button>)}
        </>}
      </div>
      <div className={area ? "min-[761px]:[grid-area:1/2/3/3]" : ""}>
        <LocalMap key={area?.id ?? "all"} areas={areas} points={points} mode={area ? "draw" : "overview"}
          editor={area && !busy ? { selected: vertex, select: setVertex, change: changePoints, previewInsert: setInserting } : undefined}
          tools={area ? <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2.5 @max-[320px]:[&_button]:px-2">
            <div className="col-span-full flex items-center justify-between gap-2">
              <p role="status" className="text-[.95rem]">
                {inserting !== undefined ? <><b className="text-info">Novo ponto {inserting+1}</b> · Solte para inserir.</>
                  : vertex !== -1 ? <><b className="text-info">Ponto {vertex+1}</b> · Toque no novo local ou dê dois toques no ponto para removê-lo.</> : <>
                  <b>{points.length}/100 pontos</b> · {points.length < 3 ? "Marque pelo menos três pontos no mapa."
                    : !limits ? <span className="text-danger">Revise cruzamentos e pontos repetidos.</span>
                    : points.length === 100 ? "Limite atingido. Toque ou arraste um ponto para movê-lo."
                    : "Toque ou arraste um ponto para movê-lo. Arraste o + ou toque na linha para inserir."}
                </>}
              </p>
              {vertex !== -1 && <Button className="shrink-0" disabled={busy} onClick={() => setVertex(-1)}>Cancelar</Button>}
            </div>
            <PlainSelect label="Próximo toque no mapa" value={vertex} disabled={busy || inserting !== undefined} onChange={e => setVertex(Number(e.target.value))}>
              <option value={-1}>Adicionar ponto</option>
              {points.map((_,i) => <option value={i} key={i}>Mover ponto {i+1}</option>)}
            </PlainSelect>
            <Button disabled={!undo.length || busy || inserting !== undefined} onClick={() => {
              setArea({...area,points:undo.at(-1)!})
              setUndo(undo.slice(0,-1))
              setVertex(-1)
            }}>Desfazer</Button>
            {vertex !== -1 && <Button color="error" className="col-span-full" disabled={busy}
              onClick={() => changePoints(points.filter((_,i) => i !== vertex))}>Remover ponto {vertex+1}</Button>}
          </div> : undefined}
          mark={point => {
            if (!area) {
              const match = areas.findLast(a => a.active && contains(a.points,point))
              if (match && !stale && !busy) open(match,base)
            } else if (vertex !== -1) changePoints(points.map((p,i) => i === vertex ? point : p))
            else if (points.length < 100) changePoints([...points,point])
          }} />
      </div>
      {area && <div className="grid content-start gap-3.5">{actions}</div>}
    </div>
  </section>
}
