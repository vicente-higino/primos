import { useEffect, useRef, useState } from "react"
import { findAddress, request } from "./api"
import { addressText, numberKey, savedDraft, type AddressDraft, type AddressMatch, type Street } from "./addresses"
import { locate, type DeliveryPlan, type Point } from "./areas"
import type { DeliveryInput } from "./delivery"
import { LocalMap, Suggestions } from "./LocalMap"

const approximate = "Local aproximado. Confira a rua, o número e o ponto."
const mapped = "Número encontrado no mapa. Confira antes de confirmar."

function description(row: AddressMatch) {
  if (row.source === "staff") return "Entrada confirmada pela equipe · " + row.label
  if (row.source === "estimate") return "Posição estimada pela faixa de números. Confira a entrada."
  if (row.source === "ambiguous") return "Há mais de um ponto para este número. Marque a entrada."
  if (row.source === "entrance") return "Entrada mapeada. Confira o ponto."
  return row.number ? mapped : approximate
}

function Entrance({ match, number, point, previous, saved }: {
  match: Street; number: string; point: Point; previous?: string; saved: (label:string) => void
}) {
  const [label,setLabel] = useState(previous ?? "Principal")
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState("")
  async function remember() {
    setBusy(true)
    try {
      await request("/api/addresses", { method:"POST", body:JSON.stringify({ action:"save", match, number, point, label }) })
      saved(label.trim())
    } catch { setError("Não foi possível salvar a entrada. Confira a conexão.") }
    finally { setBusy(false) }
  }
  return <details className="entrance-save">
    <summary>Salvar ou corrigir entrada</summary>
    <label className="field-label">Nome da entrada<input maxLength={60} disabled={busy} value={label} onChange={e=>setLabel(e.target.value)} /></label>
    <p>O mesmo nome atualiza o ponto para pedidos futuros. Use outro nome para um segundo portão.</p>
    <button type="button" disabled={!label.trim() || busy} onClick={remember}>Salvar entrada para a equipe</button>
    {error && <p role="alert">{error}</p>}
  </details>
}

function formatted(draft: AddressDraft) {
  return draft.match ? addressText(draft.match, draft.number, draft.extra)
    : [draft.text, draft.number.trim(), draft.extra.trim()].filter(Boolean).join(", ")
}

