import { useState } from "react"
import { request } from "./api"
import { contains, type Area, type DeliveryPlan, validPolygon, type Point } from "./areas"
import { cents } from "./cash"
import { money } from "./ticketLabels"
import { LocalMap } from "./LocalMap"
import { areaColor } from "./mapView"

const reais = (n: number | null) => n === null ? "" : (n/100).toFixed(2).replace(".",",")

export default function AreaManager({ plan, online, newId }: {
  plan: DeliveryPlan; online: boolean; newId: () => string
}) {
  const [base, setBase] = useState(plan)
  const [area, setArea] = useState<Area>()
  const [vertex, setVertex] = useState(-1)
  const [undo, setUndo] = useState<Point[][]>([])
  const [fee, setFee] = useState(reais(plan.feeCents))
  const [minutes, setMinutes] = useState(String(plan.minutes))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const stale = base.version < plan.version
  const value = cents(fee)
  const duration = Number(minutes)
  const valid = (area && !fee || value !== null && value <= 999999)
    && (area && !minutes || Number.isInteger(duration) && duration > 0 && duration <= 1440)
  function open(next?: Area, snapshot = plan) {
    setVertex(-1)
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
      setMessage("Configuração salva para as próximas entregas.")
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
    <button className="primary" disabled={stale || busy || !valid || !online || !!area && (!area.name.trim() || !limits)}
      onClick={save}>{busy ? "Salvando…" : area ? "Salvar área" : "Salvar padrão"}</button>
    {area && <button className="caution" disabled={busy} onClick={() => open()}>Descartar edição</button>}
  </>
  return <section className="area-settings">
    <h2>Áreas de entrega</h2>
    {stale && <div className="alert">Outra tela alterou as áreas. <button onClick={() => open()}>Recarregar</button></div>}
    <div className={area ? "area-columns editing" : "area-columns"}>
      <div className="area-list">
        <div className="area-editor">
          <h2>{area ? "Limites da área" : "Padrão da loja"}</h2>
          {area && <>
            <label className="field-label">Nome da área<input value={area.name} maxLength={80} onChange={e => setArea({ ...area, name: e.target.value })} /></label>
            <label className="check-action"><input type="checkbox" checked={area.active} onChange={e => setArea({ ...area, active: e.target.checked })} />Disponível para entregas</label>
            <small>Deixe cada campo vazio para usar o padrão da loja.</small>
          </>}
          <div className="form-row">
            <label className="field-label">Taxa (R$)<input inputMode="decimal" value={fee} onChange={e => setFee(e.target.value)} placeholder={reais(base.feeCents)} /></label>
            <label className="field-label">Prazo (min)<input inputMode="numeric" value={minutes} onChange={e => setMinutes(e.target.value)} placeholder={String(base.minutes)} /></label>
          </div>
          {!valid && <p className="late">Taxa de 0 a 9.999,99 e prazo de 1 a 1440 minutos.</p>}
          {!area && actions}
        </div>
        {!area && <>
          <button disabled={busy || stale || base.areas.length >= 100} onClick={() => open({ id: newId(), name: "", points: [], active: true, feeCents: null, minutes: null }, base)}>+ Nova área</button>
          {base.areas.map((a,i) => <button className="area-choice" key={a.id} disabled={stale || busy} onClick={() => open(a,base)}>
            <span className="area-color" style={{background:areaColor(a,i)}} />
            <strong>{a.name} · {a.active ? "Editar" : "Desativada"}</strong>
            <span>{money((a.feeCents ?? base.feeCents)/100)} · {a.minutes ?? base.minutes} min</span>
          </button>)}
        </>}
      </div>
      <div className="area-map">
        <LocalMap key={area?.id ?? "all"} areas={areas} points={points} mode={area ? "draw" : "overview"} selected={vertex}
          tools={area ? <div className="map-edit">
            <p role="status" className={points.length >= 3 && !limits ? "late" : ""}>
              <b>{points.length}/100 pontos</b> · {vertex !== -1 ? "Toque no novo local do ponto " + (vertex+1) + "."
                : points.length < 3 ? "Marque pelo menos três pontos no mapa."
                : !limits ? "Revise cruzamentos e pontos repetidos."
                : points.length === 100 ? "Limite atingido." : "Toque para adicionar. Arraste para navegar."}
            </p>
            <select aria-label="Próximo toque no mapa" value={vertex} onChange={e => setVertex(Number(e.target.value))}>
              <option value={-1}>Adicionar ponto</option>
              {points.map((_,i) => <option value={i} key={i}>Mover ponto {i+1}</option>)}
            </select>
            <button disabled={!undo.length || busy} onClick={() => {
              setArea({...area,points:undo.at(-1)!})
              setUndo(undo.slice(0,-1))
              setVertex(-1)
            }}>Desfazer</button>
            {vertex !== -1 && <button className="caution" disabled={busy}
              onClick={() => changePoints(points.filter((_,i) => i !== vertex))}>Remover ponto {vertex+1}</button>}
          </div> : <small>{areas.some(a => a.active) ? "Toque em uma área para editar seus limites." : "Crie uma área para marcar seus limites no mapa."}</small>}
          mark={point => {
            if (!area) {
              const match = areas.findLast(a => a.active && contains(a.points,point))
              if (match && !stale && !busy) open(match,base)
            } else if (vertex !== -1) changePoints(points.map((p,i) => i === vertex ? point : p))
            else if (points.length < 100) changePoints([...points,point])
          }} />
      </div>
      {area && <div className="area-actions">{actions}</div>}
    </div>
  </section>
}
