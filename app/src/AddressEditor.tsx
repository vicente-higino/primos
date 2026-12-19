import { useEffect, useRef, useState } from "react"
import { findAddress, request } from "./api"
import { addressText, cepPattern, cepText, numberKey, savedDraft, type AddressDraft, type AddressMatch, type Street } from "./addresses"
import { locate, type DeliveryPlan, type Point } from "./areas"
import type { DeliveryInput } from "./delivery"
import { LocalMap, Suggestions } from "./LocalMap"
import Button from "@mui/material/Button"
import { Field } from "./ui"
import { summaryClass } from "./styles"

const approximate = "Local aproximado. Confira a rua, o número e o ponto."
const mapped = "Número encontrado no mapa. Confira antes de confirmar."
const adjusted = "Entrada ajustada manualmente. Confira o ponto."
const estimate = "Posição estimada pela faixa de números. Confira a entrada."

function description(row: AddressMatch) {
  if (row.source === "staff") return "Entrada confirmada pela equipe · " + row.label
  if (row.source === "order") return "Posição de um pedido anterior. Confira a entrada."
  if (row.source === "google") return "Posição do Google Maps (online, demonstração). Confira a entrada no mapa."
  if (row.source === "estimate") return estimate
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
  return <details>
    <summary className={summaryClass}>Salvar ou corrigir entrada</summary>
    <Field label="Nome da entrada" disabled={busy} value={label} input={{ maxLength: 60 }} onChange={e=>setLabel(e.target.value)} />
    <p className="my-2.5">O mesmo nome atualiza o ponto para pedidos futuros. Use outro nome para um segundo portão.</p>
    <Button type="button" className="w-full" disabled={!label.trim() || busy} onClick={remember}>Salvar entrada para a equipe</Button>
    {error && <p role="alert" className="text-danger">{error}</p>}
  </details>
}