export function AddressEditor({ value, update, plan }: {
  value: DeliveryInput; update: (d: DeliveryInput) => void; plan: DeliveryPlan
}) {
  const [searching, setSearching] = useState(false)
  const [adjust, setAdjust] = useState(false)
  const draft = value.draft ?? savedDraft(value.address, value.point)
  const { text, number, extra, match, pending, review } = draft
  const point = value.point
  const typed = text.match(/^(.+?),\s*(\d+[\w-]*|s\/n|sem número)\s*(?:,\s*(.*))?$/i)
  const query = (typed?.[1] ?? text).trim()
  const requested = typed?.[2] || number

  function save(fields: AddressDraft, pin?: Point, recalculate = true) {
    const next = { ...value, draft: fields, address: formatted(fields) }
    update(recalculate && plan.version ? locate(plan, next, pin) : { ...next, point: pin })
  }

  // Keep concurrent edits to phone, payment, reference and complement when a lookup returns.
  const latest = useRef({ save, draft })
  useEffect(() => { latest.current = { save, draft } })
  useEffect(() => {
    if (!pending) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const reverse = pending === "reverse"
      const input = reverse && point ? { action: "reverse" as const, point }
        : match ? { action: "number" as const, match, number } : undefined
      if (!input) return
      const results = await findAddress(input, controller.signal).catch(() => null)
      if (controller.signal.aborted) return
      const current = latest.current
      const found = results?.[0]
      const fields = current.draft
      if (!found) {
        current.save({ ...fields, pending: undefined, review: point ? "Sem correspondência local. Confira ou corrija o endereço manualmente." : undefined }, point, false)
        return
      }
      if (!reverse && results && results.length > 1) {
        current.save({ ...fields, pending:undefined, entrances:results, review:"Escolha uma entrada." })
        return
      }
      const next = { ...fields, text: found.street, match: found, number: reverse ? fields.number || found.number : number,
        pending: undefined, label:found.label, review: reverse && fields.number && fields.number !== found.number ? approximate : description(found) }
      current.save(next, reverse ? point : found.point, !reverse)
    }, pending === "number" ? 250 : 0)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [pending, point, match, number])

  function select(row: AddressMatch) {
    setSearching(false)
    save({ text: row.street, match: row, number: requested, extra: extra || typed?.[3] || "",
      label:row.label, review: description(row) }, row.point)
  }
  function mark(p: Point) {
    setSearching(false)
    if (adjust && match) {
      setAdjust(false)
      save({text,number,extra,match,correctionLabel:draft.label ?? draft.correctionLabel,
        review:"Entrada ajustada manualmente. Confira o ponto."},p)
      return
    }
    save({ text: typed?.[1] ?? text, number: requested, extra: extra || typed?.[3] || "", match, pending: "reverse" }, p)
  }
  function changeNumber(next:string) {
    setAdjust(false)
    save({ text, number:next, extra, match, pending:match && numberKey(next)!=="S/N" ? "number" : undefined,
      review:point && (!match || numberKey(next)==="S/N") ? approximate : undefined },
      match && numberKey(next)!=="S/N" ? undefined : point)
  }
  return <>
    <div className="address-search" onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) setSearching(false)
    }}>
      <label className="field-label">Endereço
        <input required maxLength={240} placeholder="Rua e bairro ou endereço completo" autoComplete="off" value={text}
          onFocus={() => setSearching(!match)}
          onKeyDown={e => {
            if (e.key === "Escape" && searching) { e.preventDefault(); setSearching(false) }
          }}
          onChange={e => {
            setSearching(true)
            setAdjust(false)
            save({ text: e.target.value, number: match ? "" : number, extra })
          }} />
      </label>
      {searching && query.length >= 3 && <Suggestions key={query + "|" + requested} query={query} number={requested}
        choose={select} close={() => setSearching(false)} />}
    </div>
    {match && <strong>{[match.district, match.city].filter(Boolean).join(" · ") || "Bairro não identificado"}</strong>}
    <div className="address-parts">
      <label className="field-label">Número<input placeholder="12A" maxLength={24} value={number}
        onChange={e => changeNumber(e.target.value)} /></label>
      <label className="field-label">Complemento<input maxLength={80} placeholder="Apto, bloco…" value={extra}
        onChange={e => save({ ...draft, extra: e.target.value }, point, false)} /></label>
    </div>
    <div className="entrance-actions">
      <button type="button" aria-pressed={numberKey(number)==="S/N"} onClick={()=>changeNumber(numberKey(number)==="S/N" ? "" : "S/N")}>Sem número</button>
      {match && !pending && <button type="button" aria-pressed={adjust} onClick={()=>setAdjust(!adjust)}>{adjust ? "Cancelar ajuste" : "Ajustar entrada"}</button>}
    </div>
    {adjust && <p role="status">Toque na entrada para mover o ponto sem alterar o endereço.</p>}
    {draft.entrances?.map(row => <button type="button" key={row.label} onClick={()=>select(row)}>Entrada · {row.label}</button>)}
    <LocalMap areas={plan.areas} points={point ? [point] : []} mark={mark} />
    {pending ? <p role="status">Localizando…</p> : review ?
      <div className="address-review">
        <p role="status">{review}</p><b>{value.address}</b>
        {point && <button type="button" disabled={text.trim().length < 3} onClick={() => save({ ...draft, review: undefined }, point, false)}>Confirmar ponto</button>}
      </div> : point && <strong role="status">Ponto marcado · {value.address}</strong>}
    {draft.label && !review && <strong role="status">Entrada da equipe · {draft.label}</strong>}
    {point && match?.city && match.district && !pending && !review && number.trim() && numberKey(number)!=="S/N" &&
      <Entrance key={value.address+point.lat+":"+point.lng} match={match} point={point} number={number} previous={draft.label ?? draft.correctionLabel}
        saved={label=>{if(latest.current.draft===draft) save({...draft,label},point,false)}} />}
    {(point || draft.entrances) && <button type="button" onClick={() => { setAdjust(false); save({text,number,extra,match}) }}>
      Remover ponto e escolher manualmente</button>}
  </>
}
