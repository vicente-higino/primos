import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from "react"
import Button from "@mui/material/Button"
import { findFeatures, listFeatures, type Feature, type View } from "./features"
import type { Access } from "./permissions"
import SearchField from "./SearchField"
import { CloseButton, Modal } from "./ui"

type Props = { views: readonly { view: View; label: string }[]; access: Access }

function SearchDialog({ views, access, pick, close }: Props & { pick: (feature: Feature) => void; close: () => void }) {
  const [query, setQuery] = useState("")
  const box = useRef<HTMLDivElement>(null)
  const found = findFeatures(listFeatures(views, access), query)
  // Arrows walk from the field through the results and back.
  function walk(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    const stops = [...box.current?.querySelectorAll<HTMLElement>("input, li button") ?? []]
    const next = stops[stops.indexOf(document.activeElement as HTMLElement) + (event.key === "ArrowDown" ? 1 : -1)]
    event.preventDefault()
    next?.focus()
  }
  return <Modal variant="panel" aria-label="Buscar telas" onCancel={close} className="w-[min(560px,95vw)]">
    <div ref={box} onKeyDown={walk} className="grid h-[min(640px,94dvh,var(--visible-height,100dvh))] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)]">
      <div className="flex items-center gap-2 border-0 border-b border-solid border-rule p-3">
        <SearchField className="flex-1" label="Buscar tela ou configuração" value={query} update={setQuery} onKey={event => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || !query.trim() || !found.length) return
          event.preventDefault()
          pick(found[0])
        }} />
        <CloseButton onClick={close} />
      </div>
      <div className="overflow-y-auto overscroll-contain p-2">
        <p role="status" className={found.length ? "sr-only" : "py-12 text-center"}>
          {!found.length ? "Nenhuma tela encontrada." : query.trim() ? found.length + (found.length === 1 ? " resultado" : " resultados") : ""}</p>
        <ul aria-label="Telas" className="m-0 grid list-none gap-1 p-0">
          {found.map(feature => <li key={feature.id}>
            <Button variant="text" className="min-h-[52px] w-full justify-between gap-3 text-left [overflow-wrap:anywhere]" onClick={() => pick(feature)}>
              <span className="min-w-0">{feature.label}{feature.trail && <> <small className="block font-normal text-muted">{feature.trail}</small></>}</span>
              <span aria-hidden="true">›</span>
            </Button>
          </li>)}
        </ul>
      </div>
    </div>
  </Modal>
}

/** Search in the top bar that opens any screen or section this person may use. Ctrl+K opens it too. */
export default function FeatureSearch({ go, ...props }: Props & { go: (feature: Feature) => void }) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Feature>()
  // Goes only after the dialog is gone, so its history entry leaves before the new step arrives.
  const leave = useEffectEvent((feature: Feature) => go(feature))
  useEffect(() => { if (picked) leave(picked) }, [picked])
  useEffect(() => {
    const press = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return
      event.preventDefault()
      // Never over another dialog, such as an order being entered.
      if (!event.repeat && !document.querySelector("dialog[open]")) setOpen(true)
    }
    document.addEventListener("keydown", press)
    return () => document.removeEventListener("keydown", press)
  }, [])
  return <>
    <Button aria-label="Buscar telas" aria-keyshortcuts="Control+K" title="Ctrl+K" className="min-w-12 gap-2 max-[1080px]:px-0" onClick={() => setOpen(true)}>
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></svg>
      <span className="max-[1080px]:hidden">Buscar</span>
    </Button>
    {open && <SearchDialog {...props} close={() => setOpen(false)} pick={feature => { setOpen(false); setPicked({ ...feature }) }} />}
  </>
}