function formatted(draft: AddressDraft) {
  const cep = draft.cep?.trim() ?? ""
  return draft.match ? addressText(draft.match, draft.number, draft.extra, cep)
    : [draft.text, draft.number.trim(), draft.extra.trim(), cep && "CEP " + cep].filter(Boolean).join(", ")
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

  function save(changes: AddressDraft, pin?: Point, recalculate = true) {
    // The CEP is typed by staff, so street, number and pin changes keep it.
    const fields = { cep: draft.cep, ...changes }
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
      // A complete CEP helps the online fallback when the offline map lacks this number.
      const cep = latest.current.draft.cep
      const input = reverse && point ? { action: "reverse" as const, point }
        : match ? { action: "number" as const, match, number, ...(cep && cepPattern.test(cep) ? { cep } : {}) } : undefined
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
      // A CEP typed by staff wins over one from an earlier order or Google.
      const next = { ...fields, cep: fields.cep || found.cep, text: found.street, match: found, number: reverse ? fields.number || found.number : number,
        pending: undefined, label:found.label, review: reverse && fields.number && fields.number !== found.number ? approximate : description(found) }
      current.save(next, reverse ? point : found.point, !reverse)
    }, pending === "number" ? 700 : 0)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [pending, point, match, number])

  function select(row: AddressMatch) {
    setSearching(false)
    // Search results never ask Google. A number lookup may, for a number the offline map lacks or
    // an empty CEP. A chosen staff gate keeps its pin.
    const lookUp = /^\d/.test(numberKey(requested)) && (!row.number || row.source === "estimate"
      || (!draft.cep && row.source !== "staff"))
    save({ text: row.street, match: row, number: requested, extra: extra || typed?.[3] || "",
      label:row.label, ...(lookUp ? { pending: "number" as const } : { review: description(row) }) }, row.point)
  }
  function mark(p: Point) {
    setSearching(false)
    if (adjust && match) {
      setAdjust(false)
      save({text,number,extra,match,correctionLabel:draft.label ?? draft.correctionLabel,
        review:adjusted},p)
      return
    }
    save({ text: typed?.[1] ?? text, number: requested, extra: extra || typed?.[3] || "", match, pending: "reverse" }, p)
  }
  function changeCep(input: string) {
    const cep = cepText(input) || undefined
    // A CEP completed after the number can place a number the offline map only estimates.
    // A pin staff moved by hand, or any exact position, stays (only estimates are looked up again).
    const estimated = !!match && (review === estimate || review === approximate)
    const lookUp = !!cep && cepPattern.test(cep) && !(draft.cep && cepPattern.test(draft.cep)) && estimated
      && /^\d/.test(numberKey(number)) && !pending
    save({ ...draft, cep, ...(lookUp ? { pending: "number" as const } : {}) }, point, false)
  }
  function changeNumber(next:string) {
    setAdjust(false)
    save({ text, number:next, extra, match, pending:match && numberKey(next)!=="S/N" ? "number" : undefined,
      review:point && (!match || numberKey(next)==="S/N") ? approximate : undefined },
      match && numberKey(next)!=="S/N" ? undefined : point)
  }
  return <>
    <div className="relative min-w-0" onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) setSearching(false)
    }}>
      <Field label="Endereço" required placeholder="Rua e bairro ou endereço completo" autoComplete="off" value={text}
          input={{ maxLength: 240 }} onFocus={() => setSearching(!match)}
          onKeyDown={e => {
            if (e.key === "Escape" && searching) { e.preventDefault(); setSearching(false) }
          }}
          onChange={e => {
            setSearching(true)
            setAdjust(false)
            save({ text: e.target.value, number: match ? "" : number, extra })
          }} />
      {searching && query.length >= 3 && <Suggestions compact key={query + "|" + requested} query={query} number={requested}
        choose={select} close={() => setSearching(false)} />}
    </div>
    {match && <strong>{[match.district, match.city].filter(Boolean).join(" · ") || "Bairro não identificado"}</strong>}
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-[minmax(76px,20%)_minmax(116px,24%)_minmax(0,1fr)]">
      <Field label="Número" placeholder="12A" value={number} input={{ maxLength: 24 }}
        onChange={e => changeNumber(e.target.value)} />
      <Field label="CEP" placeholder="00000-000" autoComplete="postal-code" value={draft.cep ?? ""}
        error={!!draft.cep && !cepPattern.test(draft.cep)}
        input={{ maxLength: 9, inputMode: "numeric", enterKeyHint: "next" }}
        onChange={e => changeCep(e.target.value)} />
      <Field className="col-span-2 sm:col-span-1" label="Complemento" placeholder="Apto, bloco…" value={extra} input={{ maxLength: 80 }}
        onChange={e => save({ ...draft, extra: e.target.value }, point, false)} />
    </div>
    <div className="flex flex-wrap gap-2 [&_button]:flex-[1_1_130px] [&_button]:aria-pressed:border-ok [&_button]:aria-pressed:bg-ok [&_button]:aria-pressed:text-white">
      <Button type="button" aria-pressed={numberKey(number)==="S/N"} onClick={()=>changeNumber(numberKey(number)==="S/N" ? "" : "S/N")}>Sem número</Button>
      {match && !pending && <Button type="button" aria-pressed={adjust} onClick={()=>setAdjust(!adjust)}>{adjust ? "Cancelar ajuste" : "Ajustar entrada"}</Button>}
    </div>
    {adjust && <p role="status">Toque na entrada para mover o ponto sem alterar o endereço.</p>}
    {draft.entrances?.map(row => <Button type="button" key={row.label} onClick={()=>select(row)}>Entrada · {row.label}</Button>)}
    <LocalMap areas={plan.areas} points={point ? [point] : []} mark={mark} />
    {pending ? <p role="status">Localizando…</p> : review ?
      <div className="grid gap-2 [overflow-wrap:anywhere]">
        <p role="status">{review}</p><b>{value.address}</b>
        {point && <Button type="button" variant="contained" color="success" disabled={text.trim().length < 3} onClick={() => save({ ...draft, review: undefined }, point, false)}>Confirmar ponto</Button>}
      </div> : point && <strong role="status">Ponto marcado · {value.address}</strong>}
    {draft.label && !review && <strong role="status">Entrada da equipe · {draft.label}</strong>}
    {point && match?.city && match.district && !pending && !review && number.trim() && numberKey(number)!=="S/N" &&
      <Entrance key={value.address+point.lat+":"+point.lng} match={match} point={point} number={number} previous={draft.label ?? draft.correctionLabel}
        saved={label=>{if(latest.current.draft===draft) save({...draft,label},point,false)}} />}
    {(point || draft.entrances) && <Button type="button" onClick={() => { setAdjust(false); save({text,number,extra,match}) }}>
      Remover ponto e escolher manualmente</Button>}
  </>
}
