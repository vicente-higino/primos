import { useEffect, useRef, useState } from "react"
import { findAddress } from "./api"
import { addressText, savedDraft, type AddressDraft, type AddressMatch } from "./addresses"
import { locate, type DeliveryPlan, type Point } from "./areas"
import type { DeliveryInput } from "./delivery"
import { LocalMap, Suggestions } from "./LocalMap"

const approximate = "Local aproximado. Confira a rua, o número e o ponto."
const mapped = "Número encontrado no mapa. Confira antes de confirmar."

function formatted(draft: AddressDraft) {
  return draft.match ? addressText(draft.match, draft.number, draft.extra)
    : [draft.text, draft.number.trim(), draft.extra.trim()].filter(Boolean).join(", ")
}

export function AddressEditor({ value, update, plan }: {
  value: DeliveryInput; update: (d: DeliveryInput) => void; plan: DeliveryPlan
}) {
  const [searching, setSearching] = useState(false)
  const draft = value.draft ?? savedDraft(value.address, value.point)
  const { text, number, extra, match, pending, review } = draft
  const point = value.point
  const typed = text.match(/^(.+?),\s*(\d+[\w-]*)\s*(?:,\s*(.*))?$/)
  const query = (typed?.[1] ?? text).trim()
  const requested = number || typed?.[2] || ""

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
        current.save({ ...fields, pending: undefined, review: "Sem correspondência local. Confira ou corrija o endereço manualmente." }, point, false)
        return
      }
      const exact = !!found.number
      const next = { ...fields, text: found.street, match: found, number: reverse ? fields.number || found.number : number,
        pending: undefined, review: exact && (!reverse || !fields.number || fields.number === found.number) ? mapped : approximate }
      current.save(next, reverse ? point : found.point, !reverse)
    }, pending === "number" ? 250 : 0)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [pending, point, match, number])

  function select(row: AddressMatch) {
    setSearching(false)
    save({ text: row.street, match: row, number: requested, extra: extra || typed?.[3] || "",
      review: row.number ? mapped : approximate }, row.point)
  }
  function mark(p: Point) {
    setSearching(false)
    save({ text: typed?.[1] ?? text, number: requested, extra: extra || typed?.[3] || "", match, pending: "reverse" }, p)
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
            save({ text: e.target.value, number: match ? "" : number, extra })
          }} />
      </label>
      {searching && query.length >= 3 && <Suggestions key={query + "|" + requested} query={query} number={requested}
        choose={select} close={() => setSearching(false)} />}
    </div>
    {match && <strong>{[match.district, match.city].filter(Boolean).join(" · ") || "Bairro não identificado"}</strong>}
    <div className="address-parts">
      <label className="field-label">Número<input inputMode="numeric" maxLength={24} value={number}
        onChange={e => save({ ...draft, number: e.target.value, pending: match ? "number" : undefined,
          review: point ? approximate : undefined }, point, false)} /></label>
      <label className="field-label">Complemento<input maxLength={80} placeholder="Apto, bloco…" value={extra}
        onChange={e => save({ ...draft, extra: e.target.value }, point, false)} /></label>
    </div>
    <LocalMap areas={plan.areas} points={point ? [point] : []} mark={mark} />
    {pending ? <p role="status">Localizando…</p> : review ?
      <div className="address-review">
        <p role="status">{review}</p><b>{value.address}</b>
        <button type="button" disabled={text.trim().length < 3} onClick={() => save({ ...draft, review: undefined }, point, false)}>Confirmar ponto</button>
      </div> : point && <strong role="status">Ponto marcado · {value.address}</strong>}
    {point && <button type="button" onClick={() => save({ text: value.address, number: "", extra: "" })}>
      Remover ponto e escolher manualmente</button>}
  </>
}
