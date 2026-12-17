import { useState } from "react"
import { request } from "./api"
import { type Area, type DeliveryPlan, validPolygon } from "./areas"
import { cents } from "./cash"
import { money } from "./ticketLabels"
import { LocalMap } from "./LocalMap"

const reais = (n: number | null) => n === null ? "" : (n/100).toFixed(2).replace(".",",")

export default function AreaManager({ plan, online, newId }: {
  plan: DeliveryPlan; online: boolean; newId: () => string
}) {
  const [base, setBase] = useState(plan)
  const [area, setArea] = useState<Area>()
  const [vertex, setVertex] = useState(-1)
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
    setArea(next)
    setBase(snapshot)
    setFee(reais(next ? next.feeCents : snapshot.feeCents))
    setMinutes(next ? String(next.minutes ?? "") : String(snapshot.minutes))
    setMessage("")
  }
  async function save() {
    if (!valid || busy || stale) return
    const updated = area ? { ...area, feeCents: value, minutes: minutes ? duration : null } : undefined
    const next = updated ? { ...base, areas: [...base.areas.filter(a => a.id !== updated.id), updated] }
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
  const areas = base.areas.filter(a => a.id !== area?.id)
  return <section className="area-settings">
    <h2>Áreas de entrega</h2>
    {stale && <div className="alert">Outra tela alterou as áreas. <button onClick={() => open()}>Recarregar</button></div>}
    <div className="area-columns">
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
          {area && <>
            <p role="status">{points.length} de 100 pontos. {points.length < 3 ? "Toque em pelo menos três pontos no mapa." : !limits ? "Revise os cruzamentos e pontos repetidos." : "Confira o contorno em vermelho."}</p>
            {!!points.length && <label className="field-label">Próximo toque no mapa
              <select value={vertex} onChange={e => setVertex(Number(e.target.value))}>
                <option value={-1}>Adicionar ponto</option>
                {points.map((p,i) => <option value={i} key={i}>Mover ponto {i+1} · {p.lat}, {p.lng}</option>)}
              </select>
            </label>}
            <div className="action-line">
              <button disabled={!points.length} onClick={() => { setArea({ ...area, points: points.slice(0,-1) }); setVertex(-1) }}>Desfazer ponto</button>
              <button onClick={() => open()}>Descartar edição</button>
            </div>
          </>}
          {message && <p role="status">{message}</p>}
          <button className="primary" disabled={stale || busy || !valid || !online || !!area && (!area.name.trim() || !limits)}
            onClick={save}>{busy ? "Salvando…" : area ? "Salvar área" : "Salvar padrão"}</button>
        </div>
        {!area && <>
          <button disabled={busy || stale || base.areas.length >= 100} onClick={() => open({ id: newId(), name: "", points: [], active: true, feeCents: null, minutes: null }, base)}>+ Nova área</button>
          {base.areas.map(a => <button key={a.id} disabled={stale || busy} onClick={() => open(a,base)}>
            <strong>{a.name} · {a.active ? "Editar" : "Desativada"}</strong>
            <span>{money((a.feeCents ?? base.feeCents)/100)} · {a.minutes ?? base.minutes} min</span>
          </button>)}
        </>}
      </div>
      <div>
        <LocalMap key={area?.id ?? "all"} areas={areas} points={points} focus={points[0]}
          mark={point => {
            if (area && vertex !== -1) {
              setArea({ ...area, points: points.map((p,i) => i === vertex ? point : p) })
              setVertex(-1)
            } else if (area && points.length < 100) setArea({ ...area, points: [...points,point] })
            else if (!area) setMessage("Escolha Nova área ou edite uma área da lista para marcar limites.")
          }} />
      </div>
    </div>
  </section>
}
